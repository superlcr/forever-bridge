// Source that runs `fb source rpc` on another machine over ssh and talks JSON lines to it.
// One ssh process is kept per burst of requests and closed after an idle period.
import type { FileEntry, FileStat, GameRunning, Source, SourceConfig, SourceHello } from "../core/types.ts";
import { SourceError, type SourceErrorCode } from "./errors.ts";
import { MAX_RESPONSE_LINE, readLines, type RpcOp, type RpcReadResult, type RpcResponse } from "./rpc-protocol.ts";

export interface SshSourceOptions {
  /** Command used instead of "ssh" (tests use a fake). The ssh arguments are appended. */
  sshCommand?: string[];
  /** Extra environment for the ssh process. */
  env?: Record<string, string>;
  idleCloseMs?: number;
  requestTimeoutMs?: number;
}

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> };

/** Quote one argument for PowerShell: single quotes, embedded quotes doubled. */
export function quotePowerShell(s: string): string {
  return `'${s.replace(/'/g, "''")}'`;
}

/** Quote one argument for a POSIX shell. */
export function quotePosix(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`;
}

export function remoteCommand(cfg: Pick<SourceConfig, "remoteBinary" | "wowRoot" | "remoteShell">): string {
  const bin = cfg.remoteBinary;
  if (!bin) throw new SourceError("bad_request", "remoteBinary is required for ssh sources");
  const shell = cfg.remoteShell ?? (/\.exe$/i.test(bin) ? "powershell" : "posix");
  if (shell === "powershell") return `& ${quotePowerShell(bin)} source rpc --root ${quotePowerShell(cfg.wowRoot)}`;
  return `${quotePosix(bin)} source rpc --root ${quotePosix(cfg.wowRoot)}`;
}

export function sshArgv(cfg: SourceConfig): string[] {
  if (!cfg.host || cfg.host.startsWith("-")) throw new SourceError("bad_request", "invalid ssh host");
  const timeout = cfg.connectTimeoutSeconds ?? 10;
  return ["-T", "-o", "BatchMode=yes", "-o", `ConnectTimeout=${timeout}`, ...(cfg.sshArgs ?? []), cfg.host, remoteCommand(cfg)];
}

export class SshSource implements Source {
  readonly kind = "ssh" as const;
  readonly id: string;
  private proc: ReturnType<typeof Bun.spawn> | null = null;
  private stdin: { write(s: string): unknown; flush(): unknown; end(): unknown } | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private stderrTail = "";
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly idleCloseMs: number;
  private readonly requestTimeoutMs: number;

  constructor(private readonly cfg: SourceConfig, private readonly opts: SshSourceOptions = {}) {
    this.id = cfg.id;
    this.idleCloseMs = opts.idleCloseMs ?? 60_000;
    this.requestTimeoutMs = opts.requestTimeoutMs ?? ((cfg.connectTimeoutSeconds ?? 10) * 1000 + 30_000);
  }

  async hello(): Promise<SourceHello> {
    const r = (await this.call("hello", {})) as SourceHello;
    return { os: String(r.os), version: String(r.version), wowRoot: String(r.wowRoot), flavors: Array.isArray(r.flavors) ? r.flavors.map(String) : [] };
  }

  async gameRunning(): Promise<GameRunning> {
    return (await this.call("gameRunning", { processNames: this.cfg.processNames })) as GameRunning;
  }

  async list(rel: string): Promise<FileEntry[]> {
    return (await this.call("list", { path: rel })) as FileEntry[];
  }

  async stat(rel: string): Promise<FileStat | null> {
    return (await this.call("stat", { path: rel })) as FileStat | null;
  }

  async read(rel: string, offset = 0, length?: number): Promise<Uint8Array> {
    const args: Record<string, unknown> = { path: rel, offset };
    if (length !== undefined) args.length = length;
    const r = (await this.call("read", args)) as RpcReadResult;
    return new Uint8Array(Buffer.from(r.data, "base64"));
  }

  async close(): Promise<void> {
    this.shutdown(new SourceError("source_unavailable", "source closed"));
  }

  private call(op: RpcOp, args: Record<string, unknown>): Promise<unknown> {
    this.ensureProcess();
    this.clearIdle();
    const id = this.nextId++;
    return new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new SourceError("timeout", `ssh ${this.cfg.host}: ${op} timed out`));
        // A stuck remote cannot be trusted with later requests either.
        this.shutdown(new SourceError("timeout", "ssh connection reset after timeout"));
      }, this.requestTimeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.stdin!.write(JSON.stringify({ id, op, args }) + "\n");
        this.stdin!.flush();
      } catch (e) {
        this.settle(id, new SourceError("source_unavailable", `ssh write failed: ${(e as Error).message}`));
      }
    });
  }

  private ensureProcess(): void {
    if (this.proc) return;
    const argv = [...(this.opts.sshCommand ?? ["ssh"]), ...sshArgv(this.cfg)];
    let proc: ReturnType<typeof Bun.spawn>;
    try {
      const env = this.opts.env ? { ...process.env, ...this.opts.env } : undefined;
      proc = Bun.spawn(argv, { stdin: "pipe", stdout: "pipe", stderr: "pipe", windowsHide: true, env });
    } catch (e) {
      throw new SourceError("source_unavailable", `cannot start ssh: ${(e as Error).message}`);
    }
    this.proc = proc;
    this.stdin = proc.stdin as unknown as { write(s: string): unknown; flush(): unknown; end(): unknown };
    this.stderrTail = "";
    void this.pumpStdout(proc);
    void this.pumpStderr(proc);
    void proc.exited.then((code) => {
      if (this.proc !== proc) return;
      const why = this.stderrTail.trim().split(/\r?\n/).slice(-3).join(" | ");
      const msg = code === 255 ? `ssh ${this.cfg.host}: connection failed${why ? `: ${why}` : ""}` : `ssh ${this.cfg.host}: remote exited with ${code}${why ? `: ${why}` : ""}`;
      this.shutdown(new SourceError("source_unavailable", msg));
    });
  }

  private async pumpStdout(proc: ReturnType<typeof Bun.spawn>): Promise<void> {
    try {
      for await (const line of readLines(proc.stdout as ReadableStream<Uint8Array>, MAX_RESPONSE_LINE)) {
        if (!line.trim()) continue;
        let msg: RpcResponse;
        try {
          msg = JSON.parse(line) as RpcResponse;
        } catch {
          continue; // e.g. a login banner; responses are always JSON
        }
        if (typeof msg.id !== "number") continue;
        if (msg.ok) this.settle(msg.id, null, msg.result);
        else this.settle(msg.id, new SourceError(mapCode(msg.error?.code), msg.error?.message ?? "remote error"));
      }
    } catch (e) {
      if (this.proc === proc) this.shutdown(new SourceError("source_unavailable", `ssh stream error: ${(e as Error).message}`));
    }
  }

  private async pumpStderr(proc: ReturnType<typeof Bun.spawn>): Promise<void> {
    const dec = new TextDecoder();
    try {
      for await (const chunk of proc.stderr as unknown as AsyncIterable<Uint8Array>) {
        this.stderrTail = (this.stderrTail + dec.decode(chunk, { stream: true })).slice(-2000);
      }
    } catch {
      // stderr is diagnostic only
    }
  }

  private settle(id: number, err: Error | null, result?: unknown): void {
    const p = this.pending.get(id);
    if (!p) return;
    this.pending.delete(id);
    clearTimeout(p.timer);
    if (err) p.reject(err);
    else p.resolve(result);
    if (this.pending.size === 0) this.armIdle();
  }

  private armIdle(): void {
    this.clearIdle();
    if (!this.proc) return;
    this.idleTimer = setTimeout(() => this.shutdown(new SourceError("source_unavailable", "idle close")), this.idleCloseMs);
  }

  private clearIdle(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = null;
  }

  private shutdown(err: SourceError): void {
    this.clearIdle();
    const proc = this.proc;
    this.proc = null;
    if (proc) {
      try { this.stdin?.end(); } catch { /* already closed */ }
      try { proc.kill(); } catch { /* already exited */ }
    }
    this.stdin = null;
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const p of pending) {
      clearTimeout(p.timer);
      p.reject(err);
    }
  }
}

function mapCode(code: string | undefined): SourceErrorCode {
  switch (code) {
    case "not_found": case "bad_path": case "outside_root": case "bad_request": case "io": return code;
    default: return "internal";
  }
}
