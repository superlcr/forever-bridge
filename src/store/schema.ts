// SQLite schema and migrations (design.md 5.3). Each entry upgrades user_version by one.
import type { Database } from "bun:sqlite";

const MIGRATIONS: string[] = [
  `
  CREATE TABLE sources (
    id TEXT PRIMARY KEY,
    kind TEXT NOT NULL,
    capture TEXT NOT NULL DEFAULT 'offline',
    hello_json TEXT,
    hello_at INTEGER,
    game_json TEXT,
    game_at INTEGER,
    last_sync_at INTEGER,
    last_sync_json TEXT,
    error TEXT
  );
  CREATE TABLE files (
    source TEXT NOT NULL,
    path TEXT NOT NULL,
    size INTEGER NOT NULL,
    mtime_ms INTEGER NOT NULL,
    sha256 TEXT NOT NULL,
    read_at INTEGER NOT NULL,
    PRIMARY KEY (source, path)
  );
  CREATE TABLE characters (
    key TEXT PRIMARY KEY,
    source TEXT NOT NULL,
    account TEXT NOT NULL,
    realm_dir TEXT NOT NULL,
    name TEXT NOT NULL,
    realm TEXT,
    class TEXT,
    class_name TEXT,
    race TEXT,
    faction TEXT,
    level INTEGER,
    region INTEGER,
    first_seen INTEGER NOT NULL,
    last_seen INTEGER NOT NULL
  );
  CREATE TABLE snapshots (
    char TEXT NOT NULL,
    kind TEXT NOT NULL,
    captured_at INTEGER NOT NULL,
    changed_at INTEGER NOT NULL,
    origin TEXT NOT NULL,
    saved_at INTEGER,
    ingested_at INTEGER NOT NULL,
    json TEXT NOT NULL,
    PRIMARY KEY (char, kind)
  );
  CREATE TABLE snapshot_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    char TEXT NOT NULL,
    kind TEXT NOT NULL,
    captured_at INTEGER NOT NULL,
    changed_at INTEGER NOT NULL,
    origin TEXT NOT NULL,
    saved_at INTEGER,
    ingested_at INTEGER NOT NULL,
    json TEXT NOT NULL,
    UNIQUE (char, kind, changed_at)
  );
  CREATE TABLE events (
    char TEXT NOT NULL,
    stream TEXT NOT NULL,
    install TEXT NOT NULL,
    seq INTEGER NOT NULL,
    t INTEGER NOT NULL,
    origin TEXT NOT NULL,
    ingested_at INTEGER NOT NULL,
    json TEXT NOT NULL,
    PRIMARY KEY (char, stream, install, seq)
  );
  CREATE INDEX events_char_t ON events (char, t);
  CREATE INDEX events_char_stream_t ON events (char, stream, t);
  CREATE TABLE items (
    id INTEGER PRIMARY KEY,
    name TEXT, quality INTEGER, item_level INTEGER, req_level INTEGER,
    type TEXT, sub_type TEXT, equip_loc TEXT, sell_price INTEGER, stack INTEGER, bind INTEGER, seen INTEGER
  );
  CREATE INDEX items_name ON items (name);
  CREATE TABLE spells (
    id INTEGER PRIMARY KEY,
    name TEXT,
    rank TEXT
  );
  CREATE TABLE third_party (
    source TEXT NOT NULL,
    addon TEXT NOT NULL,
    key TEXT NOT NULL,
    captured_at INTEGER NOT NULL,
    ingested_at INTEGER NOT NULL,
    json TEXT NOT NULL,
    PRIMARY KEY (source, addon, key)
  );
  CREATE TABLE live_cursor (
    source TEXT NOT NULL,
    file TEXT NOT NULL,
    offset INTEGER NOT NULL,
    anchor BLOB,
    inode TEXT,
    session TEXT,
    updated_at INTEGER NOT NULL,
    PRIMARY KEY (source, file)
  );
  `,
  // v2: first bytes of the file the cursor belongs to. The Windows client rewrites General.log from the start
  // without changing its size, so the head is what tells a new client run apart (2026-12-27).
  `ALTER TABLE live_cursor ADD COLUMN head BLOB;`,
];

export const SCHEMA_VERSION = MIGRATIONS.length;

export function migrate(db: Database): void {
  const current = (db.query("PRAGMA user_version").get() as { user_version: number }).user_version;
  if (current > SCHEMA_VERSION) {
    throw new Error(`database schema ${current} is newer than this build (${SCHEMA_VERSION}); upgrade fb`);
  }
  for (let v = current; v < SCHEMA_VERSION; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.exec(`PRAGMA user_version = ${v + 1}`);
    })();
  }
}
