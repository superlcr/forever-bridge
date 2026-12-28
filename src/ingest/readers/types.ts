// Shapes written to the third_party table. Keys: see each reader; capturedAt = save file mtime (epoch s).
// Everything here is the player's own data; other players' names are removed by the readers.
import type { LuaValue } from "../../core/types.ts";

export interface ReaderContext {
  source: string;
  account: string;
  /** Present for per-character files. */
  char?: { realmDir: string; dir: string };
  capturedAt: number;
  stripOtherPlayers: boolean;
}

export interface ReaderOutput { key: string; data: unknown }

export interface ThirdPartyReader {
  addon: string;
  /** File name inside a SavedVariables directory. */
  file: string;
  scope: "account" | "character";
  /** Top-level names to parse; everything else in the file is skipped. */
  names: string[];
  /** Names whose strings must keep raw bytes (binary blobs). */
  binary?: string[];
  /** Key prefix owned by one file, so a re-read replaces exactly that file's rows. */
  keyPrefix(ctx: ReaderContext): string;
  read(values: Map<string, LuaValue>, ctx: ReaderContext): ReaderOutput[];
}

// ---- auctionator: key "<account>/prices/<realmKey>" and "<account>/postings" ----

export interface AuctionatorPriceDb {
  realmKey: string;                 // as stored, e.g. "PvE Alliance"
  realm: string;                    // "PvE"
  faction: string;                  // "Alliance" | "Horde" | "Neutral"
  house: "faction" | "neutral";
  items: Record<string, AuctionatorPrice>; // Auctionator item key: "12359" or "gr:9841:11" (item:suffix group)
}
export interface AuctionatorPrice {
  itemId: number | null;
  min: number;                      // copper, latest lowest buyout
  day: number | null;               // Unix day (days since 1970-01-01 UTC) of the latest observation
  /** Oldest first: [unixDay, high, low, available]; Auctionator's daily high/low lowest-price and quantity seen. */
  history: Array<[number, number | null, number | null, number | null]>;
}
export interface AuctionatorPostings {
  items: Record<string, Array<{ time: number; price: number; quantity: number }>>; // own posts, oldest first
}

// ---- journalator: key "<account>/logs" ----

export interface JournalatorLogs {
  /** Kind (Invoices, Posting, Failures, Vendoring, ...) -> rows, newest last. */
  kinds: Record<string, JournalatorRow[]>;
  archives: number;
}
/** Row as stored minus other players' names; character/realm/faction lifted from row.source. */
export type JournalatorRow = Record<string, unknown> & { time: number; character: string | null; realm: string | null; faction: string | null };

// ---- questie: key "<account>/char/<GUID or Questie char key>" ----

export interface QuestieChar {
  charKey: string;                  // Questie key, e.g. "Testchar"
  guid: string | null;
  completed: number[];              // sorted quest ids
  tracked: number[];
  journey: Array<{ t: number; event: string; subType: string | null; quest: number | null; level: number | null; newLevel: number | null }>;
}

// ---- instancelog-legacy: key "<account>/db-legacy" ----

export interface LegacyInstanceLog {
  version: number | null;
  ruleVersion: number | null;
  rule: { limit: number | null; window: number | null; scope: string | null; who: string | null; start: string | null } | null;
  entries: Array<{ char: string | null; name: string | null; key: string | number | null; t: number | null; left: number | null; seen: number | null; inside: boolean; why: string | null }>;
  refusals: Array<{ t: number | null; rule: string | null; enters: number | null; holdsLeave: number | null; sinceLeave: number | null; predicted: boolean }>;
}

// ---- skillupforever: key "<account>/db" ----

export interface SkillUpForever {
  professionIDs: Record<string, number>;                  // localized profession name -> skill line id
  /** skill line id -> recipe spell id -> trainer info [cost, learnAt, yellow?, ...] as stored, plus side. */
  trainer: Record<string, Record<string, { cost: number | null; values: number[]; side: string | null }>>;
  trainerRanks: Record<string, Record<string, number>>;   // skill line id -> rank cap -> cost
  vendorPrices: Record<string, number>;                   // item id -> vendor price (copper)
  sellers: Record<string, unknown>;                       // NPC id -> {name, map, x, y, side, items}
  learned: Record<string, number[]>;                      // own character key ("Name-RealmID") -> learned recipe spell ids
  observed: Record<string, number[]>;
  routeTargets: Record<string, number>;
}
