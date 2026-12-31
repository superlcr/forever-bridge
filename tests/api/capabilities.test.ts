import { describe, expect, test } from "bun:test";
import { defaultRegistry } from "../../src/capabilities/index.ts";
import { runCapability } from "../../src/capabilities/registry.ts";
import type { Envelope, ErrorEnvelope } from "../../src/core/types.ts";
import { FakeBridge, testConfig } from "./fake.ts";
import { DESIGN_CAPABILITIES } from "./design.ts";
import { ALT, buildFixture, MAIN, NOW, T0 } from "./fixtures.ts";


const registry = defaultRegistry();
function setup() {
  const bridge = new FakeBridge(testConfig(), buildFixture());
  const run = (name: string, params: Record<string, unknown> = {}) => runCapability({ bridge, registry }, name, params, { now: NOW });
  const ok = async <T = any>(name: string, params: Record<string, unknown> = {}) => {
    const env = await run(name, params);
    if (!env.ok) throw new Error(`${name}: ${JSON.stringify(env.error)}`);
    return env as Envelope<T>;
  };
  return { bridge, run, ok };
}

/** Minimal params so every capability can be called. */
const SAMPLE_PARAMS: Record<string, Record<string, unknown>> = {
  "inventory.search": { q: "亚麻布" }, "professions.reagents": { recipe: "亚麻布卷" }, "items.info": { ids: [2589] },
  "items.search": { q: "布" }, "spells.info": { ids: [589] }, "raw.snapshot": { kind: "player" }, "raw.versions": { kind: "bags" },
};

describe("registry", () => {
  test("contains exactly the design 6.2 capabilities", () => {
    expect(registry.list().map((c) => c.name).sort()).toEqual([...DESIGN_CAPABILITIES].sort());
  });
  test("every capability has bilingual title/description and valid params", () => {
    for (const c of registry.list()) {
      for (const t of [c.title, c.description]) { expect(t.zh.length).toBeGreaterThan(1); expect(t.en.length).toBeGreaterThan(1); }
      const specs = registry.paramsOf(c);
      expect(specs.char).toBeDefined();
      for (const [k, s] of Object.entries(specs)) {
        expect(["string", "integer", "number", "boolean", "array"]).toContain(s.type);
        expect(s.description.length, `${c.name}.${k}`).toBeGreaterThan(3);
      }
      for (const r of c.required ?? []) expect(specs[r], `${c.name} required ${r}`).toBeDefined();
      if (c.paged) { expect(specs.limit?.maximum).toBe(1000); expect(specs.limit?.default).toBe(100); }
    }
  });
});

describe("every capability against the fake store", () => {
  for (const name of DESIGN_CAPABILITIES) {
    test(name, async () => {
      const { run } = setup();
      const env = await run(name, SAMPLE_PARAMS[name] ?? {});
      expect(env.ok, JSON.stringify((env as ErrorEnvelope).error)).toBe(true);
      const e = env as Envelope;
      expect(e.capability).toBe(name);
      expect(["live", "saved", "stale", "missing"]).toContain(e.freshness);
      expect(e.game.capture).toBe("offline");
      expect(Array.isArray(e.unknown)).toBe(true);
      if (e.asOf !== null) expect(e.asOf).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
    });
  }
});

