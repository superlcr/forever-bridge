// Capabilities on fb-addon's generated SavedVariables (tests/fixtures/generated), ingested by fb-core.
// Skipped until the fixture exists. Checks that every kind the fixture contains is actually surfaced.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultRegistry } from "../../src/capabilities/index.ts";
import { runCapability } from "../../src/capabilities/registry.ts";
import { defaultSourceConfig } from "../../src/config.ts";
import { createBridge, type BridgeImpl } from "../../src/core/bridge.ts";
import type { Envelope } from "../../src/core/types.ts";
import { goldText } from "../../src/capabilities/envelope.ts";
import { DESIGN_CAPABILITIES } from "./design.ts";
import { testConfig } from "./fake.ts";

const FIXTURE = join(import.meta.dir, "..", "fixtures", "generated", "ForeverBridge.lua");
const MAIN = "Player-4701-0A1B2C3D";
/** Capabilities whose data the generated fixture does not contain (no pet for a priest, no third-party saves). */
const EXPECT_MISSING = new Set(["character.pet", "economy.prices", "economy.sales", "thirdparty.questie", "thirdparty.instanceLog", "thirdparty.skillup", "thirdparty.list"]);
const SAMPLE: Record<string, Record<string, unknown>> = {
  "inventory.search": { q: "亚麻布" }, "professions.reagents": { recipe: "亚麻绷带" }, "items.info": { ids: [2589] }, "items.search": { q: "布" },
  "spells.info": { ids: [10894] }, "raw.snapshot": { kind: "player" }, "raw.versions": { kind: "player" },
};

const run = existsSync(FIXTURE) ? describe : describe.skip;
let wowRoot = "";
let dataDir = "";
let bridge: BridgeImpl;
const registry = defaultRegistry();
const call = async <T = any>(name: string, params: Record<string, unknown> = {}) => (await runCapability({ bridge, registry }, name, params)) as Envelope<T>;

run("generated addon fixture", () => {
  beforeAll(async () => {
    wowRoot = mkdtempSync(join(tmpdir(), "fb-gen-wow-"));
    const sv = join(wowRoot, "_forever_", "WTF", "Account", "ACCT", "SavedVariables");
    mkdirSync(sv, { recursive: true });
    cpSync(FIXTURE, join(sv, "ForeverBridge.lua"));
    dataDir = mkdtempSync(join(tmpdir(), "fb-gen-data-"));
    bridge = createBridge(testConfig({ dataDir, sources: [defaultSourceConfig({ id: "pc", kind: "local", wowRoot, processNames: ["__fb_test_no_such_process__"] })] }));
    const [report] = await bridge.sync({ force: true });
    expect(report!.skipped).toBeNull();
  });
  afterAll(async () => {
    await bridge?.close();
    rmSync(wowRoot, { recursive: true, force: true });
    rmSync(dataDir, { recursive: true, force: true });
  });

  for (const name of DESIGN_CAPABILITIES.filter((n) => n !== "system.sync")) {
    test(name, async () => {
      const env = await runCapability({ bridge, registry }, name, SAMPLE[name] ?? {});
      expect(env.ok, JSON.stringify(env)).toBe(true);
      const e = env as Envelope;
      if (EXPECT_MISSING.has(name)) return;
      expect(e.freshness, `${name} unknown=${JSON.stringify(e.unknown)}`).not.toBe("missing");
      expect(e.data).not.toBeNull();
    });
  }

  test("latest character and money", async () => {
    const env = await call("character.profile");
    expect(env.character?.key).toBe(MAIN);
    const raw = bridge.store.snapshot(MAIN, "player")!.data as { money: number };
    expect(env.data.money).toEqual({ copper: raw.money, gold: goldText(raw.money) });
    expect(env.data.money.gold).toMatch(/^\d+g \d+s \d+c$/);
  });
  test("inventory merge and wealth", async () => {
    const all = await call("inventory.all");
    const linen = all.data.items.find((i: any) => i.id === 2589);
    expect(linen.byContainer).toEqual({ bags: 27, guildbank: 20 });
    const w = await call("inventory.wealth");
    expect(w.data.inMail.copper).toBe(1050);
  });
  test("instance run with encounter and death", async () => {
    const runs = await call("instances.runs");
    expect(runs.data[0]).toMatchObject({ name: "死亡矿井", endedBy: "leave", kills: 1, deaths: 1 });
  });
  test("trade money is listed but not counted as earnings", async () => {
    const m = await call("economy.money", { ctx: "trade" });
    expect(m.data.rows.length).toBeGreaterThan(0);
    expect(m.data.rows.every((r: any) => r.ctx === "trade")).toBe(true);
    const rates = await call("activity.rates");
    expect(rates.data.rules.excludedMoneyContexts).toEqual(["mail", "trade"]);
  });
  test("session derived from login, reload and logout", async () => {
    const s = await call("activity.sessions");
    expect(s.data[0]).toMatchObject({ startedBy: "login", endedBy: "logout", reloads: 1, startLevel: 59, endLevel: 60 });
  });
  test("reagents against owned stock", async () => {
    const r = await call("professions.reagents", { recipe: "亚麻绷带", count: 50 });
    expect(r.data.reagents[0]).toMatchObject({ id: 2589, need: 50, have: 47, missing: 3 });
  });
});
