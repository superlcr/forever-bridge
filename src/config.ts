// Configuration: JSON file merged over defaults and validated (design.md 5.2).
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Capture, Config, SourceConfig } from "./core/types.ts";

export class ConfigError extends Error {
  override name = "ConfigError";
}

/** Client executables treated as "the game is running". Includes retail/classic/PTR so we stay conservative. */
export const DEFAULT_PROCESS_NAMES: readonly string[] = [
  "Wow.exe", "WowT.exe", "WowB.exe", "WowClassic.exe",
  "World of Warcraft", "World of Warcraft Classic", "Wow", "WowT", "WowB", "WowClassic",
];

export const DEFAULT_HTTP = { host: "127.0.0.1", port: 47321 } as const;

type Env = Record<string, string | undefined>;

/** $FB_CONFIG, else %APPDATA%/ForeverBridge/config.json (Windows), else ~/.config/forever-bridge/config.json. */
export function resolveConfigPath(path?: string, env: Env = process.env, platform: string = process.platform): string {
  if (path) return resolve(path);
  if (env.FB_CONFIG) return resolve(env.FB_CONFIG);
  if (platform === "win32") {
    const appData = env.APPDATA ?? join(homedir(), "AppData", "Roaming");
    return join(appData, "ForeverBridge", "config.json");
  }
  const base = env.XDG_CONFIG_HOME || join(homedir(), ".config");
  return join(base, "forever-bridge", "config.json");
}

export function defaultConfig(configPath: string = resolveConfigPath()): Config {
  return {
    sources: [],
    http: { host: DEFAULT_HTTP.host, port: DEFAULT_HTTP.port, token: null },
    dataDir: join(dirname(configPath), "data"),
    mcp: { tools: "grouped" },
    privacy: { stripOtherPlayers: true },
  };
}

export function defaultSourceConfig(partial: Partial<SourceConfig> & Pick<SourceConfig, "id" | "kind" | "wowRoot">): SourceConfig {
  return {
    flavor: "_forever_",
    capture: "offline",
    offlineWatch: false,
    processNames: [...DEFAULT_PROCESS_NAMES],
    ...partial,
  };
}

/** Load and validate the config file. A missing file yields the defaults (no sources). */
export function loadConfig(path?: string): Config {
  const configPath = resolveConfigPath(path);
  if (!existsSync(configPath)) return defaultConfig(configPath);
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(configPath, "utf8"));
  } catch (e) {
    throw new ConfigError(`cannot read config ${configPath}: ${(e as Error).message}`);
  }
  return validateConfig(raw, configPath);
}

export function validateConfig(raw: unknown, configPath: string = resolveConfigPath()): Config {
  const base = defaultConfig(configPath);
  const o = obj(raw, "config");
  const http = o.http === undefined ? {} : obj(o.http, "http");
  const privacy = o.privacy === undefined ? {} : obj(o.privacy, "privacy");
  const mcp = o.mcp === undefined ? {} : obj(o.mcp, "mcp");
  const sourcesRaw = o.sources === undefined ? [] : o.sources;
  if (!Array.isArray(sourcesRaw)) throw new ConfigError("sources must be an array");
  const sources = sourcesRaw.map((s, i) => validateSource(s, `sources[${i}]`));
  const ids = new Set<string>();
  for (const s of sources) {
    if (ids.has(s.id)) throw new ConfigError(`duplicate source id "${s.id}"`);
    ids.add(s.id);
  }
  const port = http.port === undefined ? base.http.port : int(http.port, "http.port");
  if (port < 0 || port > 65535) throw new ConfigError("http.port must be 0..65535");
  const token = http.token === undefined || http.token === null ? null : str(http.token, "http.token");
  const tools = mcp.tools === undefined ? base.mcp.tools : oneOf(mcp.tools, ["grouped", "flat"] as const, "mcp.tools");
  const dataDir = o.dataDir === undefined ? base.dataDir : resolve(dirname(configPath), str(o.dataDir, "dataDir"));
  return {
    sources,
    http: { host: http.host === undefined ? base.http.host : str(http.host, "http.host"), port, token },
    dataDir,
    mcp: { tools },
    privacy: { stripOtherPlayers: privacy.stripOtherPlayers === undefined ? true : bool(privacy.stripOtherPlayers, "privacy.stripOtherPlayers") },
  };
}

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;

