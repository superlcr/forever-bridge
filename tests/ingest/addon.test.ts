import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { BridgeEvent } from "../../src/core/types.ts";
import { ingestAddonDb } from "../../src/ingest/addon.ts";
import { parseSavedVariables } from "../../src/lua/sv-parser.ts";
import { luaToJs } from "../../src/lua/to-js.ts";
import { Store } from "../../src/store/db.ts";
import { FIXTURES } from "../helpers/fake-wow.ts";

function fixtureDb(): unknown {
  const m = parseSavedVariables(new Uint8Array(readFileSync(join(FIXTURES, "ForeverBridge.lua"))), { only: ["ForeverBridgeDB"] });
  return luaToJs(m.get("ForeverBridgeDB")!);
}

describe("ForeverBridgeDB ingest", () => {
  test("characters, snapshots, events, items, spells", () => {
    const store = new Store(":memory:");
    const seen: BridgeEvent[] = [];
    const ctx = { store, source: "local", account: "ACC", origin: "saved" as const, savedAt: 1798300500, realmDirFor: () => "95", emit: (e: BridgeEvent) => seen.push(e) };
    const c = ingestAddonDb(fixtureDb(), ctx);
    expect(c).toMatchObject({ characters: 1, snapshots: 3, events: 4, items: 2, spells: 1, warnings: [] });
    const ch = store.resolveCharacter()!;
    expect(ch).toMatchObject({ key: "Player-6953-0000ABCD", name: "Testchar", realm: "无尽之海", realmDir: "95", account: "ACC", class: "MAGE", className: "法师", level: 60, region: 5, firstSeen: 1798000000, lastSeen: 1798300000 });
    expect(store.snapshot(ch.key, "bags")).toMatchObject({ capturedAt: 1798300000, changedAt: 1798290000, origin: "saved" });
    expect(store.snapshots(ch.key, "prof.").length).toBe(1);
    expect(store.events({ char: ch.key, stream: "money", order: "asc" }).rows.map((e) => e.seq)).toEqual([1, 3]);
    expect(store.item(2589)!.name).toBe("亚麻布");
    expect(seen.filter((e) => e.type === "event").length).toBe(4);
    // Second ingest of the same save: nothing new.
    const again = ingestAddonDb(fixtureDb(), ctx);
    expect(again).toMatchObject({ snapshots: 0, events: 0 });
  });

  test("versions append only when changedAt moves", () => {
    const store = new Store(":memory:");
    const ctx = { store, source: "local", account: "ACC", origin: "saved" as const, savedAt: 1 };
    const db = fixtureDb() as any;
    ingestAddonDb(db, ctx);
    const key = "Player-6953-0000ABCD";
    db.chars[key].snap.bags.t += 100; // re-captured, unchanged
    ingestAddonDb(db, ctx);
    expect(store.versions(key, "bags").length).toBe(1);
    db.chars[key].snap.bags.t += 100;
    db.chars[key].snap.bags.c = db.chars[key].snap.bags.t;
    db.chars[key].snap.bags.d.money = 1;
    ingestAddonDb(db, ctx);
    expect(store.versions(key, "bags").length).toBe(2);
    expect(store.snapshot(key, "bags")!.data).toMatchObject({ money: 1 });
  });

  test("a new install id keeps old events and adds new ones", () => {
    const store = new Store(":memory:");
    const ctx = { store, source: "local", account: "ACC", origin: "saved" as const, savedAt: 1 };
    const db = fixtureDb() as any;
    ingestAddonDb(db, ctx);
    db.install = "ffffffffffff";
    expect(ingestAddonDb(db, ctx).events).toBe(4);
    expect(store.events({ char: "Player-6953-0000ABCD" }).total).toBe(8);
  });

  test("bad input is reported, not thrown", () => {
    const store = new Store(":memory:");
    const ctx = { store, source: "local", account: "ACC", origin: "saved" as const, savedAt: 1 };
    expect(ingestAddonDb("nope", ctx).warnings.length).toBe(1);
    const r = ingestAddonDb({ schema: 2, chars: { "not-a-guid": {} } }, ctx);
    expect(r.warnings.join(" ")).toContain("schema 2");
    expect(r.characters).toBe(0);
  });
});