describe("runner", () => {
  test("calls ensureFresh except for sync/catalog", async () => {
    const { bridge, ok } = setup();
    await ok("character.profile");
    expect(bridge.ensureFreshCalls).toBe(1);
    await ok("system.capabilities");
    expect(bridge.ensureFreshCalls).toBe(1);
  });
  test("errors", async () => {
    const { run } = setup();
    expect(await run("nope.nope")).toMatchObject({ ok: false, error: { code: "unknown_capability" } });
    expect(await run("character.profile", { char: "路人甲" })).toMatchObject({ ok: false, error: { code: "no_character" } });
    expect(await run("character.profile", { bogus: 1 })).toMatchObject({ ok: false, error: { code: "bad_params" } });
    expect(await run("inventory.all", { limit: 5000 })).toMatchObject({ ok: false, error: { code: "bad_params" } });
    expect(await run("inventory.search", {})).toMatchObject({ ok: false, error: { code: "bad_params" } });
    expect(await run("raw.snapshot", { kind: "nothing" })).toMatchObject({ ok: false, error: { code: "no_data" } });
    expect(await run("character.profile", { source: "other" })).toMatchObject({ ok: false, error: { code: "bad_params" } });
  });
  test("string coercion for CLI/query input", async () => {
    const { bridge } = setup();
    const env = await runCapability({ bridge, registry }, "economy.prices", { ids: "2996,2589", limit: "1" }, { now: NOW, coerce: true });
    expect(env.ok).toBe(true);
    expect((env as Envelope).page).toMatchObject({ limit: 1, next: 1 });
  });
  test("no characters at all", async () => {
    const data = buildFixture();
    data.characters = [];
    const bridge = new FakeBridge(testConfig(), data);
    const env = await runCapability({ bridge, registry }, "character.profile", {}, { now: NOW });
    expect(env).toMatchObject({ ok: false, error: { code: "no_character" } });
  });
  test("ensureFresh failure becomes an unknown note", async () => {
    const { bridge, ok } = setup();
    bridge.ensureFresh = async () => { throw new Error("ssh down"); };
    const env = await ok("character.profile");
    expect(env.unknown.some((u) => u.field === "sync" && u.why.includes("ssh down"))).toBe(true);
  });
});

describe("character + system", () => {
  test("profile resolves latest character and formats money", async () => {
    const { ok } = setup();
    const env = await ok("character.profile");
    expect(env.character).toEqual({ key: MAIN, name: "莱恩", realm: "无限" });
    expect(env.data.money).toEqual({ copper: 211000, gold: "21g 10s 0c" });
    expect(env.freshness).toBe("saved");
    expect(env.ageSeconds).toBe(3600);
    expect(env.data.xpPercent).toBe(5);
  });
  test("char selector by name and Name-Realm", async () => {
    const { ok } = setup();
    expect((await ok("character.profile", { char: "小号" })).character?.key).toBe(ALT);
    expect((await ok("character.profile", { char: "小号-无限" })).character?.key).toBe(ALT);
    expect((await ok("character.profile", { char: ALT })).freshness).toBe("stale");
  });
  test("live aura snapshot is live", async () => {
    const { ok } = setup();
    expect((await ok("character.auras")).freshness).toBe("live");
  });
  test("missing snapshot gives freshness missing with a Chinese reason", async () => {
    const { ok } = setup();
    const env = await ok("character.pet");
    expect(env.freshness).toBe("missing");
    expect(env.data).toBeNull();
    expect(env.unknown[0]!.why).toContain("宠物");
  });
  test("achievements id check and reputation standing text", async () => {
    const { ok } = setup();
    expect((await ok("character.achievements", { id: 6 })).data.has).toBe(true);
    expect((await ok("character.achievements", { id: 7 })).data.has).toBe(false);
    const rep = await ok("character.reputation", { name: "暴风" });
    expect(rep.data.factions).toHaveLength(1);
    expect(rep.data.factions[0].standingText).toBe("尊敬");
  });
  test("system.sync maps all-skipped game_running to an error", async () => {
    const { bridge, run } = setup();
    bridge.syncResult = [{ source: "pc", startedAt: NOW, finishedAt: NOW, skipped: "game_running", filesRead: [], snapshots: 0, events: 0, characters: 0, thirdParty: 0, warnings: [] }];
    expect(await run("system.sync", { force: true })).toMatchObject({ ok: false, error: { code: "game_running" } });
    expect(bridge.syncCalls[0]).toEqual({ source: undefined, force: true });
  });
  test("freshness lists kinds and streams", async () => {
    const { ok } = setup();
    const env = await ok("system.freshness");
    expect(env.data.snapshots.find((s: any) => s.kind === "bank").freshness).toBe("stale");
    expect(env.data.streams.find((s: any) => s.stream === "money").count).toBe(8);
    expect(env.data.snapshots.some((s: any) => s.kind === "__errors")).toBe(false);
    expect(env.data.collectorErrors.map((e: any) => [e.kind, e.combat])).toEqual([["auras", true], ["stats", false]]);
  });
});

