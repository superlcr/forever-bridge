// ForeverBridgeDB (design.md 4.1) -> characters, snapshots, events, items, spells.
// Shared by the SavedVariables path (origin "saved") and the live log path (origin "live").
import type { BridgeEvent, EventRow, ItemInfo, Origin, SpellInfo } from "../core/types.ts";
import type { Store } from "../store/db.ts";

export interface IngestContext {
  store: Store;
  source: string;
  account: string;
  origin: Origin;
  /** SavedVariables file mtime (epoch s) for saved data; null for live. */
  savedAt: number | null;
  /** Maps a character to its WTF realm directory when known. */
  realmDirFor?: (name: string, realm: string | null) => string | null;
  emit?: (e: BridgeEvent) => void;
}

export interface IngestCounts { characters: number; snapshots: number; events: number; items: number; spells: number; warnings: string[] }

export const SUPPORTED_SCHEMA = 1;

type Obj = Record<string, unknown>;

export function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Iterate a converted Lua table that may have become an array (dense 1..n keys) or an object. */
export function entriesOf(v: unknown): Array<[string, unknown]> {
  if (Array.isArray(v)) return v.map((x, i) => [String(i + 1), x]);
  if (isObj(v)) return Object.entries(v);
  return [];
}

export const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
export const int = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.trunc(v) : null);
export const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);

const GUID_RE = /^Player-\d+-[0-9A-Fa-f]+$/;
const INSTALL_RE = /^[0-9A-Za-z]{1,64}$/;
const NAME_RE = /^[A-Za-z0-9_.]{1,64}$/;

export function emptyCounts(): IngestCounts {
  return { characters: 0, snapshots: 0, events: 0, items: 0, spells: 0, warnings: [] };
}

/** Ingest a whole ForeverBridgeDB table (already converted with luaToJs). */
export function ingestAddonDb(db: unknown, ctx: IngestContext): IngestCounts {
  const counts = emptyCounts();
  if (!isObj(db)) {
    counts.warnings.push("ForeverBridgeDB is not a table");
    return counts;
  }
  const schema = int(db.schema);
  if (schema !== null && schema > SUPPORTED_SCHEMA) {
    counts.warnings.push(`ForeverBridgeDB schema ${schema} is newer than supported (${SUPPORTED_SCHEMA}); reading known fields only`);
  }
  const install = str(db.install);
  ctx.store.transaction(() => {
    counts.items += ingestItems(db.items, ctx);
    counts.spells += ingestSpells(db.spells, ctx);
    for (const [guid, char] of entriesOf(db.chars)) {
      if (!GUID_RE.test(guid) || !isObj(char)) {
        counts.warnings.push(`skipped character entry ${JSON.stringify(guid).slice(0, 40)}`);
        continue;
      }
      ingestCharacter(guid, char, install, ctx, counts);
    }
  });
  return counts;
}

function ingestCharacter(guid: string, char: Obj, install: string | null, ctx: IngestContext, counts: IngestCounts): void {
  const meta = isObj(char.meta) ? char.meta : {};
  const player = isObj(char.snap) && isObj(char.snap.player) && isObj(char.snap.player.d) ? char.snap.player.d : {};
  if (upsertCharacterFromMeta(guid, meta, player, ctx)) counts.characters++;
  if (isObj(char.snap)) {
    for (const [kind, entry] of Object.entries(char.snap)) {
      if (ingestSnapshot(guid, kind, entry, ctx)) counts.snapshots++;
    }
  }
  if (isObj(char.hist)) {
    if (!install || !INSTALL_RE.test(install)) {
      counts.warnings.push("ForeverBridgeDB.install missing; history not ingested");
      return;
    }
    for (const [stream, h] of Object.entries(char.hist)) {
      if (!NAME_RE.test(stream) || !isObj(h)) continue;
      const rows: unknown[] = entriesOf(h.rows).map(([, r]) => r);
      counts.events += ingestEvents(guid, stream, install, rows, ctx);
    }
  }
}

