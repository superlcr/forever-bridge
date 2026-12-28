// Shared contracts between layers. Keep this file small and stable; every module imports from here.

/** Read-only access to one WoW installation, on this machine or another one (design.md 5.1). */
export interface FileEntry { name: string; dir: boolean; size: number; mtimeMs: number }
export interface FileStat { size: number; mtimeMs: number }
export interface GameRunning { running: boolean; names: string[]; checkedAt: number; error?: string }
export interface SourceHello { os: string; version: string; wowRoot: string; flavors: string[] }

export interface Source {
  readonly id: string;
  readonly kind: "local" | "ssh";
  hello(): Promise<SourceHello>;
  gameRunning(): Promise<GameRunning>;
  /** rel is relative to wowRoot, "/" separated. */
  list(rel: string): Promise<FileEntry[]>;
  stat(rel: string): Promise<FileStat | null>;
  read(rel: string, offset?: number, length?: number): Promise<Uint8Array>;
  close(): Promise<void>;
}

export type Capture = "offline" | "live";

export interface SourceConfig {
  id: string;
  kind: "local" | "ssh";
  wowRoot: string;
  flavor: string;               // "_forever_"
  capture: Capture;             // default "offline"
  offlineWatch: boolean;        // offline mode only: poll mtimes every 60 s while the game is not running
  processNames: string[];       // treated as "game running"
  host?: string;                // ssh
  remoteBinary?: string;        // ssh
  sshArgs?: string[];           // ssh
  remoteShell?: "powershell" | "posix"; // ssh; default powershell when remoteBinary ends with .exe, else posix
  connectTimeoutSeconds?: number; // ssh; default 10
  account?: string;             // optional: restrict to one WTF/Account/<name>
}

export interface Config {
  sources: SourceConfig[];
  http: { host: string; port: number; token: string | null };
  dataDir: string;
  mcp: { tools: "grouped" | "flat" };
  privacy: { stripOtherPlayers: boolean };
}

/** Lua values as parsed from SavedVariables. Tables keep insertion order; array part is detected later. */
export type LuaValue = null | boolean | number | string | LuaTable;
export interface LuaTable { readonly kind: "table"; entries: Array<[LuaKey, LuaValue]> }
export type LuaKey = string | number | boolean;

export type Origin = "saved" | "live";

/** One character as known to the store. key = player GUID when known, else "<realmDir>/<name>". */
export interface CharacterRow {
  key: string; source: string; account: string; realmDir: string;
  name: string; realm: string | null; class: string | null; className: string | null;
  race: string | null; faction: string | null; level: number | null; region: number | null;
  firstSeen: number; lastSeen: number;
}

export interface SnapshotRow {
  char: string; kind: string; capturedAt: number; changedAt: number; origin: Origin;
  ingestedAt: number; data: unknown;
}

export interface EventRow {
  char: string; stream: string; install: string; seq: number; t: number; origin: Origin; data: Record<string, unknown>;
}

export interface ItemInfo { id: number; name: string | null; quality: number | null; itemLevel: number | null; reqLevel: number | null;
  type: string | null; subType: string | null; equipLoc: string | null; sellPrice: number | null; stack: number | null; bind: number | null; seen: number | null }
export interface SpellInfo { id: number; name: string | null; rank: string | null }

export interface EventQuery {
  char: string; stream?: string | string[]; since?: number; until?: number;
  limit?: number; offset?: number; order?: "asc" | "desc";
}

export interface ThirdPartyRow { source: string; addon: string; key: string; capturedAt: number; data: unknown }

export interface SourceState {
  id: string; kind: "local" | "ssh"; capture: Capture;
  hello: SourceHello | null; game: GameRunning | null;
  lastSyncAt: number | null; lastSyncResult: SyncReport | null; error: string | null;
}

