// SQLite store: write API used by ingest and the bridge, read API (StoreReader) used by capabilities.
import { Database, type Statement } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type {
  Capture, CharacterRow, EventQuery, EventRow, GameRunning, ItemInfo, Origin, SnapshotRow, SourceHello,
  SourceState, SpellInfo, StoreReader, SyncReport, ThirdPartyRow,
} from "../core/types.ts";
import { migrate } from "./schema.ts";

/** Snapshot versions kept per (char, kind). */
export const VERSIONS_KEPT = 50;

export interface SnapshotInput {
  char: string; kind: string; capturedAt: number; changedAt: number; origin: Origin; savedAt: number | null; data: unknown;
}
export type SnapshotResult = "inserted" | "replaced" | "touched" | "ignored";
export interface FileRow { source: string; path: string; size: number; mtimeMs: number; sha256: string; readAt: number }
export interface CursorRow { source: string; file: string; offset: number; anchor: Uint8Array | null; head?: Uint8Array | null; session: string | null; updatedAt: number }
export type CharacterInput = Omit<CharacterRow, "firstSeen" | "lastSeen"> & { firstSeen?: number | null; lastSeen?: number | null };

const now = () => Math.floor(Date.now() / 1000);

type Row = Record<string, unknown>;

export class Store implements StoreReader {
  readonly db: Database;
  private readonly q: Record<string, Statement>;