describe("inventory", () => {
  test("all merges containers with locations", async () => {
    const { ok } = setup();
    const env = await ok("inventory.all");
    const linen = env.data.items.find((i: any) => i.id === 2589);
    expect(linen.total).toBe(10 + 6 + 4 + 99);
    expect(linen.byContainer).toEqual({ bags: 10, bank: 6, mail: 4, guildbank: 99 });
    expect(linen.name).toBe("亚麻布");
    expect(env.data.items.find((i: any) => i.id === 99999).name).toBe("未知宝箱");
    expect(env.page).toMatchObject({ offset: 0, limit: 100, total: env.data.distinctItems });
  });
  test("all=true counts every character and the shared guild bank once (newest)", async () => {
    const { ok } = setup();
    const env = await ok("inventory.all", { all: true });
    const linen = env.data.items.find((i: any) => i.id === 2589);
    // main: bags 10 + bank 6 + mail 4; alt: bags 5 + newer guild bank 20 (main guild bank 99 dropped)
    expect(linen.total).toBe(45);
    expect(linen.locations.some((l: any) => l.char === "小号" && l.container === "guildbank")).toBe(true);
  });
  test("search by name across characters and by id", async () => {
    const { ok } = setup();
    const env = await ok("inventory.search", { q: "亚麻布" });
    const ids = env.data.items.map((i: any) => i.id).sort();
    expect(ids).toEqual([2589]);
    expect(env.data.totalCount).toBe(45);
    const byId = await ok("inventory.search", { q: "6948" });
    expect(byId.data.items[0].locations).toEqual([{ char: "莱恩", container: "bags", where: 0, count: 1 }]);
  });
  test("wealth sums carried and mail money", async () => {
    const { ok } = setup();
    const env = await ok("inventory.wealth");
    expect(env.data.carried.copper).toBe(216000);
    expect(env.data.inMail.copper).toBe(5000);
    expect(env.data.total.gold).toBe("22g 10s 0c");
  });
  test("equipment durability and slot names", async () => {
    const { ok } = setup();
    const env = await ok("inventory.equipment");
    expect(env.data.lowestDurabilityPercent).toBe(50);
    expect(env.data.slots[0].slotName).toBe("头部");
    expect(env.data.repairCost.gold).toBe("12s 34c");
  });
  test("bank is old and stale", async () => {
    const { ok } = setup();
    expect((await ok("inventory.bank")).freshness).toBe("stale");
  });
});

describe("quests, professions", () => {
  test("completed has() includes turn-ins after the snapshot", async () => {
    const { ok } = setup();
    expect((await ok("quests.completed", { id: 176 })).data.has).toBe(true);
    expect((await ok("quests.completed", { id: 999 })).data.has).toBe(true);
    expect((await ok("quests.completed", { id: 5 })).data.has).toBe(false);
    expect((await ok("quests.completed")).data.ids).toEqual([1, 2, 176, 999]);
  });
  test("quest log groups and ready filter", async () => {
    const { ok } = setup();
    const env = await ok("quests.log", { ready: true });
    expect(env.data.quests.map((q: any) => q.id)).toEqual([125]);
    expect(env.data.quests[0].zone).toBe("赤脊山");
  });
  test("reagents vs owned", async () => {
    const { ok } = setup();
    const env = await ok("professions.reagents", { recipe: "亚麻布卷", count: 100 });
    expect(env.data.reagents[0]).toMatchObject({ id: 2589, perCraft: 2, need: 200, have: 119, missing: 81 });
    expect(env.data.craftableNow).toBe(59);
    const byId = await ok("professions.reagents", { recipe: "2963", all: true });
    expect(byId.data.reagents[0].haveAllChars).toBe(45);
  });
  test("list marks professions without captured recipes", async () => {
    const { ok } = setup();
    const env = await ok("professions.list");
    expect(env.data.professions.map((p: any) => [p.name, p.recipesCaptured])).toEqual([["裁缝", true], ["附魔", false], ["烹饪", false]]);
  });
});