/** Create or refresh a character from addon meta (and the player snapshot when present). */
export function upsertCharacterFromMeta(guid: string, meta: Obj, player: Obj, ctx: IngestContext): boolean {
  const name = str(meta.name) ?? str(player.name);
  if (!name) return false;
  const realm = str(meta.realm) ?? str(player.realm);
  const existing = ctx.store.characterByKey(guid);
  const realmDir = ctx.realmDirFor?.(name, realm) ?? existing?.realmDir ?? "";
  const lastSeen = int(meta.lastSeen) ?? int(meta.lastLogout) ?? int(meta.t) ?? null;
  ctx.store.upsertCharacter({
    key: guid,
    source: ctx.source,
    account: ctx.account || existing?.account || "",
    realmDir,
    name,
    realm,
    class: str(meta.class) ?? str(player.class),
    className: str(meta.className) ?? str(player.className),
    race: str(meta.race) ?? str(player.race),
    faction: str(meta.faction) ?? str(player.faction),
    level: int(meta.level) ?? int(player.level),
    region: int(meta.region) ?? int(player.region),
    firstSeen: int(meta.firstSeen) ?? lastSeen,
    lastSeen,
  });
  return true;
}

/** One snap entry {t, c, d, hidden?}. Returns true when the stored current value changed. */
export function ingestSnapshot(guid: string, kind: string, entry: unknown, ctx: IngestContext): boolean {
  // Kinds are ASCII except profession names ("prof.炼金术"); reject only empty, overlong or control chars.
  if (kind.length === 0 || kind.length > 80 || /[\u0000-\u001f]/.test(kind)) return false;
  let t: number | null, c: number | null, data: unknown;
  if (isObj(entry) && "d" in entry && int(entry.t) !== null) {
    t = int(entry.t);
    c = int(entry.c) ?? t;
    data = entry.d;
    if (entry.hidden === true && isObj(data)) data = { ...data, hidden: true };
  } else if (kind === "__errors") {
    // Error log is a plain list; stamp it with the save time so newer saves replace it.
    t = c = ctx.savedAt ?? Math.floor(Date.now() / 1000);
    data = entry;
  } else return false;
  if (t === null) return false;
  const result = ctx.store.putSnapshot({ char: guid, kind, capturedAt: t, changedAt: c ?? t, origin: ctx.origin, savedAt: ctx.savedAt, data });
  if (result !== "inserted" && result !== "replaced") return false;
  ctx.emit?.({ type: "snapshot", char: guid, kind, changedAt: c ?? t, origin: ctx.origin });
  if (kind === "player" && isObj(data)) upsertCharacterFromMeta(guid, { lastSeen: t }, data, ctx);
  return true;
}

/** History rows {seq, t, ...}. Duplicates (char, stream, install, seq) are ignored. */
export function ingestEvents(guid: string, stream: string, install: string, rows: unknown[], ctx: IngestContext): number {
  const valid: EventRow[] = [];
  for (const r of rows) {
    if (!isObj(r)) continue;
    const seq = int(r.seq), t = int(r.t);
    if (seq === null || t === null || seq < 0) continue;
    valid.push({ char: guid, stream, install, seq, t, origin: ctx.origin, data: r });
  }
  if (!valid.length) return 0;
  const added = ctx.store.putEvents(valid);
  for (const e of added) ctx.emit?.({ type: "event", char: guid, stream, seq: e.seq, t: e.t, origin: ctx.origin });
  return added.length;
}

function ingestItems(v: unknown, ctx: IngestContext): number {
  const items: ItemInfo[] = [];
  for (const [k, it] of entriesOf(v)) {
    const id = Number(k);
    if (!Number.isInteger(id) || id <= 0 || !isObj(it)) continue;
    items.push({
      id, name: str(it.n), quality: int(it.q), itemLevel: int(it.l), reqLevel: int(it.r), type: str(it.t), subType: str(it.s),
      equipLoc: str(it.e), sellPrice: int(it.p), stack: int(it.k), bind: int(it.b), seen: int(it.seen),
    });
  }
  ctx.store.putItems(items);
  return items.length;
}

function ingestSpells(v: unknown, ctx: IngestContext): number {
  const spells: SpellInfo[] = [];
  for (const [k, sp] of entriesOf(v)) {
    const id = Number(k);
    if (!Number.isInteger(id) || id <= 0 || !isObj(sp)) continue;
    spells.push({ id, name: str(sp.n), rank: str(sp.r) });
  }
  ctx.store.putSpells(spells);
  return spells.length;
}
