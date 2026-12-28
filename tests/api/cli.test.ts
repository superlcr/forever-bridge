// CLI smoke tests: spawn `bun src/cli.ts` with a temp config over a fake WoW tree.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "../../src/cli/args.ts";
import { displayWidth } from "../../src/cli/format.ts";
import { installSteps, targetFromUname } from "../../src/cli/remote.ts";
import { defaultSourceConfig } from "../../src/config.ts";
import { makeFakeWow, type FakeWow } from "../helpers/fake-wow.ts";

const CLI = join(import.meta.dir, "..", "..", "src", "cli.ts");
const NO_PROCESS = ["__fb_test_no_such_process__"];
let wow: FakeWow;
let dir: string;
let configPath: string;

beforeAll(() => {
  wow = makeFakeWow({ withThirdParty: true });
  mkdirSync(join(wow.root, "_forever_", "Interface", "AddOns", "ForeverBridge"), { recursive: true });
  writeFileSync(join(wow.root, "_forever_", "Interface", "AddOns", "ForeverBridge", "ForeverBridge.toc"), "## Interface: 16001\n");
  dir = mkdtempSync(join(tmpdir(), "fb-cli-"));
  configPath = join(dir, "config.json");
  writeFileSync(configPath, JSON.stringify({
    sources: [{ id: "pc", kind: "local", wowRoot: wow.root, processNames: NO_PROCESS },
      { id: "gamepc", kind: "ssh", host: "gamepc", remoteBinary: "C:/Users/me/AppData/Local/ForeverBridge/fb.exe", wowRoot: "D:/Games/World of Warcraft" }],
    http: { host: "127.0.0.1", port: 0 },
  }));
});
afterAll(() => {
  rmSync(wow.root, { recursive: true, force: true });
  rmSync(dir, { recursive: true, force: true });
});

async function fb(args: string[], opts: { stdin?: string; config?: string } = {}) {
  const p = Bun.spawn([process.execPath, CLI, "--config", opts.config ?? configPath, ...args], {
    stdin: opts.stdin === undefined ? "ignore" : new Blob([opts.stdin]), stdout: "pipe", stderr: "pipe",
    env: { ...process.env, FB_CONFIG: "" },
  });
  const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { stdout, stderr, code };
}

/** Use a config with only the local source for commands that sync (the ssh source is unreachable). */
function localConfig(): string {
  const path = join(dir, "local.json");
  if (!existsSync(path)) writeFileSync(path, JSON.stringify({ sources: [{ id: "pc", kind: "local", wowRoot: wow.root, processNames: NO_PROCESS }], dataDir: join(dir, "data-local") }));
  return path;
}