export interface SyncReport {
  source: string; startedAt: number; finishedAt: number;
  skipped: null | "game_running" | "unchanged" | "source_unavailable";
  filesRead: string[]; snapshots: number; events: number; characters: number; thirdParty: number;
  warnings: string[];
}

/** Read side of the store. Implemented by store/db.ts; consumed by capabilities. All times epoch seconds. */
export interface StoreReader {
  characters(): CharacterRow[];
  /** sel = GUID key, "Name" or "Name-Realm"; undefined = character with the latest lastSeen. */
  resolveCharacter(sel?: string): CharacterRow | null;
  snapshot(char: string, kind: string): SnapshotRow | null;
  /** All current snapshots of a character, optionally only kinds starting with prefix (e.g. "prof."). */
  snapshots(char: string, prefix?: string): SnapshotRow[];
  versions(char: string, kind: string, limit?: number): SnapshotRow[];
  events(q: EventQuery): { rows: EventRow[]; total: number };
  streams(char: string): Array<{ stream: string; count: number; first: number; last: number }>;
  item(id: number): ItemInfo | null;
  items(ids: number[]): Map<number, ItemInfo>;
  searchItems(text: string, limit?: number): ItemInfo[];
  spell(id: number): SpellInfo | null;
  thirdParty(addon: string, key: string, source?: string): ThirdPartyRow | null;
  thirdPartyList(): Array<Omit<ThirdPartyRow, "data">>;
  sourceStates(): SourceState[];
}

export type BridgeEvent =
  | { type: "snapshot"; char: string; kind: string; changedAt: number; origin: Origin }
  | { type: "event"; char: string; stream: string; seq: number; t: number; origin: Origin }
  | { type: "sync"; report: SyncReport }
  | { type: "game"; source: string; running: boolean };

/** Health of one live General.log tail (live sources only). Times epoch seconds. */
export interface LiveStatus {
  source: string; polls: number; lines: number; records: number; resets: number;
  /** Multi-part records whose parts never all arrived (expired or over the caps). */
  droppedParts: number;
  lastPollAt: number | null; lastRecordAt: number | null; lastError: string | null;
  /** Newest last; at most 20. */
  warnings: string[];
}

/** Owns sources, sync and live tailing. Implemented by core/bridge.ts. */
export interface Bridge {
  readonly config: Config;
  readonly store: StoreReader;
  /** Offline rule: if the game is running (or unknown) on a source, read nothing and report skipped="game_running". */
  sync(opts?: { source?: string; force?: boolean }): Promise<SyncReport[]>;
  /** Cheap: sync only if the last sync is older than maxAgeSeconds (default 30). Used before answering queries. */
  ensureFresh(maxAgeSeconds?: number): Promise<void>;
  gameRunning(source?: string): Promise<GameRunning[]>;
  /** Start live tailing / offlineWatch loops for sources configured that way. */
  start(): Promise<void>;
  stop(): Promise<void>;
  subscribe(fn: (e: BridgeEvent) => void): () => void;
  /** One entry per live source that has started tailing. */
  liveStatus(): LiveStatus[];
}

/** Capability envelope (design.md 6.1). */
export type Freshness = "live" | "saved" | "stale" | "missing";
export interface Envelope<T = unknown> {
  ok: true; capability: string; version: number;
  character: { key: string; name: string; realm: string | null } | null;
  asOf: string | null; ageSeconds: number | null; freshness: Freshness;
  sources: Array<{ id: string; capturedAt: string | null; origin: Origin | "thirdparty" | "derived" }>;
  game: { running: boolean | null; checkedAt: string | null; capture: Capture };
  data: T;
  unknown: Array<{ field: string; why: string }>;
  page?: { offset: number; limit: number; next: number | null; total: number };
}
export type ErrorCode = "no_character" | "no_data" | "bad_params" | "source_unavailable" | "game_running" | "unknown_capability" | "internal";
export interface ErrorEnvelope { ok: false; capability: string; error: { code: ErrorCode; message: string } }