describe("instances, activity", () => {
  test("runs pair enter/leave with encounters, loot and money", async () => {
    const { ok } = setup();
    const env = await ok("instances.runs");
    expect(env.data).toHaveLength(1);
    const run = env.data[0];
    expect(run).toMatchObject({ name: "死亡矿井", endedBy: "leave", durationSeconds: 2700, kills: 1, deaths: 1, lootCount: 4 });
    expect(run.money.gained.copper).toBe(3000);
    expect(run.encounters[0].name).toBe("艾尔三世");
  });
  test("lockouts expired flag", async () => {
    const { ok } = setup();
    const env = await ok("instances.lockouts");
    expect(env.data.lockouts.map((l: any) => l.expired)).toEqual([false, true]);
    expect(env.data.lockouts[0].bossesKilled).toBe(1);
  });
  test("session display uses logout location only when no earlier zone exists", async () => {
    const { bridge, ok } = setup();
    const rows = bridge.store.d.events.filter(e => e.stream === "session");
    delete rows[0]!.data.zone;
    delete rows[2]!.data.zone;
    rows[3]!.data.zone = "铁炉堡";
    const { data } = await ok("activity.sessions", { order: "asc" });
    expect(data[0]).toMatchObject({ zone: "暴风城", zoneSource: "logout" });
    expect(data[1].zone).toBe("西部荒野");
  });
  test("sessions derived with reload folded in", async () => {
    const { ok } = setup();
    const env = await ok("activity.sessions", { order: "asc" });
    expect(env.data.map((s: any) => [s.durationSeconds, s.endedBy])).toEqual([[300, "logout"], [7200, "logout"], [env.data[2].durationSeconds, "open"]]);
    expect(env.data[2].reloads).toBe(1);
    expect(env.data[1].xp).toBe(4000);
    for (const s of env.data) expect(typeof s.zone === "string" || s.zone === null).toBe(true);
  });
  test("rates exclude short sessions and mail money", async () => {
    const { ok } = setup();
    const env = await ok("activity.rates");
    expect(env.data.totals.sessions).toBe(3);
    const s1 = env.data.bySession.find((s: any) => s.start === new Date(T0 * 1000).toISOString().replace(".000", ""));
    expect(s1.xpPerHour).toBe(2000);
    expect(s1.incomePerHour.copper).toBe(4500); // 9000 income over 2 h, mail and trade excluded
    expect(s1.netPerHour.copper).toBe(3500); // (9000 - 2000 repair) / 2 h; the +/-50g trade does not move it
    expect(s1.lowConfidence).toBe(false);
    const short = env.data.bySession.find((s: any) => s.seconds === 300);
    expect(short.excludedFromRates).toBe(true);
    expect(env.data.byZone.find((z: any) => z.zone === "赤脊山")).toBeDefined();
    expect(env.data.byLevel.map((l: any) => l.level).sort()).toEqual([41, 42]);
  });
  test("timeline shows the bid amount when item details are unavailable", async () => {
    const { bridge, ok } = setup();
    const row = bridge.store.d.events.find(e => e.stream === "auction")!;
    row.data = { ev: "bid", price: 7870 };
    const env = await ok("activity.timeline", { streams: "auction" });
    expect(env.data[0].summary).toContain("未知物品");
    expect(env.data[0].summary).toContain("78s 70c");
  });
  test("timeline merges streams with filters and summaries", async () => {
    const { ok } = setup();
    const env = await ok("activity.timeline", { streams: "loot,death", order: "asc" });
    expect(env.data.map((r: any) => r.stream)).toEqual(["loot", "loot", "death"]);
    expect(env.data[2].summary).toContain("死亡");
    const zone = await ok("activity.timeline", { zone: "赤脊山" });
    expect(zone.data.every((r: any) => r.zone === "赤脊山")).toBe(true);
    const page = await ok("activity.timeline", { limit: 5, offset: 5 });
    expect(page.page).toMatchObject({ offset: 5, limit: 5, next: 10 });
  });
});