function validateSource(raw: unknown, at: string): SourceConfig {
  const o = obj(raw, at);
  const id = str(o.id, `${at}.id`);
  if (!ID_RE.test(id)) throw new ConfigError(`${at}.id must match ${ID_RE}`);
  const kind = oneOf(o.kind ?? "local", ["local", "ssh"] as const, `${at}.kind`);
  const wowRoot = str(o.wowRoot, `${at}.wowRoot`);
  const flavor = o.flavor === undefined ? "_forever_" : str(o.flavor, `${at}.flavor`);
  if (!/^[A-Za-z0-9_.-]+$/.test(flavor) || flavor === "." || flavor === "..") throw new ConfigError(`${at}.flavor must be a plain directory name`);
  const capture: Capture = o.capture === undefined ? "offline" : oneOf(o.capture, ["offline", "live"] as const, `${at}.capture`);
  const s: SourceConfig = {
    id, kind, wowRoot, flavor, capture,
    offlineWatch: o.offlineWatch === undefined ? false : bool(o.offlineWatch, `${at}.offlineWatch`),
    processNames: o.processNames === undefined ? [...DEFAULT_PROCESS_NAMES] : strList(o.processNames, `${at}.processNames`),
  };
  if (o.account !== undefined) {
    s.account = str(o.account, `${at}.account`);
    if (/[\\/:]/.test(s.account) || s.account.startsWith(".")) throw new ConfigError(`${at}.account must be a plain directory name`);
  }
  if (kind === "ssh") {
    s.host = str(o.host, `${at}.host`);
    if (s.host.startsWith("-")) throw new ConfigError(`${at}.host must not start with "-"`);
    s.remoteBinary = str(o.remoteBinary, `${at}.remoteBinary`);
    if (o.sshArgs !== undefined) s.sshArgs = strList(o.sshArgs, `${at}.sshArgs`);
    s.remoteShell = o.remoteShell === undefined
      ? (/\.exe$/i.test(s.remoteBinary) ? "powershell" : "posix")
      : oneOf(o.remoteShell, ["powershell", "posix"] as const, `${at}.remoteShell`);
    s.connectTimeoutSeconds = o.connectTimeoutSeconds === undefined ? 10 : int(o.connectTimeoutSeconds, `${at}.connectTimeoutSeconds`);
    if (s.connectTimeoutSeconds < 1 || s.connectTimeoutSeconds > 300) throw new ConfigError(`${at}.connectTimeoutSeconds must be 1..300`);
  }
  return s;
}

function obj(v: unknown, at: string): Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new ConfigError(`${at} must be an object`);
  return v as Record<string, unknown>;
}
function str(v: unknown, at: string): string {
  if (typeof v !== "string" || v.length === 0) throw new ConfigError(`${at} must be a non-empty string`);
  return v;
}
function bool(v: unknown, at: string): boolean {
  if (typeof v !== "boolean") throw new ConfigError(`${at} must be true or false`);
  return v;
}
function int(v: unknown, at: string): number {
  if (typeof v !== "number" || !Number.isInteger(v)) throw new ConfigError(`${at} must be an integer`);
  return v;
}
function strList(v: unknown, at: string): string[] {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new ConfigError(`${at} must be an array of strings`);
  return [...v] as string[];
}
function oneOf<T extends string>(v: unknown, allowed: readonly T[], at: string): T {
  if (typeof v !== "string" || !allowed.includes(v as T)) throw new ConfigError(`${at} must be one of ${allowed.join(", ")}`);
  return v as T;
}
