// One live tailing session for a source: General.log -> LiveProcessor, cursor persisted in the store.
import type { BridgeEvent, Source } from "../core/types.ts";
import type { Store } from "../store/db.ts";
import { generalLogPath } from "../wow/layout.ts";
import { LiveProcessor } from "./live.ts";
import { LogTail } from "./live-tail.ts";

export interface LivePollResult { lines: number; records: number; reset: boolean; hasMore: boolean }

export class LiveRunner {
  private readonly tail: LogTail;
  private readonly processor: LiveProcessor;
  readonly rel: string;

  constructor(
    private readonly store: Store,
    source: Source,
    flavor: string,
    account: string,
    emit?: (e: BridgeEvent) => void,
    clock?: () => number,
    /** Maps a character to its WTF realm directory (from the layout), so live-only characters get one too. */
    realmDirFor?: (name: string, realm: string | null) => string | null,
  ) {
    this.rel = generalLogPath(flavor);
    const cur = store.getCursor(source.id, this.rel);
    this.tail = new LogTail(source, this.rel, cur ? { offset: cur.offset, anchor: cur.anchor, head: cur.head ?? null } : null);
    this.processor = new LiveProcessor({ store, source: source.id, account, emit, realmDirFor }, clock);
    this.sourceId = source.id;
  }

  private readonly sourceId: string;

  get warnings(): string[] {
    return this.processor.warnings;
  }

  polls = 0; lines = 0; resets = 0; lastPollAt: number | null = null; lastRecordAt: number | null = null;
  get records(): number { return this.processor.records; }
  get droppedParts(): number { return this.processor.reassembler.dropped; }
  /** Why the tail started over, newest last (at most 20). */
  readonly resetReasons: string[] = [];

  /** Read new complete lines once (up to 8 MiB) and apply them. */
  async poll(): Promise<LivePollResult> {
    const before = this.tail.offset;
    const r = await this.tail.poll();
    // A rewritten log belongs to a new client run; partial records from the old one are useless.
    if (r.reset) this.processor.reassembler.reset();
    const records = this.processor.process(r.lines);
    const now = Math.floor(Date.now() / 1000);
    this.polls++; this.lines += r.lines.length; this.lastPollAt = now;
    if (r.reset) {
      this.resets++;
      this.resetReasons.push(`${new Date(now * 1000).toISOString()} ${r.resetReason ?? "reset"}`);
      if (this.resetReasons.length > 20) this.resetReasons.shift();
    }
    if (records > 0) this.lastRecordAt = now;
    if (this.tail.offset !== before || r.reset) {
      const c = this.tail.cursor();
      this.store.putCursor({ source: this.sourceId, file: this.rel, offset: c.offset, anchor: c.anchor, head: c.head, session: this.processor.lastSession });
    }
    return { lines: r.lines.length, records, reset: r.reset, hasMore: r.hasMore };
  }
}
