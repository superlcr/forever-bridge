// Access to third-party addon data stored by ingest/readers (store.thirdParty). Key layout and shapes are
// defined in src/ingest/readers/types.ts; reading stays tolerant so a reader change degrades to unknown[].
import type { CharacterRow, ThirdPartyRow } from "../core/types.ts";
import type { SourceRef } from "./envelope.ts";
import { isObj, str } from "./helpers.ts";
import type { CapContext } from "./registry.ts";

export function tpRef(row: ThirdPartyRow | Omit<ThirdPartyRow, "data">): SourceRef {
  return { id: `${row.addon}:${row.key}`, capturedAt: row.capturedAt, origin: "thirdparty" };
}

/** Rows of an addon whose key passes keep, limited to the context source (and the character's account) when known. */
export function tpRows(ctx: CapContext, addon: string, keep: (key: string) => boolean = () => true): ThirdPartyRow[] {
  const meta = ctx.store.thirdPartyList().filter((r) => r.addon === addon && keep(r.key) && (!ctx.sourceId || r.source === ctx.sourceId));
  const account = ctx.char?.account;
  const sameAccount = account ? meta.filter((m) => m.source === ctx.char!.source && m.key.startsWith(`${account}/`)) : [];
  const chosen = sameAccount.length ? sameAccount : meta;
  const rows: ThirdPartyRow[] = [];
  for (const m of chosen) {
    const row = ctx.store.thirdParty(m.addon, m.key, m.source);
    if (row) rows.push(row);
  }
  return rows.sort((a, b) => b.capturedAt - a.capturedAt);
}

/** Key part after "<account>/". */
export function keyTail(key: string): string {
  const i = key.indexOf("/");
  return i >= 0 ? key.slice(i + 1) : key;
}

/** The newest "<account>/db" row of an addon. */
export function dbRow(ctx: CapContext, addon: string): ThirdPartyRow | null {
  return tpRows(ctx, addon, (k) => keyTail(k) === "db")[0] ?? null;
}

const norm = (s: string) => s.toLowerCase().replace(/[\s'-]+/g, "");

/** Does a third-party character label ("Name", "Name Realm", "Name-Realm", GUID) refer to this character? */
export function charLabelMatches(label: unknown, char: CharacterRow): boolean {
  const s = str(label);
  if (!s) return false;
  if (s === char.key) return true;
  const n = norm(s);
  const name = norm(char.name);
  if (n === name) return true;
  if (char.realm && n === norm(char.name + char.realm)) return true;
  // "Name-RealmID" or "Name Something": accept when the first token is the name
  return norm(s.split(/[\s-]/)[0] ?? "") === name;
}

/** Questie row for a character: GUID match first, else charKey label match. */
export function questieRow(ctx: CapContext, char: CharacterRow): ThirdPartyRow | null {
  const rows = tpRows(ctx, "questie", (k) => keyTail(k).startsWith("char/"));
  const data = (r: ThirdPartyRow) => (isObj(r.data) ? r.data : {});
  return rows.find((r) => data(r).guid === char.key || keyTail(r.key) === `char/${char.key}`)
    ?? rows.find((r) => charLabelMatches(data(r).charKey ?? keyTail(r.key).slice(5), char))
    ?? null;
}

/** Epoch seconds from the various day/time encodings readers pass through. */
export function tpTime(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) {
    if (v > 1e11) return Math.floor(v / 1000); // ms
    if (v > 1e8) return v; // epoch s
    if (v > 0 && v < 1e6) return v * 86400; // unix day
    return null;
  }
  if (typeof v === "string") {
    const ms = Date.parse(v);
    return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
  }
  return null;
}
