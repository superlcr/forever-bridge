// Reader tests: synthetic fixtures always; the real samples (Git-ignored, from gamepc) when present.
import { describe, expect, test } from "bun:test";
import { deflateRawSync } from "node:zlib";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { LuaValue } from "../../src/core/types.ts";
import { auctionatorReader, splitRealmKey } from "../../src/ingest/readers/auctionator.ts";
import { journalatorReader } from "../../src/ingest/readers/journalator.ts";
import { instanceLogV2Reader, legacyInstanceLogReader } from "../../src/ingest/readers/instancelog.ts";
import { questieReader } from "../../src/ingest/readers/questie.ts";
import { skillUpForeverReader } from "../../src/ingest/readers/skillupforever.ts";
import type { ReaderContext, ThirdPartyReader } from "../../src/ingest/readers/types.ts";
import { parseSavedVariables } from "../../src/lua/sv-parser.ts";
import { FIXTURES } from "../helpers/fake-wow.ts";

const ctx: ReaderContext = { source: "s", account: "ACC", capturedAt: 1, stripOtherPlayers: true };
const run = (r: ThirdPartyReader, bytes: Uint8Array | string) =>
  r.read(parseSavedVariables(typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes, { only: r.names, binary: r.binary }) as Map<string, LuaValue>, ctx);

/** Minimal CBOR encoder for test data (maps with text keys, unsigned ints, Lua strings as byte strings). */
function cbor(v: unknown): number[] {
  const head = (major: number, n: number): number[] => {
    if (n < 24) return [(major << 5) | n];
    if (n < 256) return [(major << 5) | 24, n];
    if (n < 65536) return [(major << 5) | 25, n >> 8, n & 255];
    return [(major << 5) | 26, (n >>> 24) & 255, (n >> 16) & 255, (n >> 8) & 255, n & 255];
  };
  if (typeof v === "number") return head(0, v);
  if (typeof v === "string") { const b = [...Buffer.from(v)]; return [...head(2, b.length), ...b]; }
  const entries = Object.entries(v as Record<string, unknown>);
  return [...head(5, entries.length), ...entries.flatMap(([k, x]) => [...cbor(/^\d+$/.test(k) ? Number(k) : k), ...cbor(x)])];
}
const luaBytes = (bytes: number[]) => bytes.map((b) => String.fromCharCode(92) + String(b).padStart(3, "0")).join("");

describe("auctionator", () => {
  test("serialized CBOR chunks and posting history", () => {
    const chunk1 = cbor({ "12359": { m: 1100, h: { "2552": 1100, "2550": 1300 }, a: { "2552": 4 } } });
    const chunk2 = cbor({ "gr:9841:11": { m: 700, h: { "2552": 700 } } });
    const src = [
      "AUCTIONATOR_PRICE_DATABASE = {",
      `["PvE Alliance"] = { "${luaBytes(chunk1)}", "${luaBytes(chunk2)}", ["serialized"] = true },`,
      "[\"__dbversion\"] = 8,",
      "}",
      "AUCTIONATOR_POSTING_HISTORY = { [\"765\"] = { { [\"price\"] = 96, [\"quantity\"] = 1, [\"time\"] = 20 }, { [\"price\"] = 81, [\"quantity\"] = 2, [\"time\"] = 10 } } }",
    ].join(String.fromCharCode(10));
    const out = run(auctionatorReader, src);
    expect(out.map((o) => o.key)).toEqual(["ACC/prices/PvE Alliance", "ACC/postings"]);
    const db = out[0]!.data as any;
    expect(db).toMatchObject({ realm: "PvE", faction: "Alliance", house: "faction" });
    expect(db.items["12359"]).toEqual({ itemId: 12359, min: 1100, day: 2552 + 18262, history: [[2550 + 18262, 1300, null, null], [2552 + 18262, 1100, null, 4]] });
    expect(db.items["gr:9841:11"].itemId).toBe(9841);
    expect((out[1]!.data as any).items["765"].map((r: any) => r.time)).toEqual([10, 20]);
    expect(splitRealmKey("Some Realm Neutral")).toEqual({ realm: "Some Realm", faction: "Neutral", house: "neutral" });
  });
});

