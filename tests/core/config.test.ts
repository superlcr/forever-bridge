import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { tempDir } from "../helpers/fake-wow.ts";
import { ConfigError, DEFAULT_PROCESS_NAMES, loadConfig, resolveConfigPath, validateConfig } from "../../src/config.ts";

describe("config", () => {
  test("path rules", () => {
    expect(resolveConfigPath(undefined, { FB_CONFIG: "/x/c.json" }, "darwin")).toBe("/x/c.json");
    expect(resolveConfigPath(undefined, { APPDATA: "C:/Users/u/AppData/Roaming" }, "win32")).toContain("ForeverBridge");
    expect(resolveConfigPath(undefined, { XDG_CONFIG_HOME: "/cfg" }, "linux")).toBe("/cfg/forever-bridge/config.json");
  });

  test("missing file gives defaults", () => {
    const dir = tempDir("fb-cfg-");
    const c = loadConfig(join(dir, "config.json"));
    expect(c.sources).toEqual([]);
    expect(c.http).toEqual({ host: "127.0.0.1", port: 47321, token: null });
    expect(c.dataDir).toBe(join(dir, "data"));
    expect(c.privacy.stripOtherPlayers).toBe(true);
  });

  test("design 5.2 example merges with defaults", () => {
    const dir = tempDir("fb-cfg-");
    const path = join(dir, "config.json");
    writeFileSync(path, JSON.stringify({
      sources: [{ id: "gamepc", kind: "ssh", host: "gamepc", remoteBinary: "C:/Users/YOU/AppData/Local/ForeverBridge/fb.exe",
        wowRoot: "D:/Games/World of Warcraft", flavor: "_forever_", capture: "offline", offlineWatch: false }],
      http: { host: "127.0.0.1", port: 47321, token: null },
      privacy: { stripOtherPlayers: true },
    }));
    const c = loadConfig(path);
    const s = c.sources[0]!;
    expect(s.capture).toBe("offline");
    expect(s.remoteShell).toBe("powershell");
    expect(s.connectTimeoutSeconds).toBe(10);
    expect(s.processNames).toEqual([...DEFAULT_PROCESS_NAMES]);
    expect(s.processNames).toContain("WowClassic.exe");
    expect(s.processNames).toContain("World of Warcraft");
  });

  test("validation errors", () => {
    expect(() => validateConfig({ sources: [{ id: "a", kind: "ssh", wowRoot: "/w" }] })).toThrow(ConfigError);
    expect(() => validateConfig({ sources: [{ id: "a", wowRoot: "/w", capture: "always" }] })).toThrow(/capture/);
    expect(() => validateConfig({ sources: [{ id: "a", wowRoot: "/w" }, { id: "a", wowRoot: "/v" }] })).toThrow(/duplicate/);
    expect(() => validateConfig({ http: { port: 70000 } })).toThrow(/port/);
    expect(() => validateConfig({ sources: [{ id: "a", kind: "ssh", host: "-oProxyCommand=x", remoteBinary: "fb", wowRoot: "/w" }] })).toThrow(/host/);
    expect(() => validateConfig({ sources: [{ id: "a", wowRoot: "/w", flavor: "../x" }] })).toThrow(/flavor/);
    expect(validateConfig({ sources: [{ id: "a", kind: "ssh", host: "h", remoteBinary: "/opt/fb", wowRoot: "/w" }] }).sources[0]!.remoteShell).toBe("posix");
  });
});
