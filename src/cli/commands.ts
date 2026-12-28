// CLI subcommands. Each returns an exit code; output goes through io so tests can capture it.
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { defaultConfig, defaultSourceConfig, loadConfig, resolveConfigPath } from "../config.ts";
import { describeCapability, runCapability } from "../capabilities/registry.ts";
import { defaultRegistry } from "../capabilities/index.ts";
import type { Envelope, ErrorEnvelope, SourceConfig } from "../core/types.ts";
import { startHttpServer } from "../server/http.ts";
import { createMcpServer, runMcpStdio } from "../server/mcp.ts";
import { runRpcServer } from "../source/rpc-server.ts";
import { flagString, UsageError, type ParsedArgs } from "./args.ts";
import { formatChecks, runDoctor } from "./doctor.ts";
import { renderEnvelope, table } from "./format.ts";
import { defaultDistDir, remoteInstall, spawnRun } from "./remote.ts";
import { openRuntime } from "./wiring.ts";

export interface Io {
  out(text: string): void;
  err(text: string): void;
  stdin: ReadableStream<Uint8Array>;
  stdoutWrite(chunk: string): void;
}

type Command = (args: ParsedArgs, io: Io) => Promise<number>;

const config = (args: ParsedArgs) => flagString(args, "config");

function exitFor(env: Envelope | ErrorEnvelope): number {
  return env.ok ? 0 : env.error.code === "bad_params" || env.error.code === "unknown_capability" ? 2 : 1;
}

async function withRuntime<T>(args: ParsedArgs, fn: (rt: ReturnType<typeof openRuntime>) => Promise<T>): Promise<T> {
  const rt = openRuntime(config(args));
  try { return await fn(rt); } finally { await rt.close(); }
}

async function runAndPrint(args: ParsedArgs, io: Io, name: string, params: Record<string, unknown>): Promise<number> {
  return withRuntime(args, async (rt) => {
    const env = await runCapability({ bridge: rt.bridge, registry: rt.registry }, name, params, { coerce: true });
    io.out(args.flags.json ? JSON.stringify(env, null, 2) : renderEnvelope(env));
    return exitFor(env);
  });
}

const get: Command = async (args, io) => {
  const name = args.positionals[1];
  if (!name) throw new UsageError("用法 / usage: fb get <capability> [--char X] [--source S] [--json] [key=value ...]");
  const params: Record<string, unknown> = { ...args.params };
  for (const f of ["char", "source"]) { const v = flagString(args, f); if (v !== undefined) params[f] = v; }
  return runAndPrint(args, io, name, params);
};

const list: Command = async (args, io) => {
  const reg = defaultRegistry();
  const group = args.positionals[1];
  const caps = reg.list().filter((c) => !group || c.group === group);
  if (args.flags.json) { io.out(JSON.stringify(caps.map((c) => describeCapability(reg, c)), null, 2)); return 0; }
  const rows = caps.map((c) => {
    const own = Object.keys(reg.paramsOf(c)).filter((k) => !["char", "source", "limit", "offset"].includes(k));
    return { 能力: c.name, 标题: c.title.zh, 参数: (c.required ?? []).map((r) => r + "*").concat(own.filter((k) => !(c.required ?? []).includes(k))).join(" ") || "-", 分页: c.paged ? "是" : "" };
  });
  io.out([...table(rows), "", "* 为必填。用 fb get <能力> key=value 调用；fb list --json 查看完整说明。"].join("\n"));
  return 0;
};

const sync: Command = (args, io) => {
  const params: Record<string, unknown> = {};
  const s = flagString(args, "source");
  if (s) params.source = s;
  if (args.flags.force) params.force = true;
  return runAndPrint(args, io, "system.sync", params);
};

const status: Command = (args, io) => runAndPrint(args, io, "system.status", {});

function waitForSignal(): Promise<void> {
  return new Promise((resolve) => {
    const done = () => resolve();
    process.once("SIGINT", done);
    process.once("SIGTERM", done);
  });
}

const serve: Command = async (args, io) => {
  const rt = openRuntime(config(args));
  const host = flagString(args, "host") ?? rt.config.http.host;
  const portText = flagString(args, "port");
  const port = portText === undefined ? rt.config.http.port : Number(portText);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError("--port 必须是 0–65535 / --port must be 0-65535");
  const token = flagString(args, "token") ?? process.env.FB_TOKEN ?? rt.config.http.token;
  const cors = flagString(args, "cors") ?? null;
  let http;
  try {
    http = startHttpServer({ bridge: rt.bridge, registry: rt.registry, host, port, token, corsOrigin: cors, log: io.err });
  } catch (e) {
    await rt.close();
    io.err((e as Error).message);
    return 1;
  }
  await rt.bridge.start();
  io.err(`fb serve 监听 ${http.url}（/v1、/v1/events、/mcp）${token ? "，需要 Bearer 令牌" : ""}`);
  await waitForSignal();
  await http.stop();
  await rt.close();
  return 0;
};

