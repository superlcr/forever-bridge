// Runs the data layer against the fixtures produced by the addon harness (fb-addon), when present.
import { describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { defaultConfig, defaultSourceConfig } from "../../src/config.ts";
import { createBridge } from "../../src/core/bridge.ts";
import { LiveProcessor } from "../../src/ingest/live.ts";
import { Store } from "../../src/store/db.ts";
import { makeFakeWow } from "../helpers/fake-wow.ts";

const GEN = join(import.meta.dir, "..", "fixtures", "generated");
const SV = join(GEN, "ForeverBridge.lua");
const LOG = join(GEN, "General.log");

describe.skipIf(!existsSync(SV))("generated addon fixtures", () => {
  test("ForeverBridge.lua ingests without warnings", async () => {
    const wow = makeFakeWow({ withAddon: false });
    copyFileSync(SV, wow.sv("ForeverBridge.lua"));
    const config = { ...defaultConfig(join(wow.root, "cfg.json")), sources: [defaultSourceConfig({ id: "local", kind: "local", wowRoot: wow.root, processNames: ["NoSuchGame.exe"] })] };
    const bridge = createBridge(config, { dbPath: ":memory:" });
    try {
      const [r] = await bridge.sync();
      expect(r!.warnings).toEqual([]);
      expect(r!.characters).toBeGreaterThan(0);
      expect(r!.snapshots).toBeGreaterThan(0);
      const ch = bridge.store.resolveCharacter()!;
      expect(ch.key).toMatch(/^Player-/);
      expect(bridge.store.characters().length).toBeGreaterThanOrEqual(2);
      expect(bridge.store.snapshot(ch.key, "player")).not.toBeNull();
      expect(bridge.store.snapshots(ch.key, "prof.").length).toBeGreaterThan(0);
      // The live log repeats events already in the save: same dedupe key, nothing new.
      const before = bridge.store.events({ char: ch.key }).total;
      if (existsSync(LOG)) {
        const p = new LiveProcessor({ store: bridge.store, source: "local", account: wow.account });
        expect(p.process(readFileSync(LOG, "utf8").split(/\r?\n/))).toBeGreaterThan(0);
        expect(p.warnings).toEqual([]);
        expect(bridge.store.events({ char: ch.key }).total).toBe(before);
      }
    } finally {
      await bridge.close();
    }
  });

  test.skipIf(!existsSync(LOG))("General.log records apply without warnings", () => {
    const store = new Store(":memory:");
    const p = new LiveProcessor({ store, source: "local", account: "ACC" });
    const lines = readFileSync(LOG, "utf8").split(/\r?\n/);
    expect(p.process(lines)).toBeGreaterThan(0);
    expect(p.warnings).toEqual([]);
    expect(p.reassembler.dropped).toBe(0);
    expect(store.characters().length).toBeGreaterThan(0);
  });
});
