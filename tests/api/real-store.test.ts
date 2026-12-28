// Capabilities against the real store: fb-core ingest of tests/fixtures/core via createBridge on a fake WoW tree.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defaultRegistry } from "../../src/capabilities/index.ts";
import { runCapability } from "../../src/capabilities/registry.ts";
import { defaultSourceConfig } from "../../src/config.ts";
import { createBridge, type BridgeImpl } from "../../src/core/bridge.ts";
import type { Envelope } from "../../src/core/types.ts";
import { makeFakeWow, type FakeWow } from "../helpers/fake-wow.ts";
import { DESIGN_CAPABILITIES } from "./design.ts";
import { testConfig } from "./fake.ts";

export const NO_PROCESS = ["__fb_test_no_such_process__"];

let wow: FakeWow;
let data: string;
let bridge: BridgeImpl;
const registry = defaultRegistry();

beforeAll(async () => {
  wow = makeFakeWow({ withThirdParty: true });
  data = mkdtempSync(join(tmpdir(), "fb-api-data-"));
  const config = testConfig({
    dataDir: data,
    sources: [defaultSourceConfig({ id: "pc", kind: "local", wowRoot: wow.root, processNames: NO_PROCESS })],
  });
  bridge = createBridge(config, { dbPath: join(data, "fb.sqlite") });
  const reports = await bridge.sync({ force: true });
  expect(reports[0]!.skipped).toBeNull();
});

afterAll(async () => {
  await bridge.close();
  rmSync(wow.root, { recursive: true, force: true });
  rmSync(data, { recursive: true, force: true });
});

const SAMPLE: Record<string, Record<string, unknown>> = {
  "inventory.search": { q: "1" }, "professions.reagents": { recipe: "1" }, "items.info": { ids: [1] },
  "items.search": { q: "a" }, "spells.info": { ids: [1] }, "raw.snapshot": { kind: "player" }, "raw.versions": { kind: "player" },
};
/** Data the fixture may legitimately lack; anything else must be ok. */
const MAY_LACK = new Set(["no_data"]);

describe("capabilities on the real store", () => {
  test("a character was ingested", async () => {
    const env = (await runCapability({ bridge, registry }, "system.characters", {})) as Envelope<any[]>;
    expect(env.ok).toBe(true);
    expect(env.data.length).toBeGreaterThan(0);
  });
  for (const name of DESIGN_CAPABILITIES.filter((n) => n !== "system.sync")) {
    test(name, async () => {
      const env = await runCapability({ bridge, registry }, name, SAMPLE[name] ?? {});
      if (!env.ok) expect(MAY_LACK.has(env.error.code), `${name}: ${env.error.code} ${env.error.message}`).toBe(true);
      else expect(env.capability).toBe(name);
    });
  }
  test("profile has money formatted and saved freshness metadata", async () => {
    const env = (await runCapability({ bridge, registry }, "character.profile", {})) as Envelope<any>;
    expect(env.ok).toBe(true);
    expect(env.game.running).toBe(false);
    if (env.data?.money) expect(typeof env.data.money.gold).toBe("string");
  });
});
