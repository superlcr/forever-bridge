// Incremental reader for Logs/General.log through a Source (design.md 5.4).
// Cursor = byte offset + the 256 bytes before it. A shorter file or a changed anchor means the
// client rewrote the log (restart), so reading starts again from 0. So does a changed head: the Windows client
// writes a new run over the old file from byte 0 without changing its size. Only complete lines are returned.
import type { Source } from "../core/types.ts";

export const ANCHOR_BYTES = 256;
export const MAX_POLL_BYTES = 8 * 1024 * 1024;
/** A run without newline longer than this is skipped. */
export const MAX_LINE_BYTES = 1024 * 1024;
/** Polls to wait for pre-allocated NUL bytes to be overwritten before skipping them. */
export const NUL_PATIENCE = 20;
/** Bytes at the start of the file remembered to recognise a rewrite (one log line with its timestamp). */
export const HEAD_BYTES = 64;

export interface TailCursor { offset: number; anchor: Uint8Array | null; head?: Uint8Array | null }
export interface TailResult { lines: string[]; reset: boolean; hasMore: boolean; gaps: number; resetReason?: string }

const utf8 = new TextDecoder("utf-8", { fatal: false });

export class LogTail {
  offset: number;
  anchor: Uint8Array | null;
  head: Uint8Array | null;
  resets = 0;
  private nulPolls = 0;

  constructor(private readonly source: Source, readonly rel: string, cursor?: TailCursor | null) {
    this.offset = cursor?.offset ?? 0;
    this.anchor = cursor?.anchor ?? null;
    this.head = cursor?.head ?? null;
  }

  cursor(): TailCursor {
    return { offset: this.offset, anchor: this.anchor, head: this.head };
  }

  async poll(): Promise<TailResult> {
    const res: TailResult = { lines: [], reset: false, hasMore: false, gaps: 0 };
    const st = await this.source.stat(this.rel);
    if (!st) return res;
    // Within one client run the bytes before the cursor can change (a hole left during /reload is filled later,
    // a skipped hole puts NULs in the anchor); 15 needless full re-reads were seen on 2026-12-27. The head carries
    // the run's first timestamp, so once it is known only it (or a shorter file) means a new run.
    const why = st.size < this.offset ? `size ${st.size} < offset ${this.offset}`
      : !(await this.headMatches()) ? "head changed"
      : !this.head && !(await this.anchorMatches()) ? `anchor changed at offset ${this.offset} (size ${st.size})` : null;
    if (why) {
      res.resetReason = why;
      this.offset = 0;
      this.anchor = null;
      this.head = null;
      this.resets++;
      res.reset = true;
    }
    const available = st.size - this.offset;
    if (available <= 0) return res;
    const want = Math.min(available, MAX_POLL_BYTES);
    const buf = await this.source.read(this.rel, this.offset, want);
    res.hasMore = available > buf.length;
    let usable = buf.length;
    const nul = buf.indexOf(0);
    if (nul >= 0) {
      // The Windows client creates General.log at its final size filled with NUL bytes and writes the text over
      // them in place, so the size never grows. Zeros up to the end of what was read are space not written yet:
      // wait for it, however long. Only a NUL run followed by real text is a hole (e.g. a crash) worth skipping,
      // and only after the text has stayed put for NUL_PATIENCE polls.
      usable = nul;
      if (nul === 0) {
        let skip = 0;
        while (skip < buf.length && buf[skip] === 0) skip++;
        if (skip < buf.length && ++this.nulPolls >= NUL_PATIENCE) {
          this.advance(buf, skip);
          this.nulPolls = 0;
          res.gaps++;
          res.hasMore = true;
        }
        return res;
      }
    } else this.nulPolls = 0;
    const lastNl = buf.lastIndexOf(10, usable - 1);
    if (lastNl < 0) {
      if (usable >= MAX_LINE_BYTES) {
        this.advance(buf, usable);
        res.gaps++;
      }
      return res;
    }
    const consumed = lastNl + 1;
    const text = utf8.decode(buf.subarray(0, consumed));
    for (const line of text.split("\n")) {
      const l = line.endsWith("\r") ? line.slice(0, -1) : line;
      if (l) res.lines.push(l);
    }
    this.advance(buf, consumed);
    return res;
  }

  private advance(buf: Uint8Array, n: number): void {
    // The head is the file's first bytes, taken while reading them; a cursor from before v2 takes it later.
    if (this.offset === 0 && !this.head && n >= HEAD_BYTES && buf.subarray(0, HEAD_BYTES).indexOf(0) < 0) this.head = buf.slice(0, HEAD_BYTES);
    const prev = this.anchor ?? new Uint8Array(0);
    const joined = new Uint8Array(prev.length + n);
    joined.set(prev, 0);
    joined.set(buf.subarray(0, n), prev.length);
    this.anchor = joined.slice(Math.max(0, joined.length - ANCHOR_BYTES));
    this.offset += n;
  }

  /** The head is taken once the first HEAD_BYTES are written; until then nothing is compared. */
  private async headMatches(): Promise<boolean> {
    if (this.offset === 0) return true;
    const now = await this.source.read(this.rel, 0, HEAD_BYTES);
    const complete = now.length === HEAD_BYTES && now.indexOf(0) < 0;
    if (!this.head) {
      if (complete) this.head = now.slice();
      return true;
    }
    if (now.length < this.head.length) return false;
    for (let i = 0; i < this.head.length; i++) if (now[i] !== this.head[i]) return false;
    return true;
  }

  private async anchorMatches(): Promise<boolean> {
    if (this.offset === 0) return true;
    if (!this.anchor || this.anchor.length === 0) return false;
    // An anchor of only NUL bytes comes from an old cursor that skipped unwritten space; it proves nothing.
    if (this.anchor.every((b) => b === 0)) return false;
    const start = this.offset - this.anchor.length;
    if (start < 0) return false;
    const now = await this.source.read(this.rel, start, this.anchor.length);
    if (now.length !== this.anchor.length) return false;
    for (let i = 0; i < now.length; i++) if (now[i] !== this.anchor[i]) return false;
    return true;
  }
}