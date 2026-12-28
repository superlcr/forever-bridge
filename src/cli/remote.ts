// `fb remote install <sourceId>`: copy the matching compiled binary to an ssh source's remoteBinary path.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { SourceConfig } from "../core/types.ts";
import { quotePosix, quotePowerShell } from "../source/ssh.ts";

export const TARGETS = ["windows-x64", "darwin-arm64", "darwin-x64", "linux-x64"] as const;
export type Target = (typeof TARGETS)[number];

export function binaryName(target: Target): string {
  return `fb-${target}${target.startsWith("windows") ? ".exe" : ""}`;
}

/** Map `uname -sm` output to a build target. */
export function targetFromUname(uname: string): Target | null {
  const [os = "", arch = ""] = uname.trim().split(/\s+/);
  const a = /^(arm64|aarch64)$/i.test(arch) ? "arm64" : /^(x86_64|amd64)$/i.test(arch) ? "x64" : null;
  if (!a) return null;
  if (/^darwin$/i.test(os)) return a === "arm64" ? "darwin-arm64" : "darwin-x64";
  if (/^linux$/i.test(os) && a === "x64") return "linux-x64";
  return null;
}

export interface Step { what: string; argv: string[] }

function remoteDir(path: string): string {
  // dirname() of the host OS would mishandle "C:/..." on posix and "/x" on Windows; split on both separators.
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i > 0 ? path.slice(0, i) : path;
}

/** ssh options usable by scp too ("-p" becomes "-P"). */
function scpArgs(sshArgs: string[]): string[] {
  return sshArgs.map((a) => (a === "-p" ? "-P" : a));
}

export function sshBase(cfg: SourceConfig): string[] {
  return ["ssh", "-T", "-o", "BatchMode=yes", "-o", `ConnectTimeout=${cfg.connectTimeoutSeconds ?? 10}`, ...(cfg.sshArgs ?? []), cfg.host!];
}

/** Commands to install `local` (a built binary) at cfg.remoteBinary. All argv arrays; remote strings are quoted. */
export function installSteps(cfg: SourceConfig, local: string): Step[] {
  const bin = cfg.remoteBinary!;
  const ps = (cfg.remoteShell ?? (/\.exe$/i.test(bin) ? "powershell" : "posix")) === "powershell";
  const dir = remoteDir(bin);
  const ssh = sshBase(cfg);
  const steps: Step[] = [
    { what: `创建远端目录 ${dir}`, argv: [...ssh, ps ? `New-Item -ItemType Directory -Force -Path ${quotePowerShell(dir)} | Out-Null` : `mkdir -p ${quotePosix(dir)}`] },
    { what: `复制 ${local} → ${cfg.host}:${bin}`, argv: ["scp", "-q", "-o", "BatchMode=yes", ...scpArgs(cfg.sshArgs ?? []), local, `${cfg.host}:${bin.replace(/\\/g, "/")}`] },
  ];
  if (!ps) steps.push({ what: "设为可执行", argv: [...ssh, `chmod 755 ${quotePosix(bin)}`] });
  steps.push({ what: "验证远端版本", argv: [...ssh, ps ? `& ${quotePowerShell(bin)} --version` : `${quotePosix(bin)} --version`] });
  return steps;
}

export interface RemoteDeps {
  distDir: string;
  run: (argv: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;
  log: (line: string) => void;
  dryRun: boolean;
}

export async function spawnRun(argv: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const p = Bun.spawn(argv, { stdin: "ignore", stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, stdout, stderr };
}

export function defaultDistDir(): string {
  // Running from source: <repo>/src/cli/remote.ts -> <repo>/dist. Compiled: next to the executable.
  const fromSource = join(import.meta.dir, "..", "..", "dist");
  return existsSync(fromSource) ? fromSource : join(dirname(process.execPath), "dist");
}

export async function remoteInstall(cfg: SourceConfig, deps: RemoteDeps): Promise<number> {
  if (cfg.kind !== "ssh" || !cfg.host || !cfg.remoteBinary) {
    deps.log(`数据源 ${cfg.id} 不是 ssh 源（需要 host 与 remoteBinary）`);
    return 2;
  }
  const ps = (cfg.remoteShell ?? (/\.exe$/i.test(cfg.remoteBinary) ? "powershell" : "posix")) === "powershell";
  let target: Target | null = ps ? "windows-x64" : null;
  if (!target) {
    if (deps.dryRun) target = "linux-x64";
    else {
      const r = await deps.run([...sshBase(cfg), "uname -sm"]);
      if (r.code !== 0) { deps.log(`无法判断远端系统：${r.stderr.trim() || `ssh 退出码 ${r.code}`}`); return 1; }
      target = targetFromUname(r.stdout);
      if (!target) { deps.log(`不支持的远端平台：${r.stdout.trim()}`); return 1; }
    }
  }
  const local = join(deps.distDir, binaryName(target));
  if (!deps.dryRun && !existsSync(local)) {
    deps.log(`找不到 ${local}：先运行 bun scripts/build.ts`);
    return 1;
  }
  for (const step of installSteps(cfg, local)) {
    deps.log(`${deps.dryRun ? "[dry-run] " : ""}${step.what}`);
    if (deps.dryRun) { deps.log(`  ${step.argv.map((a) => (/[\s'"&|]/.test(a) ? JSON.stringify(a) : a)).join(" ")}`); continue; }
    const r = await deps.run(step.argv);
    if (r.code !== 0) { deps.log(`  失败（退出码 ${r.code}）：${r.stderr.trim()}`); return 1; }
    if (r.stdout.trim()) deps.log(`  ${r.stdout.trim()}`);
  }
  return 0;
}