describe("journalator", () => {
  /** LibSerialize v1 image of {Invoices = {row}} built by hand (small strings, small ints, tables). */
  function archive(): string {
    const s = (x: string) => { const b = [...Buffer.from(x)]; if (b.length >= 16) throw new Error("short strings only"); return [(b.length << 4) | 2, ...b]; };
    const n = (x: number) => (x < 128 ? [(x << 1) | 1] : [((x & 15) << 4) | 4, x >> 4]);
    const map = (count: number) => [(count << 4) | 6];
    const row = [...map(5), ...s("time"), ...n(1000), ...s("value"), ...n(275), ...s("playerName"), ...s("Other Guy"),
      ...s("source"), ...map(2), ...s("character"), ...s("Me"), ...s("realm"), ...s("PvE"), ...s("invoiceType"), ...s("seller")];
    const image = Uint8Array.from([1, ...map(1), ...s("Invoices"), (1 << 4) | 10, ...row]);
    const packed = deflateRawSync(image);
    const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()";
    let out = "", bits = 0, width = 0;
    for (const byte of packed) { bits |= byte << width; width += 8; while (width >= 6) { out += alphabet[bits & 63]; bits >>= 6; width -= 6; } }
    if (width > 0) out += alphabet[bits & 63];
    return out;
  }

  test("decodes archives and drops other players' names", () => {
    const src = `JOURNALATOR_LOGS = nil\nJOURNALATOR_ARCHIVE = { ["stores"] = { ["SometimesLocked"] = { ["Logs-1"] = { ["data"] = "${archive()}", ["version"] = 1 } } } }`;
    const out = run(journalatorReader, src);
    const data = out[0]!.data as any;
    expect(data.archives).toBe(1);
    expect(data.kinds.Invoices).toEqual([{ time: 1000, character: "Me", realm: "PvE", faction: null, value: 275, invoiceType: "seller" }]);
    expect(JSON.stringify(data)).not.toContain("Other Guy");
  });
});

describe("questie and legacy instancelog fixtures", () => {
  test("questie completed ids by GUID", () => {
    const out = run(questieReader, new Uint8Array(readFileSync(join(FIXTURES, "Questie.lua"))));
    expect(out).toEqual([{ key: "ACC/char/Player-6953-0000ABCD", data: { charKey: "Testchar", guid: "Player-6953-0000ABCD", completed: [33, 176], tracked: [], journey: [] } }]);
  });
  test("lain instance log", () => {
  const out = run(legacyInstanceLogReader, new Uint8Array(readFileSync(join(FIXTURES, "LegacyInstanceLog.lua"))));
    expect(out[0]!.data).toMatchObject({ version: 1, rule: { limit: 2, window: 60 }, entries: [{ name: "黑石深渊", key: 230, inside: false }] });
    expect(out[0]!.key).toBe("ACC/db-legacy");
  });
  test("instance log after the rename (InstanceLog.lua / InstanceLogDB)", () => {
  const legacy = readFileSync(join(FIXTURES, "LegacyInstanceLog.lua"), "utf8").replace(/^LainInstanceLogDB =/m, "InstanceLogDB =");
  const out = run(instanceLogV2Reader, legacy);
  expect(instanceLogV2Reader.file).toBe("InstanceLog.lua");
    expect(out[0]!.key).toBe("ACC/db");
    expect(out[0]!.data).toMatchObject({ rule: { limit: 2, window: 60 }, entries: [{ name: "黑石深渊" }] });
  });
  test("instance log readers keep distinct addon ids", () => {
    expect(instanceLogV2Reader.addon).toBe("instancelog");
    expect(legacyInstanceLogReader.addon).toBe("instancelog-legacy");
  });
});

const SAMPLES = join(import.meta.dir, "..", "..", "..", "local", "forever-bridge-samples");
const sample = (rel: string) => new Uint8Array(readFileSync(join(SAMPLES, rel)));
describe.skipIf(!existsSync(SAMPLES))("real samples from gamepc", () => {
  test("Auctionator: price DB decoded", () => {
    const out = run(auctionatorReader, sample("account/Auctionator.lua"));
    const db = out.find((o) => o.key.includes("/prices/"))!.data as any;
    expect(Object.keys(db.items).length).toBeGreaterThan(1000);
    const any = Object.values<any>(db.items)[0];
    expect(any.min).toBeGreaterThan(0);
    expect(any.day).toBeGreaterThan(20000);
    expect(Object.keys((out.find((o) => o.key.endsWith("/postings"))!.data as any).items).length).toBeGreaterThan(10);
  });
  test("Journalator: archives decoded, no partner names", () => {
    const data = run(journalatorReader, sample("account/Journalator.lua"))[0]!.data as any;
    expect(data.archives).toBeGreaterThan(0);
    expect(data.kinds.Invoices.length).toBeGreaterThan(10);
    const text = JSON.stringify(data);
    for (const field of ["playerName", "recipient", "\"player\""]) expect(text).not.toContain(field);
  });
  test("Questie: completed quests per character", () => {
    const out = run(questieReader, sample("account/Questie.lua"));
    const lain = out.find((o) => (o.data as any).charKey === "Testchar")!;
    expect(lain.key).toMatch(/^ACC\/char\/Player-/);
    expect((lain.data as any).completed.length).toBeGreaterThan(1000);
  });
  test("legacy InstanceLog and SkillUpForever", () => {
    expect((run(legacyInstanceLogReader, sample("account/LainInstanceLog.lua"))[0]!.data as any).entries.length).toBeGreaterThan(0);
    const su = run(skillUpForeverReader, sample("account/SkillUpForever.lua"))[0]!.data as any;
    expect(Object.keys(su.trainer).length).toBeGreaterThan(0);
    expect(Object.keys(su.professionIDs).length).toBeGreaterThan(0);
  });
});
