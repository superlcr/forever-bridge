// Auctionator account save: price database per realm/faction and the own posting history.
// Price rows are CBOR blobs inside Lua strings (split in numbered chunks, flagged "serialized").
import type { LuaValue } from "../../core/types.ts";
import { latin1ToBytes } from "../../lua/sv-parser.ts";
import { luaToJs } from "../../lua/to-js.ts";
import { decodeCbor } from "../../util/cbor.ts";
import { entriesOf, int, isObj } from "../addon.ts";
import type { AuctionatorPostings, AuctionatorPrice, AuctionatorPriceDb, ReaderContext, ReaderOutput, ThirdPartyReader } from "./types.ts";

/** Auctionator counts days from 2020-01-01; this converts to Unix days. */
export const AUCTIONATOR_DAY_OFFSET = 18262;

const PRICE = "AUCTIONATOR_PRICE_DATABASE";
const POSTS = "AUCTIONATOR_POSTING_HISTORY";

export const auctionatorReader: ThirdPartyReader = {
  addon: "auctionator",
  file: "Auctionator.lua",
  scope: "account",
  names: [PRICE, POSTS],
  binary: [PRICE, POSTS],
  keyPrefix: (ctx) => `${ctx.account}/`,
  read(values, ctx) {
    const out: ReaderOutput[] = [];
    const db = values.get(PRICE);
    const dbJs = db === undefined ? null : luaToJs(db, { emptyAs: "object" });
    if (isObj(dbJs)) {
      for (const [realmKey, v] of Object.entries(dbJs)) {
        if (realmKey.startsWith("__") || !isObj(v)) continue;
        // Binary mode keeps keys as Latin-1 byte strings; realm names may be UTF-8 (Chinese realms).
        const text = Buffer.from(realmKey, "latin1").toString("utf8");
        out.push({ key: `${ctx.account}/prices/${text}`, data: priceDb(text, v) });
      }
    }
    const posts = values.get(POSTS);
    if (posts !== undefined) out.push({ key: `${ctx.account}/postings`, data: postings(posts) });
    return out;
  },
};

/** "Realm Faction": the last word is the faction; a missing faction means a neutral house. */
export function splitRealmKey(realmKey: string): { realm: string; faction: string; house: "faction" | "neutral" } {
  const sp = realmKey.lastIndexOf(" ");
  const realm = sp > 0 ? realmKey.slice(0, sp) : realmKey;
  const faction = sp > 0 ? realmKey.slice(sp + 1) : "Neutral";
  return { realm, faction, house: faction.toLowerCase() === "neutral" ? "neutral" : "faction" };
}

export function itemIdFromKey(key: string): number | null {
  const m = /^(?:[a-z]+:)?(\d+)/.exec(key);
  return m ? Number(m[1]) : null;
}

function unixDay(aDay: number): number {
  return aDay + AUCTIONATOR_DAY_OFFSET;
}

/** Merge the serialized chunks (or a plain table) into one item map. */
function priceRows(realm: Record<string, unknown>): Record<string, unknown> {
  if (realm.serialized !== true) {
    const plain: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(realm)) if (isObj(v)) plain[k] = v;
    return plain;
  }
  const merged: Record<string, unknown> = {};
  const chunks = Object.entries(realm).filter(([k, v]) => /^\d+$/.test(k) && typeof v === "string").sort((a, b) => Number(a[0]) - Number(b[0]));
  for (const [, blob] of chunks) {
    try {
      const decoded = decodeCbor(latin1ToBytes(blob as string), { bytesAsText: true });
      if (isObj(decoded)) Object.assign(merged, decoded);
    } catch {
      // a damaged chunk loses only its own items
    }
  }
  return merged;
}

function priceDb(realmKey: string, realm: Record<string, unknown>): AuctionatorPriceDb {
  const items: Record<string, AuctionatorPrice> = {};
  for (const [key, row] of Object.entries(priceRows(realm))) {
    if (!isObj(row)) continue;
    const min = int(row.m);
    if (min === null) continue;
    const days = new Map<number, { high: number | null; low: number | null; available: number | null }>();
    const slot = (d: number) => days.get(d) ?? (days.set(d, { high: null, low: null, available: null }), days.get(d)!);
    for (const [d, p] of entriesOf(row.h)) if (int(p) !== null && /^\d+$/.test(d)) slot(Number(d)).high = int(p);
    for (const [d, p] of entriesOf(row.l)) if (int(p) !== null && /^\d+$/.test(d)) slot(Number(d)).low = int(p);
    for (const [d, n] of entriesOf(row.a)) if (int(n) !== null && /^\d+$/.test(d)) slot(Number(d)).available = int(n);
    const history = [...days.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([d, v]): [number, number | null, number | null, number | null] => [unixDay(d), v.high, v.low, v.available]);
    const last = history.length ? history[history.length - 1]![0] : null;
    items[key] = { itemId: itemIdFromKey(key), min, day: last, history };
  }
  return { realmKey, ...splitRealmKey(realmKey), items };
}

function postings(v: LuaValue): AuctionatorPostings {
  const js = luaToJs(v, { emptyAs: "object" });
  const items: AuctionatorPostings["items"] = {};
  if (!isObj(js)) return { items };
  for (const [key, rows] of Object.entries(js)) {
    if (key.startsWith("__")) continue;
    const list: Array<{ time: number; price: number; quantity: number }> = [];
    for (const [, r] of entriesOf(rows)) {
      if (!isObj(r)) continue;
      const time = int(r.time), price = int(r.price), quantity = int(r.quantity);
      if (time !== null && price !== null && quantity !== null && price >= 0 && quantity > 0) list.push({ time, price, quantity });
    }
    if (list.length) items[key] = list.sort((a, b) => a.time - b.time);
  }
  return { items };
}

export type { ReaderContext };
