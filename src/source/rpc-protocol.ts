// JSON-lines protocol between the ssh source and `fb source rpc` (design.md 5.1).
// Request:  {"id": 1, "op": "stat", "args": {"path": "_forever_/WTF/..."}}
// Response: {"id": 1, "ok": true, "result": ...} | {"id": 1, "ok": false, "error": {"code", "message"}}

export const RPC_PROTOCOL = 1;
/** Longest accepted request or response line (a base64 8 MiB read is ~11.2 MB). */
export const MAX_REQUEST_LINE = 1024 * 1024;
export const MAX_RESPONSE_LINE = 16 * 1024 * 1024;

export type RpcOp = "hello" | "gameRunning" | "list" | "stat" | "read";
export type RpcErrorCode = "bad_request" | "bad_path" | "outside_root" | "not_found" | "io" | "internal";

export interface RpcRequest { id: number; op: RpcOp; args?: Record<string, unknown> }
export type RpcResponse =
  | { id: number; ok: true; result: unknown }
  | { id: number | null; ok: false; error: { code: RpcErrorCode; message: string } };

/** Result of `read`: base64 bytes plus the file size at read time. */
export interface RpcReadResult { data: string; size: number }

/** Split a byte stream into complete lines; yields strings without the trailing newline. */
export async function* readLines(stream: ReadableStream<Uint8Array>, maxLine: number): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let buf = "";
  for await (const chunk of stream as unknown as AsyncIterable<Uint8Array>) {
    buf += decoder.decode(chunk, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).replace(/\r$/, "");
      buf = buf.slice(nl + 1);
      yield line;
    }
    if (buf.length > maxLine) throw new Error(`line longer than ${maxLine} bytes`);
  }
  buf += decoder.decode();
  if (buf.trim()) yield buf;
}