describe("cli", () => {
  test("--version, help, unknown command", async () => {
    expect((await fb(["--version"])).stdout.trim()).toBe("fb 0.1.0");
    expect((await fb(["--help"])).stdout).toContain("fb get");
    const bad = await fb(["frobnicate"]);
    expect(bad.code).toBe(2);
    expect(bad.stderr).toContain("frobnicate");
  });
  test("list", async () => {
    const r = await fb(["list", "inventory"]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("inventory.search");
    expect(r.stdout).not.toContain("quests.log");
    const j = JSON.parse((await fb(["list", "--json"])).stdout);
    expect(j.length).toBeGreaterThan(60);
  });
  test("sync then get (human and --json)", async () => {
    const cfg = localConfig();
    const s = await fb(["sync", "--force", "--json"], { config: cfg });
    expect(s.code).toBe(0);
    expect(JSON.parse(s.stdout).data.reports[0].skipped).toBeNull();
    const human = await fb(["get", "character.profile"], { config: cfg });
    expect(human.code).toBe(0);
    expect(human.stdout).toContain("Testchar");
    expect(human.stdout).toMatch(/\d+g \d+s \d+c/);
    const j = await fb(["get", "inventory.all", "--json", "limit=1"], { config: cfg });
    const env = JSON.parse(j.stdout);
    expect(env).toMatchObject({ ok: true, capability: "inventory.all", page: { limit: 1 } });
    const err = await fb(["get", "inventory.all", "limit=zero"], { config: cfg });
    expect(err.code).toBe(2);
    expect(err.stdout).toContain("bad_params");
    const st = await fb(["status"], { config: cfg });
    expect(st.stdout).toContain("pc");
  }, 30000);
  test("doctor reports addon, saves and an unreachable ssh source", async () => {
    const r = await fb(["doctor"]);
    expect(r.stdout).toContain("✓ ForeverBridge 插件已安装");
    expect(r.stdout).toContain("找到 ForeverBridge 存档");
    expect(r.stdout).toMatch(/✗ 数据源 gamepc/);
    expect(r.code).toBe(1);
  }, 60000);
  test("config init writes a starter config and refuses to overwrite", async () => {
    const path = join(dir, "new", "config.json");
    const r = await fb(["config", "init", "--wow-root", wow.root], { config: path });
    expect(r.code).toBe(0);
    const written = JSON.parse(readFileSync(path, "utf8"));
    expect(written.sources[0]).toMatchObject({ id: "local", kind: "local", wowRoot: wow.root, capture: "offline" });
    expect(written.http).toEqual({ host: "127.0.0.1", port: 47321, token: null });
    expect((await fb(["config", "init"], { config: path })).code).toBe(1);
    expect((await fb(["config", "init", "--force"], { config: path })).code).toBe(0);
  });
  test("remote install --dry-run prints powershell steps", async () => {
    const r = await fb(["remote", "install", "gamepc", "--dry-run", "--dist", join(dir, "dist")]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("New-Item -ItemType Directory -Force -Path 'C:/Users/me/AppData/Local/ForeverBridge'");
    expect(r.stdout).toContain("fb-windows-x64.exe");
    expect(r.stdout).toContain("--version");
    expect((await fb(["remote", "install", "pc", "--dry-run"])).code).toBe(2);
  });
  test("source rpc answers hello over stdin", async () => {
    const r = await fb(["source", "rpc", "--root", wow.root], { stdin: '{"id":1,"op":"hello","args":{}}\n' });
    const res = JSON.parse(r.stdout.trim().split("\n")[0]!);
    expect(res).toMatchObject({ id: 1, ok: true });
    expect(res.result.flavors).toContain("_forever_");
  });
  test("mcp stdio session", async () => {
    const cfg = localConfig();
    const lines = [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "0" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "fb_system", arguments: { view: "characters" } } },
      { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "fb_character", arguments: { view: "profile" } } },
    ].map((m) => JSON.stringify(m)).join("\n") + "\n";
    const r = await fb(["mcp"], { stdin: lines, config: cfg });
    expect(r.code).toBe(0);
    const msgs = r.stdout.trim().split("\n").map((l) => JSON.parse(l));
    expect(msgs.map((m) => m.id).sort()).toEqual([1, 2, 3, 4]);
    const byId = (id: number) => msgs.find((m) => m.id === id);
    expect(byId(1).result.serverInfo.name).toBe("forever-bridge");
    expect(byId(2).result.tools).toHaveLength(12);
    expect(byId(3).result.structuredContent.data[0].name).toBe("Testchar");
    expect(byId(4).result.isError).toBe(false);
    expect(r.stderr).toContain("fb mcp");
  }, 30000);
  test("serve answers /v1 then stops on SIGTERM", async () => {
    const p = Bun.spawn([process.execPath, CLI, "--config", localConfig(), "serve", "--port", "0"], { stdout: "pipe", stderr: "pipe" });
    const reader = p.stderr.getReader();
    let err = "";
    while (!/http:\/\/[^\s（]+/.test(err)) { const { value, done } = await reader.read(); if (done) break; err += new TextDecoder().decode(value); }
    const url = /http:\/\/[^\s（]+/.exec(err)![0];
    const body = await (await fetch(`${url}/v1/system.characters`)).json() as any;
    expect(body.ok).toBe(true);
    p.kill("SIGTERM");
    expect(await p.exited).toBe(0);
  }, 30000);
});

describe("cli helpers", () => {
  test("parseArgs", () => {
    expect(parseArgs(["get", "inventory.all", "--char", "莱恩", "limit=5", "--json", "--x=1"])).toEqual({
      positionals: ["get", "inventory.all"], flags: { char: "莱恩", json: true, x: "1" }, params: { limit: "5" },
    });
  });
  test("display width counts CJK as two", () => {
    expect(displayWidth("ab亚麻")).toBe(6);
  });
  test("remote target detection and posix steps", () => {
    expect(targetFromUname("Darwin arm64")).toBe("darwin-arm64");
    expect(targetFromUname("Linux x86_64")).toBe("linux-x64");
    expect(targetFromUname("FreeBSD amd64")).toBeNull();
    const cfg = defaultSourceConfig({ id: "box", kind: "ssh", host: "box", remoteBinary: "/opt/fb/fb", wowRoot: "/games/wow", sshArgs: ["-p", "2222"] });
    const steps = installSteps(cfg, "/dist/fb-linux-x64");
    expect(steps.map((s) => s.argv[0])).toEqual(["ssh", "scp", "ssh", "ssh"]);
    expect(steps[0]!.argv.at(-1)).toBe("mkdir -p '/opt/fb'");
    expect(steps[1]!.argv).toContain("-P");
    expect(steps[1]!.argv.at(-1)).toBe("box:/opt/fb/fb");
  });
});
