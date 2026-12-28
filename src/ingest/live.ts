// FBR1 live records in General.log (design.md 4.4):
//   [prefix] FBR1 <session> <seq> <type> <part>/<total> <epoch> <chunk>
// Parts of one record share (session, seq); joined they form {"ck": GUID, "i": install, "v": 1, "d": ...}.
import type { Store } from "../store/db.ts";
import type { BridgeEvent } from "../core/types.ts";
import { ingestEvents, ingestSnapshot, isObj, int, str, upsertCharacterFromMeta, type IngestContext } from "./addon.ts";

export interface LiveLine { session: string; seq: number; type: string; part: number; total: number; epoch: number; chunk: string }
export interface LiveRecord { session: string; seq: number; type: string; epoch: number; body: string }

const LINE_RE = /FBR1 ([0-9A-Za-z]{1,64}) (\d{1,15}) ([A-Za-z0-9_.\-\u0080-\uffff]{1,80}) (\d{1,5})\/(\d{1,5}) (\d{1,15}) (.*)$/;

export const LIMITS = {
  maxTotal: 4096,
  maxChunk: 2048,
  maxInFlight: 64,
  maxReservedBytes: 8 * 1024 * 1024,
  expireMs: 60_000,
  seenCap: 16384,
};

/** Parse one log line; null when it carries no FBR1 record. Tolerates any prefix before "FBR1 ". */
export function parseLiveLine(line: string): LiveLine | null {
  const at = line.indexOf("FBR1 ");
  if (at < 0) return null;
  const m = LINE_RE.exec(line.slice(at));
  if (!m) return null;
  const part = Number(m[4]), total = Number(m[5]);
  if (total < 1 || part < 1 || part > total || total > LIMITS.maxTotal) return null;
  const chunk = m[7]!;
  if (chunk.length > LIMITS.maxChunk) return null;
  return { session: m[1]!, seq: Number(m[2]), type: m[3]!, part, total, epoch: Number(m[6]), chunk };
}

interface Partial { type: string; total: number; epoch: number; parts: Array<string | undefined>; got: number; firstAt: number; poisoned: boolean }

/** Reassembles multi-part records; drops incomplete ones after 60 s and ignores replays. */
export class Reassembler {
  private inFlight = new Map<string, Partial>();
  private seen = new Set<string>();
  private reserved = 0;
  dropped = 0;

  constructor(private readonly clock: () => number = Date.now) {}

  reset(): void {
    this.inFlight.clear();
    this.seen.clear();
    this.reserved = 0;
  }

  push(l: LiveLine): LiveRecord | null {
    const now = this.clock();
    this.expire(now);
    const key = `${l.session}:${l.seq}`;
    if (this.seen.has(key)) return null;
    let p = this.inFlight.get(key);
    if (!p) {
      while (this.inFlight.size >= LIMITS.maxInFlight || this.reserved + l.total * LIMITS.maxChunk > LIMITS.maxReservedBytes) {
        const oldest = this.inFlight.keys().next();
        if (oldest.done) break;
        this.drop(oldest.value);
      }
      p = { type: l.type, total: l.total, epoch: l.epoch, parts: new Array(l.total), got: 0, firstAt: now, poisoned: false };
      this.inFlight.set(key, p);
      this.reserved += l.total * LIMITS.maxChunk;
    }
    if (p.poisoned) return null;
    if (p.type !== l.type || p.total !== l.total) {
      p.poisoned = true;
      return null;
    }
    const existing = p.parts[l.part - 1];
    if (existing !== undefined) {
      if (existing !== l.chunk) p.poisoned = true;
      return null;
    }
    p.parts[l.part - 1] = l.chunk;
    p.got++;
    if (p.got < p.total) return null;
    this.inFlight.delete(key);
    this.reserved -= p.total * LIMITS.maxChunk;
    this.markSeen(key);
    return { session: l.session, seq: l.seq, type: p.type, epoch: p.epoch, body: p.parts.join("") };
  }

  private markSeen(key: string): void {
    this.seen.add(key);
    if (this.seen.size > LIMITS.seenCap) this.seen.delete(this.seen.values().next().value!);
  }

  private drop(key: string): void {
    const p = this.inFlight.get(key);
    if (!p) return;
    this.inFlight.delete(key);
    this.reserved -= p.total * LIMITS.maxChunk;
    this.dropped++;
  }

