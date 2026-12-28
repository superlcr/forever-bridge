// End-to-end: fake wowRoot -> local / ssh source -> bridge.sync -> store.
import { afterEach, describe, expect, test } from "bun:test";
import { appendFileSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { defaultConfig, defaultSourceConfig } from "../../src/config.ts";
import { createBridge, type BridgeImpl } from "../../src/core/bridge.ts";
import type { BridgeEvent, Config, Source, SourceConfig } from "../../src/core/types.ts";
import { LocalSource } from "../../src/source/local.ts";
import { SshSource } from "../../src/source/ssh.ts";
import { makeFakeWow } from "../helpers/fake-wow.ts";

const GUID = "Player-6953-0000ABCD";
const FAKE_SSH = join(import.meta.dir, "..", "helpers", "fake-ssh.ts");
const bridges: BridgeImpl[] = [];
afterEach(async () => { await Promise.all(bridges.splice(0).map((b) => b.close())); });

/** Local source whose process list is controlled by the test, plus a log of every file operation. */
class ProbeSource implements Source {
  readonly kind = "local" as const;
  readonly id: string;
  readonly ops: string[] = [];
  running = false;
  private readonly inner: LocalSource;
  constructor(cfg: SourceConfig) {
    this.id = cfg.id;
    this.inner = new LocalSource(cfg, async () => (this.running ? ["Wow.exe"] : ["explorer.exe"]));
  }
  hello() { return this.inner.hello(); }
  gameRunning() { return this.inner.gameRunning(); }
  list(rel: string) { this.ops.push(`list ${rel}`); return this.inner.list(rel); }
  stat(rel: string) { this.ops.push(`stat ${rel}`); return this.inner.stat(rel); }
  read(rel: string, o?: number, l?: number) { this.ops.push(`read ${rel}`); return this.inner.read(rel, o, l); }
  close() { return this.inner.close(); }
}

function setup(cfgExtra: Partial<SourceConfig> = {}, wowOpts = { withThirdParty: true, withLog: true }, liveSvCheckMs = 0) {
  const wow = makeFakeWow(wowOpts);
  const src = defaultSourceConfig({ id: "local", kind: "local", wowRoot: wow.root, ...cfgExtra });
  const config: Config = { ...defaultConfig(join(wow.root, "cfg.json")), sources: [src] };
  let probe: ProbeSource | null = null;
  const bridge = createBridge(config, { dbPath: ":memory:", sourceFactory: (c) => (probe = new ProbeSource(c)), livePollMs: 20, liveSvCheckMs, liveGameCheckSeconds: 0 });
  bridges.push(bridge);
  return { wow, bridge, probe: probe! as ProbeSource };
}

describe("bridge with a local source", () => {
  test("offline sync reads saves and third-party files into the store", async () => {
    const { bridge, wow } = setup();
    const [r] = await bridge.sync();
    expect(r).toMatchObject({ source: "local", skipped: null, characters: 1, snapshots: 3, events: 4, thirdParty: 2, warnings: [] });
    expect(r!.filesRead.sort()).toEqual([
      `_forever_/WTF/Account/${wow.account}/SavedVariables/ForeverBridge.lua`,
      `_forever_/WTF/Account/${wow.account}/SavedVariables/LainInstanceLog.lua`,
      `_forever_/WTF/Account/${wow.account}/SavedVariables/Questie.lua`,
    ]);
    const s = bridge.store;
    expect(s.resolveCharacter("testchar")).toMatchObject({ key: GUID, account: wow.account, realmDir: "95", source: "local" });
    expect(s.snapshot(GUID, "player")!.data).toMatchObject({ money: 1234567 });
    expect(s.events({ char: GUID }).total).toBe(4);
    expect(s.thirdParty("questie", `${wow.account}/char/${GUID}`)!.data).toMatchObject({ completed: [33, 176] });
    // The fixture uses the pre-rename file name, which is stored under its own key.
  expect(s.thirdParty("instancelog-legacy", `${wow.account}/db-legacy`)).not.toBeNull();
    expect(s.sourceStates()[0]).toMatchObject({ id: "local", game: { running: false }, lastSyncResult: { characters: 1 } });
  });

  test("unchanged files are not re-read; changed ones are", async () => {
    const { bridge, wow, probe } = setup();
    await bridge.sync();
    probe.ops.length = 0;
    const [r2] = await bridge.sync();
    expect(r2!.skipped).toBe("unchanged");
    expect(probe.ops.filter((o) => o.startsWith("read"))).toEqual([]);
    appendFileSync(wow.sv("Questie.lua"), String.fromCharCode(10));
    utimesSync(wow.sv("Questie.lua"), new Date(), new Date(Date.now() + 5000));
    const [r3] = await bridge.sync();
    expect(r3!.filesRead).toEqual([`_forever_/WTF/Account/${wow.account}/SavedVariables/Questie.lua`]);
  });

  test("offline rule: a running client means no file is touched", async () => {
    const { bridge, probe } = setup();
    probe.running = true;
    const [r] = await bridge.sync();
    expect(r!.skipped).toBe("game_running");
    expect(probe.ops).toEqual([]);
    expect(bridge.store.characters()).toEqual([]);
    expect((await bridge.gameRunning())[0]).toMatchObject({ running: true, names: ["Wow.exe"] });
    // force does not override the offline rule
    expect((await bridge.sync({ force: true }))[0]!.skipped).toBe("game_running");
    expect(probe.ops).toEqual([]);
  });

  test("process check failure counts as running", async () => {
    const { bridge, probe } = setup();
    (probe as any).inner = new LocalSource({ id: "local", wowRoot: "/", processNames: ["Wow.exe"] }, async () => { throw new Error("boom"); });
    const [r] = await bridge.sync();
    expect(r!.skipped).toBe("game_running");
    expect(r!.warnings.join(" ")).toContain("boom");
  });

  test("ensureFresh only syncs when stale; subscribe gets events", async () => {
    const { bridge } = setup();
    const seen: BridgeEvent[] = [];
    const off = bridge.subscribe((e) => seen.push(e));
    await bridge.ensureFresh(30);
    expect(seen.some((e) => e.type === "sync")).toBe(true);
    expect(seen.filter((e) => e.type === "event").length).toBe(4);
    const n = seen.length;
    await bridge.ensureFresh(30);
    expect(seen.length).toBe(n);
    off();
  });

  test("live capture tails General.log while the game runs", async () => {
    const { bridge, probe } = setup({ capture: "live" });
    probe.running = true;
    const seen: BridgeEvent[] = [];
    bridge.subscribe((e) => seen.push(e));
    await bridge.start();
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline && !bridge.store.snapshot(GUID, "bags")) await Bun.sleep(20);
    const [ls] = bridge.liveStatus(); // the runner is dropped on stop
    await bridge.stop();
    // Live record (newer) wins over the saved player snapshot; saves are read too while live.
    expect(bridge.store.snapshot(GUID, "player")).toMatchObject({ origin: "live", capturedAt: 1798310005 });
    expect(bridge.store.snapshot(GUID, "bags")).toMatchObject({ origin: "saved" });
    expect(bridge.store.events({ char: GUID }).total).toBe(5);
    expect(seen.some((e) => e.type === "event" && e.origin === "live")).toBe(true);
    expect(ls).toMatchObject({ source: "local", droppedParts: 0, lastError: null });
    expect(ls!.records).toBeGreaterThan(0);
    expect(ls!.lines).toBeGreaterThanOrEqual(ls!.records);
  });

  test("live loop keeps the game status current and gives live-only characters their folder", async () => {
    // No ForeverBridge save exists, so the character can only come from the live log.
    const { bridge, probe } = setup({ capture: "live" }, { withAddon: false, withThirdParty: false, withLog: true } as any, 3_600_000);
    probe.running = false;
    const seen: BridgeEvent[] = [];
    bridge.subscribe((e) => seen.push(e));
    await bridge.start();
    let deadline = Date.now() + 5000;
    while (Date.now() < deadline && !bridge.store.characterByKey(GUID)) await Bun.sleep(20);
    probe.running = true;
    deadline = Date.now() + 5000;
    while (Date.now() < deadline && !seen.some((e) => e.type === "game" && e.running)) await Bun.sleep(20);
    await bridge.stop();
    expect(seen.some((e) => e.type === "game" && e.running === true)).toBe(true);
    expect(bridge.store.sourceStates()[0]).toMatchObject({ game: { running: true } });
    expect(bridge.store.characterByKey(GUID)).toMatchObject({ realmDir: "95" });
  });

  test("offlineWatch loop does nothing while the game runs", async () => {
    const { bridge, probe } = setup({ offlineWatch: true });
    probe.running = true;
    await bridge.start();
    await Bun.sleep(50);
    await bridge.stop();
    expect(probe.ops).toEqual([]);
  });
});

