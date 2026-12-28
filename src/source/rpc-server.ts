// `fb source rpc --root <wowRoot>`: read-only file access over stdin/stdout for the ssh source.
// Every path is relative to the root and checked against it (see util/paths.ts).
import { release } from "node:os";
import { DEFAULT_PROCESS_NAMES } from "../config.ts";
import { PathError } from "../util/paths.ts";
import { VERSION } from "../util/version.ts";
import { fsFlavors, fsList, fsRead, fsStat, MAX_READ } from "./fs-ops.ts";
import { checkGameRunning, type ProcessLister } from "./process.ts";
import { MAX_REQUEST_LINE, readLines, RPC_PROTOCOL, type RpcErrorCode, type RpcResponse } from "./rpc-protocol.ts";

export interface RpcOutput { write(chunk: string): unknown }
export interface RpcServerOptions { processLister?: ProcessLister }

/** Serve requests until stdin ends. Never writes anything but response lines to stdout. */
export async function runRpcServer(root: string, stdin: ReadableStream<Uint8Array>, stdout: RpcOutput, opts: RpcServerOptions = {}): Promise<void> {
  const send = (r: RpcResponse) => stdout.write(JSON.stringify(r) + "\n");
  try {
    for await (const line of readLines(stdin, MAX_REQUEST_LINE)) {
      if (!line.trim()) continue;
      send(await handleLine(root, line, opts));
    }
  } catch (e) {
    send({ id: null, ok: false, error: { code: "bad_request", message: (e as Error).message } });
  }
}

export async function handleLine(root: string, line: string, opts: RpcServerOptions = {}): Promise<RpcResponse> {
  let req: unknown;
  try {
    req = JSON.parse(line);
  } catch {
    return fail(null, "bad_request", "invalid JSON");
  }
  if (typeof req !== "object" || req === null) return fail(null, "bad_request", "request must be an object");
  const { id, op, args } = req as { id?: unknown; op?: unknown; args?: unknown };
  if (typeof id !== "number" || !Number.isSafeInteger(id)) return fail(null, "bad_request", "id must be an integer");
  const a = (typeof args === "object" && args !== null ? args : {}) as Record<string, unknown>;
  try {
    switch (op) {
      case "hello":
        return ok(id, { os: `${process.platform} ${release()}`, version: VERSION, wowRoot: root, flavors: fsFlavors(root), protocol: RPC_PROTOCOL, maxRead: MAX_READ });
      case "gameRunning": {
        const names = Array.isArray(a.processNames) && a.processNames.every((n) => typeof n === "string")
          ? (a.processNames as string[]) : [...DEFAULT_PROCESS_NAMES];
        return ok(id, await checkGameRunning(names, opts.processLister));
      }
      case "list":
        return ok(id, fsList(root, pathArg(a)));
      case "stat":
        return ok(id, fsStat(root, pathArg(a)));
      case "read": {
        const offset = a.offset === undefined ? 0 : a.offset;
        const length = a.length === undefined ? MAX_READ : a.length;
        if (typeof offset !== "number" || typeof length !== "number") return fail(id, "bad_request", "offset/length must be numbers");
        const rel = pathArg(a);
        const bytes = fsRead(root, rel, offset, Math.min(length, MAX_READ));
        const size = fsStat(root, rel)?.size ?? offset + bytes.length;
        return ok(id, { data: Buffer.from(bytes).toString("base64"), size });
      }
      default:
        return fail(id, "bad_request", `unknown op ${JSON.stringify(op)}`);
    }
  } catch (e) {
    if (e instanceof PathError) return fail(id, e.code, e.message);
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return fail(id, "not_found", "not found");
    if (typeof code === "string") return fail(id, "io", code);
    return fail(id, "internal", (e as Error).message);
  }
}

function pathArg(a: Record<string, unknown>): string {
  if (typeof a.path !== "string") throw new PathError("path must be a string");
  return a.path;
}
function ok(id: number, result: unknown): RpcResponse {
  return { id, ok: true, result };
}
function fail(id: number | null, code: RpcErrorCode, message: string): RpcResponse {
  return { id, ok: false, error: { code, message } };
}
