// Addon 1.0.0 wrote items bought from a merchant (and taken from a letter) as via=pushed; economy.loot relabels them.
import { expect, test } from "bun:test";
import { defaultRegistry } from "../../src/capabilities/index.ts";
import { runCapability } from "../../src/capabilities/registry.ts";
import type { EventRow } from "../../src/core/types.ts";
import { FakeBridge, testConfig } from "./fake.ts";
import { buildFixture, MAIN, NOW } from "./fixtures.ts";

test("pushed items next to vendor or mail money are purchases or mail; others stay pushed", async () => {
  const data = buildFixture();
  const t = NOW - 600;
  const ev = (seq: number, stream: string, dt: number, d: Record<string, unknown>): EventRow =>
    ({ char: MAIN, stream, install: "v100v100v100", seq, t: t + dt, origin: "live", data: d });
  data.events.push(
    ev(9001, "money", 0, { delta: -900, total: 1, ctx: "vendor" }),
    ev(9002, "loot", 1, { id: 17031, count: 1, via: "pushed" }),
    ev(9003, "money", 100, { delta: 500, total: 2, ctx: "mail" }),
    ev(9004, "loot", 101, { id: 2840, count: 20, via: "pushed" }),
    ev(9005, "loot", 300, { id: 4306, count: 1, via: "pushed" }),
  );
  const bridge = new FakeBridge(testConfig(), data);
  const env: any = await runCapability({ bridge, registry: defaultRegistry() }, "economy.loot", { since: new Date((t - 10) * 1000).toISOString(), limit: 50 }, { now: NOW });
  if (!env.ok) throw new Error(JSON.stringify(env.error));
  const via = Object.fromEntries(env.data.map((r: any) => [r.id, r.via]));
  expect(via[17031]).toBe("vendor");
  expect(via[2840]).toBe("mail");
  expect(via[4306]).toBe("pushed");
});