describe("economy, thirdparty, raw", () => {
  test("money totals by context", async () => {
    const { ok } = setup();
    const env = await ok("economy.money");
    expect(env.data.totals.income.copper).toBe(163000);
    expect(env.data.byContext.repair.spent.copper).toBe(-2000);
    expect(env.data.byContext.trade).toMatchObject({ income: { copper: 50000 }, spent: { copper: -50000 }, count: 2 });
  });
  test("prices prefer own faction house and give names", async () => {
    const { ok } = setup();
    const env = await ok("economy.prices", { item: "2589", char: "莱恩" });
    expect(env.data.map((r: any) => [r.house, r.mine, r.min.copper])).toEqual([["faction", true, 50], ["neutral", true, 80], ["faction", false, 10]]);
    expect(env.data[0]).toMatchObject({ id: 2589, name: "亚麻布", ageDays: 1 });
    const ids = await ok("economy.prices", { ids: [2996], history: true });
    expect(ids.data.map((r: any) => r.id)).toEqual([2996]);
    expect(ids.sources[0]!.origin).toBe("thirdparty");
    const grouped = await ok("economy.prices", { ids: [9841] });
    expect(grouped.data[0].itemKey).toBe("gr:9841:11");
    const hist = await ok("economy.prices", { ids: [2589], history: true, char: "莱恩" });
    expect(hist.data[0].history[0].low.copper).toBe(50);
  });
  test("journalator rows for own character only", async () => {
    const { ok } = setup();
    const env = await ok("economy.sales", { kind: "invoices" });
    expect(env.data).toHaveLength(1);
    expect(env.data[0].value.copper).toBe(1200);
    expect((await ok("economy.sales")).data.map((r: any) => r.kind)).toEqual(["Invoices", "Vendoring"]);
    expect((await ok("economy.sales", { char: "小号" })).data).toHaveLength(1);
  });
  test("questie by GUID, instance log window, skillup learned", async () => {
    const { ok } = setup();
    expect((await ok("thirdparty.questie", { id: 176 })).data.has).toBe(true);
    expect((await ok("thirdparty.questie", { char: "小号" })).freshness).toBe("missing");
    const log = await ok("thirdparty.instanceLog", { char: "莱恩" });
    expect(log.data.entries).toHaveLength(1);
    expect(log.data.window).toMatchObject({ limit: 5, minutes: 60, used: 1, remaining: 4 });
    expect((await ok("thirdparty.instanceLog")).data.entries).toHaveLength(2);
    const sk = await ok("thirdparty.skillup", { char: "莱恩" });
    expect(sk.data.map((r: any) => [r.spell, r.name, r.learned, r.learnAt])).toEqual([[2963, "亚麻布卷", true, 1], [2964, null, false, 75]]);
    expect((await ok("thirdparty.skillup", { char: "莱恩", learned: false })).data).toHaveLength(1);
  });
  test("instance log stays readable from rows stored under the pre-rename addon id", async () => {
    const { bridge, ok } = setup();
    const data = (bridge.store as any).d as { thirdParty: { addon: string }[] };
    for (const row of data.thirdParty) if (row.addon === "instancelog") row.addon = "laininstancelog";
    const log = await ok("thirdparty.instanceLog");
    expect(log.data.entries).toHaveLength(2);
  });
  test("raw.versions diff", async () => {
    const { ok } = setup();
    const list = await ok("raw.versions", { kind: "bags" });
    expect(list.data).toHaveLength(2);
    const diff = await ok("raw.versions", { kind: "bags", diff: true });
    const paths = diff.data.changes.map((c: any) => c.path);
    expect(paths).toContain("money");
    expect(paths).toContain("bags[0].items[0].count");
    expect(paths).toContain("bags[1]");
    expect(await setup().run("raw.versions", { kind: "bags", from: 9 })).toMatchObject({ ok: false, error: { code: "bad_params" } });
  });
  test("raw.events paging", async () => {
    const { ok } = setup();
    const env = await ok("raw.events", { stream: "money", limit: 2 });
    expect(env.data).toHaveLength(2);
    expect(env.page).toEqual({ offset: 0, limit: 2, next: 2, total: 8 });
  });
});
