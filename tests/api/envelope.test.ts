import { describe, expect, test } from "bun:test";
import { buildEnvelope, capEnvelope, freshnessOf, gameStatus, goldText, iso, jsonBytes, money, paginate } from "../../src/capabilities/envelope.ts";
import { jsonDiff } from "../../src/capabilities/diff.ts";
import { validateParams } from "../../src/capabilities/schema.ts";
import type { SourceState } from "../../src/core/types.ts";

const NOW = 1_800_000_000;
const game = { running: false, checkedAt: null, capture: "offline" as const };

describe("freshness", () => {
  test("rules", () => {
    expect(freshnessOf(NOW - 10, "live", NOW)).toBe("live");
    expect(freshnessOf(NOW - 119, "live", NOW)).toBe("live");
    expect(freshnessOf(NOW - 120, "live", NOW)).toBe("saved");
    expect(freshnessOf(NOW - 10, "saved", NOW)).toBe("saved");
    expect(freshnessOf(NOW - 86401, "live", NOW)).toBe("stale");
    expect(freshnessOf(NOW - 86401, "saved", NOW)).toBe("stale");
    expect(freshnessOf(null, null, NOW)).toBe("missing");
  });
  test("envelope takes the newest non-derived source", () => {
    const env = buildEnvelope({
      capability: "x.y", version: 1, character: null, data: {}, unknown: [], game, now: NOW,
      sources: [{ id: "a", capturedAt: NOW - 500, origin: "saved" }, { id: "b", capturedAt: NOW - 30, origin: "live" }, { id: "d", capturedAt: NOW, origin: "derived" }],
    });
    expect(env).toMatchObject({ ok: true, asOf: iso(NOW - 30), ageSeconds: 30, freshness: "live" });
    expect(env.sources[0]!.capturedAt).toBe(iso(NOW - 500));
    expect("page" in env).toBe(false);
  });
  test("no sources -> missing", () => {
    const env = buildEnvelope({ capability: "x.y", version: 1, character: null, data: null, unknown: [], game, now: NOW, sources: [] });
    expect(env).toMatchObject({ asOf: null, ageSeconds: null, freshness: "missing" });
  });
});

describe("formatting", () => {
  test("gold text and money", () => {
    expect(goldText(123405)).toBe("12g 34s 5c");
    expect(goldText(3405)).toBe("34s 5c");
    expect(goldText(5)).toBe("5c");
    expect(goldText(0)).toBe("0c");
    expect(goldText(-10001)).toBe("-1g 0s 1c");
    expect(money(100)).toEqual({ copper: 100, gold: "1s 0c" });
    expect(money(null)).toBeNull();
  });
  test("iso is UTC without millis", () => {
    expect(iso(0)).toBe("1970-01-01T00:00:00Z");
    expect(iso(null)).toBeNull();
  });
  test("game status aggregates sources", () => {
    const st = (id: string, running: boolean | null, capture: "offline" | "live" = "offline"): SourceState => ({
      id, kind: "local", capture, hello: null, game: running === null ? null : { running, names: [], checkedAt: NOW * 1000 }, lastSyncAt: null, lastSyncResult: null, error: null,
    });
    expect(gameStatus([st("a", false), st("b", true, "live")], null, "offline")).toEqual({ running: true, checkedAt: iso(NOW), capture: "live" });
    expect(gameStatus([st("a", false), st("b", true)], "a", "offline").running).toBe(false);
    expect(gameStatus([st("a", null)], null, "offline").running).toBeNull();
    expect(gameStatus([], null, "live")).toEqual({ running: null, checkedAt: null, capture: "live" });
  });
});

describe("pagination and size cap", () => {
  test("paginate", () => {
    const list = Array.from({ length: 230 }, (_, i) => i);
    expect(paginate(list, 0, 100).page).toEqual({ offset: 0, limit: 100, next: 100, total: 230 });
    expect(paginate(list, 200, 100)).toMatchObject({ items: list.slice(200), page: { next: null } });
  });
  test("cap truncates the main list and adds a notice", () => {
    const big = Array.from({ length: 5000 }, (_, i) => ({ i, pad: "x".repeat(100) }));
    const env = buildEnvelope({ capability: "x.y", version: 1, character: null, data: { items: big, note: "keep" }, unknown: [], game, now: NOW, sources: [], page: { offset: 0, limit: 5000, next: null, total: 5000 } });
    const capped = capEnvelope(env);
    expect(jsonBytes(capped)).toBeLessThanOrEqual(256 * 1024);
    const items = (capped.data as any).items;
    expect(items.length).toBeGreaterThan(1000);
    expect(items.length).toBeLessThan(5000);
    expect((capped.data as any).note).toBe("keep");
    expect(capped.page).toMatchObject({ offset: 0, limit: items.length, next: items.length, total: 5000 });
    expect(capped.unknown.at(-1)!.field).toBe("data.items");
    // headroom: one more item would exceed the cap
    expect(jsonBytes(capEnvelope(env, 1e9))).toBeGreaterThan(256 * 1024);
  });
  test("cap on a top-level array and an unpageable blob", () => {
    const arrEnv = buildEnvelope({ capability: "x", version: 1, character: null, data: Array.from({ length: 4000 }, () => "y".repeat(200)), unknown: [], game, now: NOW, sources: [] });
    const a = capEnvelope(arrEnv);
    expect(Array.isArray(a.data)).toBe(true);
    expect(a.page?.total).toBe(4000);
    const blob = buildEnvelope({ capability: "x", version: 1, character: null, data: { s: "z".repeat(300 * 1024) }, unknown: [], game, now: NOW, sources: [] });
    expect(capEnvelope(blob).data).toBeNull();
  });
});

describe("schema validation", () => {
  const specs = {
    n: { type: "integer" as const, description: "n", minimum: 1, maximum: 10, default: 3 },
    e: { type: "string" as const, description: "e", enum: ["a", "b"] },
    b: { type: "boolean" as const, description: "b" },
    l: { type: "array" as const, description: "l", items: { type: "integer" as const } },
  };
  test("defaults, coercion and bounds", () => {
    expect(validateParams(specs, [], {}, false)).toEqual({ ok: true, value: { n: 3, e: undefined, b: undefined, l: undefined } });
    expect(validateParams(specs, [], { n: "5", b: "yes", l: "1, 2" }, true)).toMatchObject({ ok: true, value: { n: 5, b: true, l: [1, 2] } });
    expect(validateParams(specs, [], { n: "5" }, false).ok).toBe(false);
    expect(validateParams(specs, [], { n: 11 }, false).ok).toBe(false);
    expect(validateParams(specs, [], { n: 1.5 }, false).ok).toBe(false);
    expect(validateParams(specs, [], { e: "c" }, false).ok).toBe(false);
    expect(validateParams(specs, ["e"], {}, false).ok).toBe(false);
    expect(validateParams(specs, [], { zzz: 1 }, false).ok).toBe(false);
  });
});

describe("jsonDiff", () => {
  test("objects and arrays", () => {
    const { changes } = jsonDiff({ a: 1, b: [1, 2], c: { d: 1 } }, { a: 2, b: [1], c: { d: 1, e: 3 } });
    expect(changes).toEqual([
      { path: "a", op: "change", before: 1, after: 2 },
      { path: "b[1]", op: "remove", before: 2 },
      { path: "c.e", op: "add", after: 3 },
    ]);
    expect(jsonDiff(1, "1").changes).toEqual([{ path: "$", op: "change", before: 1, after: "1" }]);
    expect(jsonDiff(Array.from({ length: 10 }, (_, i) => i), [], 3)).toMatchObject({ truncated: true });
  });
});