const mcp: Command = async (args, io) => {
  const rt = openRuntime(config(args));
  const server = createMcpServer({ bridge: rt.bridge, registry: rt.registry, log: io.err });
  await rt.bridge.start();
  io.err(`fb mcp：${server.tools().length} 个工具（${rt.config.mcp.tools}），等待 stdin`);
  await runMcpStdio(server, io.stdin, io.stdoutWrite);
  await rt.close();
  return 0;
};

const source: Command = async (args, io) => {
  if (args.positionals[1] !== "rpc") throw new UsageError("用法 / usage: fb source rpc --root <wowRoot>");
  const rootDir = flagString(args, "root");
  if (!rootDir) throw new UsageError("fb source rpc 需要 --root <wowRoot>");
  if (!existsSync(rootDir)) { io.err(`目录不存在 / no such directory: ${rootDir}`); return 1; }
  await runRpcServer(rootDir, io.stdin, { write: io.stdoutWrite });
  return 0;
};

const remote: Command = async (args, io) => {
  const id = args.positionals[2];
  if (args.positionals[1] !== "install" || !id) throw new UsageError("用法 / usage: fb remote install <sourceId> [--dist <dir>] [--dry-run]");
  const cfg = loadConfig(config(args));
  const src = cfg.sources.find((s) => s.id === id);
  if (!src) { io.err(`配置里没有数据源 ${id}（有：${cfg.sources.map((s) => s.id).join(", ") || "无"}）`); return 2; }
  return remoteInstall(src, { distDir: flagString(args, "dist") ?? defaultDistDir(), run: spawnRun, log: io.out, dryRun: args.flags["dry-run"] === true });
};

const doctor: Command = async (args, io) => {
  const path = resolveConfigPath(config(args));
  const checks = await runDoctor(path, () => loadConfig(path));
  io.out(formatChecks(checks));
  return checks.some((c) => c.level === "fail") ? 1 : 0;
};

const configCmd: Command = async (args, io) => {
  if (args.positionals[1] !== "init") throw new UsageError("用法 / usage: fb config init [--force] [--wow-root <path>] [--host <ssh host> --remote-binary <path>]");
  const path = resolveConfigPath(config(args));
  if (existsSync(path) && !args.flags.force) { io.err(`${path} 已存在；用 --force 覆盖`); return 1; }
  const base = defaultConfig(path);
  const wowRoot = flagString(args, "wow-root");
  const host = flagString(args, "host");
  const sources: SourceConfig[] = [];
  if (host) {
    const remoteBinary = flagString(args, "remote-binary");
    if (!remoteBinary || !wowRoot) throw new UsageError("ssh 源需要 --host、--remote-binary 和 --wow-root");
    sources.push(defaultSourceConfig({ id: flagString(args, "id") ?? host, kind: "ssh", host, remoteBinary, wowRoot }));
  } else if (wowRoot) {
    sources.push(defaultSourceConfig({ id: flagString(args, "id") ?? "local", kind: "local", wowRoot }));
  }
  const starter = {
    sources: sources.map(({ processNames: _p, ...s }) => s),
    http: base.http,
    mcp: base.mcp,
    privacy: base.privacy,
  };
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(starter, null, 2) + "\n", { mode: 0o600 });
  io.out(`已写入 ${path}${sources.length ? "" : "（没有数据源：编辑 sources，或用 --wow-root / --host 重新生成）"}`);
  return 0;
};

export const COMMANDS: Record<string, Command> = { get, list, sync, status, serve, mcp, source, remote, doctor, config: configCmd };

export const HELP = [
  "fb — Forever Bridge：读取本人《魔兽世界：无限》角色数据（只读）",
  "",
  "  fb get <能力> [--char X] [--source S] [--json] [key=value ...]   调用一个能力",
  "  fb list [组] [--json]                                         能力目录",
  "  fb sync [--source id] [--force]                                 立即同步（游戏运行时不读文件）",
  "  fb status                                                       数据源与客户端状态",
  "  fb serve [--host H] [--port P] [--token T] [--cors ORIGIN]      HTTP /v1、SSE、MCP over HTTP",
  "  fb mcp                                                          MCP stdio 服务",
  "  fb source rpc --root <wowRoot>                                  远端只读文件服务（由 ssh 拉起）",
  "  fb remote install <sourceId> [--dist DIR] [--dry-run]           把 fb 复制到 ssh 源",
  "  fb doctor                                                       检查配置、数据源、存档与插件",
  "  fb config init [--force] [--wow-root P] [--host H --remote-binary B] [--id ID]",
  "",
  "全局：--config <path>（默认 $FB_CONFIG 或 ~/.config/forever-bridge/config.json）、--version、--help",
].join("\n");