  constructor(path: string) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new Database(path, { create: true, strict: true });
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA synchronous = NORMAL");
    this.db.exec("PRAGMA busy_timeout = 5000");
    migrate(this.db);
    const p = (sql: string) => this.db.prepare(sql);
    this.q = {
      sourceUpsert: p(`INSERT INTO sources (id, kind, capture) VALUES ($id, $kind, $capture)
        ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, capture = excluded.capture`),
      sourceHello: p("UPDATE sources SET hello_json = $json, hello_at = $at WHERE id = $id"),
      sourceGame: p("UPDATE sources SET game_json = $json, game_at = $at WHERE id = $id"),
      sourceSync: p("UPDATE sources SET last_sync_at = $at, last_sync_json = $json, error = $error WHERE id = $id"),
      sourceError: p("UPDATE sources SET error = $error WHERE id = $id"),
      sources: p("SELECT * FROM sources ORDER BY id"),
      fileGet: p("SELECT * FROM files WHERE source = $source AND path = $path"),
      filePut: p(`INSERT INTO files (source, path, size, mtime_ms, sha256, read_at) VALUES ($source, $path, $size, $mtime, $sha, $at)
        ON CONFLICT(source, path) DO UPDATE SET size = excluded.size, mtime_ms = excluded.mtime_ms, sha256 = excluded.sha256, read_at = excluded.read_at`),
      charGet: p("SELECT * FROM characters WHERE key = $key"),
      charPut: p(`INSERT INTO characters (key, source, account, realm_dir, name, realm, class, class_name, race, faction, level, region, first_seen, last_seen)
        VALUES ($key, $source, $account, $realmDir, $name, $realm, $class, $className, $race, $faction, $level, $region, $firstSeen, $lastSeen)
        ON CONFLICT(key) DO UPDATE SET source = excluded.source, account = excluded.account, realm_dir = excluded.realm_dir,
          name = excluded.name, realm = excluded.realm, class = excluded.class, class_name = excluded.class_name, race = excluded.race,
          faction = excluded.faction, level = excluded.level, region = excluded.region, first_seen = excluded.first_seen, last_seen = excluded.last_seen`),
      chars: p("SELECT * FROM characters ORDER BY last_seen DESC, key"),
      snapGet: p("SELECT * FROM snapshots WHERE char = $char AND kind = $kind"),
      snapPut: p(`INSERT INTO snapshots (char, kind, captured_at, changed_at, origin, saved_at, ingested_at, json)
        VALUES ($char, $kind, $capturedAt, $changedAt, $origin, $savedAt, $ingestedAt, $json)
        ON CONFLICT(char, kind) DO UPDATE SET captured_at = excluded.captured_at, changed_at = excluded.changed_at, origin = excluded.origin,
          saved_at = excluded.saved_at, ingested_at = excluded.ingested_at, json = excluded.json`),
      snapTouch: p("UPDATE snapshots SET saved_at = coalesce($savedAt, saved_at) WHERE char = $char AND kind = $kind"),
      snapsAll: p("SELECT * FROM snapshots WHERE char = $char ORDER BY kind"),
      snapsPrefix: p("SELECT * FROM snapshots WHERE char = $char AND substr(kind, 1, length($prefix)) = $prefix ORDER BY kind"),
      verPut: p(`INSERT OR IGNORE INTO snapshot_versions (char, kind, captured_at, changed_at, origin, saved_at, ingested_at, json)
        VALUES ($char, $kind, $capturedAt, $changedAt, $origin, $savedAt, $ingestedAt, $json)`),
      verPrune: p(`DELETE FROM snapshot_versions WHERE char = $char AND kind = $kind AND id NOT IN
        (SELECT id FROM snapshot_versions WHERE char = $char AND kind = $kind ORDER BY changed_at DESC, id DESC LIMIT $keep)`),
      verList: p("SELECT * FROM snapshot_versions WHERE char = $char AND kind = $kind ORDER BY changed_at DESC, id DESC LIMIT $limit"),
      eventPut: p(`INSERT OR IGNORE INTO events (char, stream, install, seq, t, origin, ingested_at, json)
        VALUES ($char, $stream, $install, $seq, $t, $origin, $ingestedAt, $json)`),
      streams: p("SELECT stream, count(*) AS count, min(t) AS first, max(t) AS last FROM events WHERE char = $char GROUP BY stream ORDER BY stream"),
      itemPut: p(`INSERT INTO items (id, name, quality, item_level, req_level, type, sub_type, equip_loc, sell_price, stack, bind, seen)
        VALUES ($id, $name, $quality, $itemLevel, $reqLevel, $type, $subType, $equipLoc, $sellPrice, $stack, $bind, $seen)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, quality = excluded.quality, item_level = excluded.item_level,
          req_level = excluded.req_level, type = excluded.type, sub_type = excluded.sub_type, equip_loc = excluded.equip_loc,
          sell_price = excluded.sell_price, stack = excluded.stack, bind = excluded.bind, seen = excluded.seen
        WHERE excluded.seen IS NULL OR items.seen IS NULL OR excluded.seen >= items.seen`),
      itemGet: p("SELECT * FROM items WHERE id = $id"),
      itemSearch: p("SELECT * FROM items WHERE name LIKE $pattern ESCAPE '\\' ORDER BY length(name), id LIMIT $limit"),
      spellPut: p(`INSERT INTO spells (id, name, rank) VALUES ($id, $name, $rank)
        ON CONFLICT(id) DO UPDATE SET name = excluded.name, rank = excluded.rank`),
      spellGet: p("SELECT * FROM spells WHERE id = $id"),
      tpPut: p(`INSERT INTO third_party (source, addon, key, captured_at, ingested_at, json) VALUES ($source, $addon, $key, $capturedAt, $ingestedAt, $json)
        ON CONFLICT(source, addon, key) DO UPDATE SET captured_at = excluded.captured_at, ingested_at = excluded.ingested_at, json = excluded.json`),
      tpDeleteFile: p("DELETE FROM third_party WHERE source = $source AND addon = $addon AND substr(key, 1, length($prefix)) = $prefix"),
      tpGet: p("SELECT * FROM third_party WHERE addon = $addon AND key = $key ORDER BY captured_at DESC LIMIT 1"),
      tpGetSrc: p("SELECT * FROM third_party WHERE addon = $addon AND key = $key AND source = $source"),
      tpList: p("SELECT source, addon, key, captured_at FROM third_party ORDER BY addon, key, source"),
      cursorGet: p("SELECT * FROM live_cursor WHERE source = $source AND file = $file"),
      cursorPut: p(`INSERT INTO live_cursor (source, file, offset, anchor, head, inode, session, updated_at) VALUES ($source, $file, $offset, $anchor, $head, NULL, $session, $at)
        ON CONFLICT(source, file) DO UPDATE SET offset = excluded.offset, anchor = excluded.anchor, head = excluded.head, session = excluded.session, updated_at = excluded.updated_at`),
    };
  }

  close(): void {
    this.db.close();
  }

  transaction<T>(fn: () => T): T {
    return this.db.transaction(fn)();
  }

  // ---- sources -------------------------------------------------------------

  registerSource(id: string, kind: "local" | "ssh", capture: Capture): void {
    this.q.sourceUpsert!.run({ id, kind, capture });
  }
  setHello(id: string, hello: SourceHello): void {
    this.q.sourceHello!.run({ id, json: JSON.stringify(hello), at: now() });
  }
  setGame(id: string, game: GameRunning): void {
    this.q.sourceGame!.run({ id, json: JSON.stringify(game), at: game.checkedAt });
  }
  setSyncResult(id: string, report: SyncReport, error: string | null): void {
    this.q.sourceSync!.run({ id, at: report.finishedAt, json: JSON.stringify(report), error });
  }
  setSourceError(id: string, error: string | null): void {
    this.q.sourceError!.run({ id, error });
  }

  sourceStates(): SourceState[] {
    return (this.q.sources!.all() as Row[]).map((r) => ({
      id: r.id as string,
      kind: r.kind as "local" | "ssh",
      capture: r.capture as Capture,
      hello: parseJson(r.hello_json) as SourceHello | null,
      game: parseJson(r.game_json) as GameRunning | null,
      lastSyncAt: (r.last_sync_at as number | null) ?? null,
      lastSyncResult: parseJson(r.last_sync_json) as SyncReport | null,
      error: (r.error as string | null) ?? null,
    }));
  }

  // ---- files ---------------------------------------------------------------

  getFile(source: string, path: string): FileRow | null {
    const r = this.q.fileGet!.get({ source, path }) as Row | null;
    if (!r) return null;
    return { source, path, size: r.size as number, mtimeMs: r.mtime_ms as number, sha256: r.sha256 as string, readAt: r.read_at as number };
  }
  putFile(f: FileRow): void {
    this.q.filePut!.run({ source: f.source, path: f.path, size: f.size, mtime: f.mtimeMs, sha: f.sha256, at: f.readAt });
  }

  // ---- characters ----------------------------------------------------------

  /** Merge a character: identity fields come from the newest information, firstSeen/lastSeen widen. */
  upsertCharacter(c: CharacterInput): CharacterRow {
    const old = this.characterByKey(c.key);
    const t = now();
    // Unknown times must not move lastSeen to "now" for a known character.
    const firstIn = c.firstSeen ?? c.lastSeen ?? old?.firstSeen ?? t;
    const lastIn = c.lastSeen ?? c.firstSeen ?? old?.lastSeen ?? t;
    const newer = !old || lastIn >= old.lastSeen;
    const pick = <K extends keyof CharacterRow>(k: K): CharacterRow[K] => {
      const v = (c as CharacterRow)[k];
      if (!old) return v;
      if (v === null || v === undefined || v === "") return old[k];
      return newer ? v : (old[k] ?? v);
    };
    const row: CharacterRow = {
      key: c.key,
      source: pick("source"), account: pick("account"), realmDir: pick("realmDir"), name: pick("name"),
      realm: pick("realm"), class: pick("class"), className: pick("className"), race: pick("race"),
      faction: pick("faction"), level: pick("level"), region: pick("region"),
      firstSeen: old ? Math.min(old.firstSeen, firstIn) : firstIn,
      lastSeen: old ? Math.max(old.lastSeen, lastIn) : lastIn,
    };
    this.q.charPut!.run({ ...row });
    return row;
  }

  characterByKey(key: string): CharacterRow | null {
    const r = this.q.charGet!.get({ key }) as Row | null;
    return r ? toCharacter(r) : null;
  }

  characters(): CharacterRow[] {
    return (this.q.chars!.all() as Row[]).map(toCharacter);
  }

  resolveCharacter(sel?: string): CharacterRow | null {
    const all = this.characters();
    if (sel === undefined || sel.trim() === "") return all[0] ?? null;
    const s = sel.trim();
    const exact = all.find((c) => c.key === s);
    if (exact) return exact;
    const lower = s.toLowerCase();
    const byKey = all.find((c) => c.key.toLowerCase() === lower);
    if (byKey) return byKey;
    const full = (c: CharacterRow) => [c.realm, c.realmDir].filter(Boolean).map((r) => `${c.name}-${r}`.toLowerCase());
    const byFull = all.find((c) => full(c).includes(lower));
    if (byFull) return byFull;
    // all is ordered by lastSeen desc, so the first name match is the most recently seen one.
    return all.find((c) => c.name.toLowerCase() === lower) ?? null;
  }

  // ---- snapshots -----------------------------------------------------------

  /** Merge rule: newer capturedAt wins; on a tie live beats saved. Versions are appended when changedAt moves. */
  putSnapshot(s: SnapshotInput): SnapshotResult {
    const old = this.q.snapGet!.get({ char: s.char, kind: s.kind }) as Row | null;
    const ingestedAt = now();
    const json = JSON.stringify(s.data ?? null);
    const params = { char: s.char, kind: s.kind, capturedAt: s.capturedAt, changedAt: s.changedAt, origin: s.origin, savedAt: s.savedAt, ingestedAt, json };
    let result: SnapshotResult;
    if (!old) result = "inserted";
    else {
      const oldAt = old.captured_at as number;
      const wins = s.capturedAt > oldAt || (s.capturedAt === oldAt && s.origin === "live" && old.origin === "saved");
      if (!wins) {
        if (s.capturedAt === oldAt && s.origin === old.origin) {
          this.q.snapTouch!.run({ char: s.char, kind: s.kind, savedAt: s.savedAt });
          return "touched";
        }
        // An older capture can still be a version we have not seen (e.g. a live gap filled from the save).
        this.addVersion(params);
        return "ignored";
      }
      result = "replaced";
    }
    this.q.snapPut!.run(params);
    this.addVersion(params);
    return result;
  }

  private addVersion(params: Record<string, string | number | null>): void {
    const r = this.q.verPut!.run(params);
    if (r.changes > 0) this.q.verPrune!.run({ char: params.char as string, kind: params.kind as string, keep: VERSIONS_KEPT });
  }

  snapshot(char: string, kind: string): SnapshotRow | null {
    const r = this.q.snapGet!.get({ char, kind }) as Row | null;
    return r ? toSnapshot(r) : null;
  }

  snapshots(char: string, prefix?: string): SnapshotRow[] {
    const rows = prefix ? this.q.snapsPrefix!.all({ char, prefix }) : this.q.snapsAll!.all({ char });
    return (rows as Row[]).map(toSnapshot);
  }

  versions(char: string, kind: string, limit = VERSIONS_KEPT): SnapshotRow[] {
    return (this.q.verList!.all({ char, kind, limit: clampInt(limit, 1, 1000) }) as Row[]).map(toSnapshot);
  }

  // ---- events --------------------------------------------------------------

  /** Insert events, ignoring duplicates on (char, stream, install, seq). Returns the rows actually added. */
  putEvents(rows: EventRow[]): EventRow[] {
    const added: EventRow[] = [];
    const ingestedAt = now();
    for (const e of rows) {
      const r = this.q.eventPut!.run({ char: e.char, stream: e.stream, install: e.install, seq: e.seq, t: e.t, origin: e.origin, ingestedAt, json: JSON.stringify(e.data) });
      if (r.changes > 0) added.push(e);
    }
    return added;
  }

  events(q: EventQuery): { rows: EventRow[]; total: number } {
    const where = ["char = $char"];
    const params: Record<string, string | number> = { char: q.char };
    const streams = q.stream === undefined ? [] : Array.isArray(q.stream) ? q.stream : [q.stream];
    if (streams.length) {
      where.push(`stream IN (${streams.map((_, i) => `$s${i}`).join(", ")})`);
      streams.forEach((s, i) => (params[`s${i}`] = s));
    }
    if (q.since !== undefined) { where.push("t >= $since"); params.since = q.since; }
    if (q.until !== undefined) { where.push("t <= $until"); params.until = q.until; }
    const w = where.join(" AND ");
    const total = (this.db.query(`SELECT count(*) AS n FROM events WHERE ${w}`).get(params) as { n: number }).n;
    const dir = q.order === "asc" ? "ASC" : "DESC";
    const limit = clampInt(q.limit ?? 100, 1, 10000);
    const offset = clampInt(q.offset ?? 0, 0, Number.MAX_SAFE_INTEGER);
    const rows = this.db
      .query(`SELECT * FROM events WHERE ${w} ORDER BY t ${dir}, stream ${dir}, seq ${dir} LIMIT ${limit} OFFSET ${offset}`)
      .all(params) as Row[];
    return { rows: rows.map(toEvent), total };
  }

  streams(char: string): Array<{ stream: string; count: number; first: number; last: number }> {
    return this.q.streams!.all({ char }) as Array<{ stream: string; count: number; first: number; last: number }>;
  }

  // ---- items and spells ----------------------------------------------------

  putItems(items: ItemInfo[]): void {
    for (const i of items) this.q.itemPut!.run({ ...i });
  }
  putSpells(spells: SpellInfo[]): void {
    for (const s of spells) this.q.spellPut!.run({ ...s });
  }
  item(id: number): ItemInfo | null {
    const r = this.q.itemGet!.get({ id }) as Row | null;
    return r ? toItem(r) : null;
  }
  items(ids: number[]): Map<number, ItemInfo> {
    const out = new Map<number, ItemInfo>();
    const unique = [...new Set(ids.filter((n) => Number.isInteger(n)))];
    for (let i = 0; i < unique.length; i += 500) {
      const chunk = unique.slice(i, i + 500);
      const rows = this.db.query(`SELECT * FROM items WHERE id IN (${chunk.map(() => "?").join(",")})`).all(...chunk) as Row[];
      for (const r of rows) out.set(r.id as number, toItem(r));
    }
    return out;
  }
  searchItems(text: string, limit = 50): ItemInfo[] {
    const t = text.trim();
    if (!t) return [];
    const lim = clampInt(limit, 1, 1000);
    const out: ItemInfo[] = [];
    if (/^\d+$/.test(t)) {
      const byId = this.item(Number(t));
      if (byId) out.push(byId);
    }
    const pattern = `%${t.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
    for (const r of this.q.itemSearch!.all({ pattern, limit: lim }) as Row[]) {
      if (!out.some((o) => o.id === r.id)) out.push(toItem(r));
    }
    return out.slice(0, lim);
  }
  spell(id: number): SpellInfo | null {
    const r = this.q.spellGet!.get({ id }) as Row | null;
    return r ? { id: r.id as number, name: (r.name as string | null) ?? null, rank: (r.rank as string | null) ?? null } : null;
  }

  // ---- third party ---------------------------------------------------------

  /** Replace all rows of one addon whose keys start with keyPrefix (one file) by the new set. */
  replaceThirdParty(source: string, addon: string, keyPrefix: string, rows: ThirdPartyRow[]): void {
    this.q.tpDeleteFile!.run({ source, addon, prefix: keyPrefix });
    const ingestedAt = now();
    for (const r of rows) {
      this.q.tpPut!.run({ source: r.source, addon: r.addon, key: r.key, capturedAt: r.capturedAt, ingestedAt, json: JSON.stringify(r.data) });
    }
  }

  thirdParty(addon: string, key: string, source?: string): ThirdPartyRow | null {
    const r = (source ? this.q.tpGetSrc!.get({ addon, key, source }) : this.q.tpGet!.get({ addon, key })) as Row | null;
    if (!r) return null;
    return { source: r.source as string, addon, key, capturedAt: r.captured_at as number, data: parseJson(r.json) };
  }

  thirdPartyList(): Array<Omit<ThirdPartyRow, "data">> {
    return (this.q.tpList!.all() as Row[]).map((r) => ({ source: r.source as string, addon: r.addon as string, key: r.key as string, capturedAt: r.captured_at as number }));
  }

  // ---- live cursor ---------------------------------------------------------

  getCursor(source: string, file: string): CursorRow | null {
    const r = this.q.cursorGet!.get({ source, file }) as Row | null;
    if (!r) return null;
    const anchor = r.anchor instanceof Uint8Array ? r.anchor : null;
    const head = r.head instanceof Uint8Array ? r.head : null;
    return { source, file, offset: r.offset as number, anchor, head, session: (r.session as string | null) ?? null, updatedAt: r.updated_at as number };
  }
  putCursor(c: Omit<CursorRow, "updatedAt">): void {
    this.q.cursorPut!.run({ source: c.source, file: c.file, offset: c.offset, anchor: c.anchor, head: c.head ?? null, session: c.session, at: now() });
  }
}

function parseJson(v: unknown): unknown {
  if (typeof v !== "string") return null;
  try {
    return JSON.parse(v);
  } catch {
    return null;
  }
}

function clampInt(n: number, lo: number, hi: number): number {
  const v = Number.isFinite(n) ? Math.trunc(n) : lo;
  return Math.min(hi, Math.max(lo, v));
}

function toCharacter(r: Row): CharacterRow {
  return {
    key: r.key as string, source: r.source as string, account: r.account as string, realmDir: r.realm_dir as string,
    name: r.name as string, realm: (r.realm as string | null) ?? null, class: (r.class as string | null) ?? null,
    className: (r.class_name as string | null) ?? null, race: (r.race as string | null) ?? null,
    faction: (r.faction as string | null) ?? null, level: (r.level as number | null) ?? null,
    region: (r.region as number | null) ?? null, firstSeen: r.first_seen as number, lastSeen: r.last_seen as number,
  };
}

function toSnapshot(r: Row): SnapshotRow {
  return {
    char: r.char as string, kind: r.kind as string, capturedAt: r.captured_at as number, changedAt: r.changed_at as number,
    origin: r.origin as Origin, ingestedAt: r.ingested_at as number, data: parseJson(r.json),
  };
}

function toEvent(r: Row): EventRow {
  return {
    char: r.char as string, stream: r.stream as string, install: r.install as string, seq: r.seq as number, t: r.t as number,
    origin: r.origin as Origin, data: (parseJson(r.json) ?? {}) as Record<string, unknown>,
  };
}

function toItem(r: Row): ItemInfo {
  const n = (k: string) => (r[k] as number | null) ?? null;
  const s = (k: string) => (r[k] as string | null) ?? null;
  return {
    id: r.id as number, name: s("name"), quality: n("quality"), itemLevel: n("item_level"), reqLevel: n("req_level"),
    type: s("type"), subType: s("sub_type"), equipLoc: s("equip_loc"), sellPrice: n("sell_price"), stack: n("stack"),
    bind: n("bind"), seen: n("seen"),
  };
}
