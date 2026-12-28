import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { Store, VERSIONS_KEPT } from "../../src/store/db.ts";
import { SCHEMA_VERSION } from "../../src/store/schema.ts";
import { tempDir } from "../helpers/fake-wow.ts";

const base = { source: "s", account: "A", realmDir: "95", realm: "R", class: null, className: null, race: null, faction: null, level: 60, region: 5 };

describe("store", () => {
  test("migrations set user_version and WAL; reopen is idempotent", () => {
    const path = join(tempDir("fb-db-"), "fb.sqlite");
    const s = new Store(path);
    expect((s.db.query("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(SCHEMA_VERSION);
    expect((s.db.query("PRAGMA journal_mode").get() as { journal_mode: string }).journal_mode).toBe("wal");
    s.close();
    new Store(path).close();
  });

  test("resolveCharacter: GUID, Name, Name-Realm, case-insensitive, latest default", () => {
    const s = new Store(":memory:");
    s.upsertCharacter({ ...base, key: "Player-1-AA", name: "Testchar", realm: "无尽之海", lastSeen: 100 });
    s.upsertCharacter({ ...base, key: "Player-1-BB", name: "Altchar", lastSeen: 200 });
    s.upsertCharacter({ ...base, key: "Player-2-CC", name: "testchar", realm: "Other", lastSeen: 50 });
    expect(s.resolveCharacter()!.key).toBe("Player-1-BB");
    expect(s.resolveCharacter("player-1-aa")!.key).toBe("Player-1-AA");
    expect(s.resolveCharacter("TESTCHAR")!.key).toBe("Player-1-AA");
    expect(s.resolveCharacter("Testchar-Other")!.key).toBe("Player-2-CC");
    expect(s.resolveCharacter("Testchar-无尽之海")!.key).toBe("Player-1-AA");
    expect(s.resolveCharacter("Testchar-95")!.key).toBe("Player-1-AA");
    expect(s.resolveCharacter("nobody")).toBeNull();
  });

  test("character merge keeps known fields and widens seen range", () => {
    const s = new Store(":memory:");
    s.upsertCharacter({ ...base, key: "K", name: "A", class: "MAGE", firstSeen: 10, lastSeen: 20 });
    const r = s.upsertCharacter({ ...base, key: "K", name: "A", class: null, level: 61, firstSeen: 5, lastSeen: 30 });
    expect(r).toMatchObject({ class: "MAGE", level: 61, firstSeen: 5, lastSeen: 30 });
  });

  test("snapshot merge: newer capturedAt wins, tie live beats saved, versions capped", () => {
    const s = new Store(":memory:");
    const put = (capturedAt: number, changedAt: number, origin: "saved" | "live", v: number) =>
      s.putSnapshot({ char: "K", kind: "bags", capturedAt, changedAt, origin, savedAt: null, data: { v } });
    expect(put(100, 90, "saved", 1)).toBe("inserted");
    expect(put(100, 90, "saved", 1)).toBe("touched");
    expect(put(99, 95, "live", 2)).toBe("ignored");
    expect(s.snapshot("K", "bags")!.data).toEqual({ v: 1 });
    expect(put(100, 100, "live", 3)).toBe("replaced");
    expect(s.snapshot("K", "bags")).toMatchObject({ origin: "live", data: { v: 3 } });
    expect(put(100, 100, "saved", 4)).toBe("ignored");
    expect(s.versions("K", "bags").map((v) => v.changedAt)).toEqual([100, 95, 90]);
    for (let i = 0; i < 70; i++) put(200 + i, 200 + i, "saved", i);
    expect(s.versions("K", "bags", 1000).length).toBe(VERSIONS_KEPT);
    expect(s.versions("K", "bags", 1)[0]!.changedAt).toBe(269);
    // Same changedAt with a newer capturedAt updates the current row but adds no version.
    put(300, 269, "saved", 99);
    expect(s.versions("K", "bags", 1000).length).toBe(VERSIONS_KEPT);
    s.putSnapshot({ char: "K", kind: "prof.炼金术", capturedAt: 1, changedAt: 1, origin: "saved", savedAt: null, data: {} });
    expect(s.snapshots("K", "prof.").map((r) => r.kind)).toEqual(["prof.炼金术"]);
    expect(s.snapshots("K").length).toBe(2);
  });

  test("events dedupe, query, paging, streams", () => {
    const s = new Store(":memory:");
    const ev = (stream: string, seq: number, t: number, install = "i1") => ({ char: "K", stream, install, seq, t, origin: "saved" as const, data: { seq, t } });
    expect(s.putEvents([ev("money", 1, 10), ev("money", 2, 20), ev("loot", 3, 15)]).length).toBe(3);
    expect(s.putEvents([ev("money", 1, 10), ev("money", 1, 10, "i2")]).length).toBe(1);
    const all = s.events({ char: "K" });
    expect(all.total).toBe(4);
    expect(all.rows.map((r) => r.t)).toEqual([20, 15, 10, 10]);
    const money = s.events({ char: "K", stream: "money", since: 11, order: "asc" });
    expect(money.rows.map((r) => r.seq)).toEqual([2]);
    const paged = s.events({ char: "K", stream: ["money", "loot"], limit: 2, offset: 2, order: "asc" });
    expect(paged.total).toBe(4);
    expect(paged.rows.length).toBe(2);
    expect(s.streams("K")).toEqual([{ stream: "loot", count: 1, first: 15, last: 15 }, { stream: "money", count: 3, first: 10, last: 20 }]);
  });

  test("items, spells, third party, cursor", () => {
    const s = new Store(":memory:");
    const item = (id: number, name: string, seen: number) => ({ id, name, quality: 1, itemLevel: 1, reqLevel: null, type: null, subType: null, equipLoc: null, sellPrice: 5, stack: 20, bind: null, seen });
    s.putItems([item(1, "亚麻布", 10), item(2, "毛料 50%_off", 10)]);
    s.putItems([item(1, "old name", 5)]);
    expect(s.item(1)!.name).toBe("亚麻布");
    expect(s.items([1, 2, 3]).size).toBe(2);
    expect(s.searchItems("麻").map((i) => i.id)).toEqual([1]);
    expect(s.searchItems("%").map((i) => i.id)).toEqual([2]);
    expect(s.searchItems("2").map((i) => i.id)).toEqual([2]);
    s.putSpells([{ id: 7, name: "x", rank: null }]);
    expect(s.spell(7)).toEqual({ id: 7, name: "x", rank: null });
    s.replaceThirdParty("src", "questie", "A/char/", [{ source: "src", addon: "questie", key: "A/char/K", capturedAt: 5, data: { a: 1 } }]);
    s.replaceThirdParty("src", "questie", "A/char/", [{ source: "src", addon: "questie", key: "A/char/L", capturedAt: 6, data: { b: 1 } }]);
    expect(s.thirdParty("questie", "A/char/K")).toBeNull();
    expect(s.thirdParty("questie", "A/char/L")!.data).toEqual({ b: 1 });
    expect(s.thirdPartyList()).toEqual([{ source: "src", addon: "questie", key: "A/char/L", capturedAt: 6 }]);
    s.putCursor({ source: "src", file: "f", offset: 9, anchor: new Uint8Array([1, 2]), session: "abc" });
    expect(s.getCursor("src", "f")).toMatchObject({ offset: 9, session: "abc" });
    expect([...s.getCursor("src", "f")!.anchor!]).toEqual([1, 2]);
  });
});