  private expire(now: number): void {
    for (const [key, p] of this.inFlight) {
      if (now - p.firstAt <= LIMITS.expireMs) break; // insertion order = age order
      this.drop(key);
    }
  }
}

export interface LiveApplyResult { applied: boolean; session?: string; warning?: string; snapshot?: boolean; events?: number }

const GUID_RE = /^Player-\d+-[0-9A-Fa-f]+$/;

/** Decode one complete record and feed it to the same ingest functions as SavedVariables. */
export function applyLiveRecord(rec: LiveRecord, ctx: Omit<IngestContext, "origin" | "savedAt">): LiveApplyResult {
  let env: unknown;
  try {
    env = JSON.parse(rec.body);
  } catch {
    return { applied: false, warning: `live record ${rec.session}:${rec.seq} is not valid JSON` };
  }
  if (!isObj(env) || env.v !== 1 || typeof env.ck !== "string" || !GUID_RE.test(env.ck)) {
    return { applied: false, warning: `live record ${rec.session}:${rec.seq} has an unknown envelope` };
  }
  const full: IngestContext = { ...ctx, origin: "live", savedAt: null };
  const guid = env.ck;
  const d = env.d;
  const install = str(env.i);
  const type = rec.type;
  if (type === "hello") {
    if (isObj(d)) {
      const meta = isObj(d.meta) ? d.meta : {};
      upsertCharacterFromMeta(guid, { ...meta, region: d.region, lastSeen: int(d.t) ?? rec.epoch }, {}, full);
    }
    return { applied: true, session: rec.session };
  }
  if (type === "beat" || type === "bye") {
    const known = ctx.store.characterByKey(guid);
    if (known) ctx.store.upsertCharacter({ ...known, lastSeen: (isObj(d) ? int(d.t) : null) ?? rec.epoch });
    return { applied: true, session: rec.session };
  }
  if (type.startsWith("s.")) {
    ensureCharacter(ctx.store, guid, full, type === "s.player" && isObj(d) && isObj(d.d) ? d.d : {}, rec.epoch);
    const changed = ingestSnapshot(guid, type.slice(2), d, full);
    return { applied: true, session: rec.session, snapshot: changed };
  }
  if (type.startsWith("h.")) {
    if (!install) return { applied: false, warning: `live event ${rec.session}:${rec.seq} has no install id` };
    ensureCharacter(ctx.store, guid, full, {}, rec.epoch);
    const n = ingestEvents(guid, type.slice(2), install, [d], full);
    return { applied: true, session: rec.session, events: n };
  }
  return { applied: false, warning: `unknown live record type ${type.slice(0, 40)}` };
}

/** Live data can arrive before we ever saw the character (no hello, no save yet). */
function ensureCharacter(store: Store, guid: string, ctx: IngestContext, player: Record<string, unknown>, epoch: number): void {
  if (store.characterByKey(guid)) return;
  if (upsertCharacterFromMeta(guid, { lastSeen: epoch }, player, ctx)) return;
  // Placeholder until hello or a player snapshot names the character.
  store.upsertCharacter({
    key: guid, source: ctx.source, account: ctx.account, realmDir: "", name: guid, realm: null, class: null, className: null,
    race: null, faction: null, level: null, region: null, firstSeen: epoch, lastSeen: epoch,
  });
}

/** Stateful processor: lines in, store updates and bridge events out. */
export class LiveProcessor {
  readonly reassembler: Reassembler;
  warnings: string[] = [];
  lastSession: string | null = null;
  records = 0;

  constructor(private readonly ctx: { store: Store; source: string; account: string; emit?: (e: BridgeEvent) => void;
    realmDirFor?: (name: string, realm: string | null) => string | null }, clock?: () => number) {
    this.reassembler = new Reassembler(clock);
  }

  /** Process lines; returns the number of records applied. */
  process(lines: string[]): number {
    let applied = 0;
    for (const line of lines) {
      const l = parseLiveLine(line);
      if (!l) continue;
      const rec = this.reassembler.push(l);
      if (!rec) continue;
      try {
        const r = this.ctx.store.transaction(() => applyLiveRecord(rec, this.ctx));
        if (r.applied) { applied++; this.records++; this.lastSession = rec.session; }
        if (r.warning) this.warn(r.warning);
      } catch (e) {
        this.warn(`live record ${rec.session}:${rec.seq} failed: ${(e as Error).message}`);
      }
    }
    return applied;
  }

  private warn(w: string): void {
    this.warnings.push(w);
    if (this.warnings.length > 50) this.warnings.shift();
  }
}
