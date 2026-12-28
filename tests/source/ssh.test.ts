import { afterEach, describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { SourceConfig } from "../../src/core/types.ts";
import { defaultSourceConfig } from "../../src/config.ts";
import { SourceError } from "../../src/source/errors.ts";
import { readAll } from "../../src/source/read-all.ts";
import { remoteCommand, SshSource, sshArgv } from "../../src/source/ssh.ts";
import { makeFakeWow, writeFile } from "../helpers/fake-wow.ts";

const FAKE = join(import.meta.dir, "..", "helpers", "fake-ssh.ts");
const opened: SshSource[] = [];
afterEach(async () => {
  await Promise.all(opened.splice(0).map((s) => s.close()));
});

function cfg(root: string, extra: Partial<SourceConfig> = {}): SourceConfig {
  return defaultSourceConfig({ id: "pc", kind: "ssh", host: "gamepc", remoteBinary: "/opt/fb/fb", wowRoot: root, remoteShell: "posix", connectTimeoutSeconds: 5, ...extra });
}
function open(c: SourceConfig, o: { idleCloseMs?: number; requestTimeoutMs?: number; env?: Record<string, string> } = {}): SshSource {
  const s = new SshSource(c, { sshCommand: [process.execPath, FAKE], ...o });
  opened.push(s);
  return s;
}

describe("ssh command line", () => {
  test("PowerShell quoting for Windows hosts", () => {
    const c = defaultSourceConfig({ id: "pc", kind: "ssh", host: "gamepc", remoteBinary: "C:/Users/o'brien/fb.exe", wowRoot: "D:/Games/World of Warcraft" });
    expect(remoteCommand(c)).toBe("& 'C:/Users/o''brien/fb.exe' source rpc --root 'D:/Games/World of Warcraft'");
  });
  test("POSIX quoting", () => {
    const c = cfg("/home/me/it's wow");
    expect(remoteCommand(c)).toBe("'/opt/fb/fb' source rpc --root '/home/me/it'\\''s wow'");
  });
  test("argv: BatchMode, ConnectTimeout, user args before host", () => {
    const a = sshArgv(cfg("/w", { sshArgs: ["-p", "2222"] }));
    expect(a.slice(0, 7)).toEqual(["-T", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5", "-p", "2222"]);
    expect(a[7]).toBe("gamepc");
  });
});

describe("ssh source against a fake ssh", () => {
  test("hello, list, stat, read, concurrent requests, large file in chunks", async () => {
    const wow = makeFakeWow();
    const big = new Uint8Array(9 * 1024 * 1024 + 123).map((_, i) => i % 251);
    writeFile(wow.sv("Big.lua"), big);
    const s = open(cfg(wow.root));
    const hello = await s.hello();
    expect(hello.flavors).toEqual(["_forever_"]);
    const rel = `_forever_/WTF/Account/${wow.account}/SavedVariables`;
    const [list, st, missing] = await Promise.all([s.list(rel), s.stat(`${rel}/ForeverBridge.lua`), s.stat(`${rel}/none.lua`)]);
    expect(list.map((e) => e.name)).toEqual(["Big.lua", "ForeverBridge.lua"]);
    expect(st!.size).toBeGreaterThan(100);
    expect(missing).toBeNull();
    const all = await readAll(s, `${rel}/Big.lua`);
    expect(all.length).toBe(big.length);
    expect(Buffer.compare(Buffer.from(all), Buffer.from(big))).toBe(0);
    const g = await s.gameRunning();
    expect(typeof g.running).toBe("boolean");
  }, 30_000);

  test("remote errors are mapped", async () => {
    const wow = makeFakeWow();
    const s = open(cfg(wow.root));
    await expect(s.read("../etc/passwd")).rejects.toMatchObject({ code: "bad_path" });
    await expect(s.read("_forever_/missing.lua")).rejects.toMatchObject({ code: "not_found" });
    // The connection survives per-request errors.
    expect((await s.hello()).flavors).toEqual(["_forever_"]);
  });

  test("connection failure becomes source_unavailable with ssh stderr", async () => {
    const s = open(cfg("/w"), { env: { FAKE_SSH_MODE: "fail" } });
    const err = await s.hello().catch((e) => e);
    expect(err).toBeInstanceOf(SourceError);
    expect(err.code).toBe("source_unavailable");
    expect(err.message).toContain("Connection refused");
  });

  test("request timeout", async () => {
    const s = open(cfg("/w"), { requestTimeoutMs: 300, env: { FAKE_SSH_MODE: "hang" } });
    await expect(s.hello()).rejects.toMatchObject({ code: "timeout" });
  });

  test("idle close and transparent reconnect", async () => {
    const wow = makeFakeWow();
    const s = open(cfg(wow.root), { idleCloseMs: 50 });
    await s.hello();
    await Bun.sleep(150);
    expect((s as unknown as { proc: unknown }).proc).toBeNull();
    expect((await s.hello()).flavors).toEqual(["_forever_"]);
  });

  const cli = join(import.meta.dir, "..", "..", "src", "cli.ts");
  test.skipIf(!existsSync(cli))("through the real CLI: bun src/cli.ts source rpc", async () => {
    const wow = makeFakeWow();
    const s = open(cfg(wow.root), { env: { FAKE_SSH_USE_CLI: "1" } });
    expect((await s.hello()).flavors).toEqual(["_forever_"]);
    const st = await s.stat(`_forever_/WTF/Account/${wow.account}/SavedVariables/ForeverBridge.lua`);
    expect(st?.size).toBeGreaterThan(100);
  }, 30_000);
});