describe("bridge with an ssh source (fake ssh)", () => {
  test("sync over the rpc protocol", async () => {
    const wow = makeFakeWow({ withThirdParty: true, withLog: false });
    const src = defaultSourceConfig({ id: "pc", kind: "ssh", host: "gamepc", remoteBinary: "/opt/fb", remoteShell: "posix", wowRoot: wow.root, processNames: ["NoSuchGame.exe"] });
    const config: Config = { ...defaultConfig(join(wow.root, "cfg.json")), sources: [src] };
    const bridge = createBridge(config, { dbPath: ":memory:", sourceFactory: (c) => new SshSource(c, { sshCommand: [process.execPath, FAKE_SSH] }) });
    bridges.push(bridge);
    const [r] = await bridge.sync();
    expect(r).toMatchObject({ source: "pc", skipped: null, characters: 1, events: 4, thirdParty: 2 });
    expect(bridge.store.sourceStates()[0]!.hello).toMatchObject({ flavors: ["_forever_"] });
    expect(bridge.store.resolveCharacter()!.key).toBe(GUID);
  }, 30_000);

  test("unreachable host is reported, not thrown", async () => {
    const wow = makeFakeWow();
    const src = defaultSourceConfig({ id: "pc", kind: "ssh", host: "gamepc", remoteBinary: "/opt/fb", remoteShell: "posix", wowRoot: wow.root });
    const config: Config = { ...defaultConfig(join(wow.root, "cfg.json")), sources: [src] };
    const bridge = createBridge(config, { dbPath: ":memory:", sourceFactory: (c) => new SshSource(c, { sshCommand: [process.execPath, FAKE_SSH], env: { FAKE_SSH_MODE: "fail" } }) });
    bridges.push(bridge);
    const [r] = await bridge.sync();
    expect(r!.skipped).toBe("source_unavailable");
    expect(bridge.store.sourceStates()[0]!.error).toContain("Connection refused");
  });
});
