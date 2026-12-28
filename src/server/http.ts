// HTTP interface: /v1 catalog, /v1/<capability>, /v1/events (SSE), /mcp (MCP over HTTP, JSON responses).
import { timingSafeEqual } from "node:crypto";
import type { Bridge, BridgeEvent, Envelope, ErrorCode, ErrorEnvelope } from "../core/types.ts";
import { iso } from "../capabilities/envelope.ts";
import { describeCapability, runCapability, type Registry } from "../capabilities/registry.ts";
import { VERSION } from "../util/version.ts";
import { createMcpServer, rpcError, type McpServer } from "./mcp.ts";

export const MAX_BODY_BYTES = 1024 * 1024;

export interface HttpOptions {
  bridge: Bridge;
  registry: Registry;
  host: string;
  port: number;
  token: string | null;
  /** Allowed CORS origin; null = no CORS headers (default). */
  corsOrigin?: string | null;
  heartbeatMs?: number;
  log?: (msg: string) => void;
}

const STATUS: Record<ErrorCode, number> = {
  bad_params: 400, unknown_capability: 404, no_character: 404, no_data: 404,
  source_unavailable: 503, game_running: 409, internal: 500,
};

export function isLoopback(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  return h === "localhost" || h === "::1" || /^127\.\d+\.\d+\.\d+$/.test(h);
}

/** Token is required when one is configured or the server listens beyond loopback. */
export function tokenPolicy(host: string, token: string | null): { required: boolean; token: string | null } {
  if (!isLoopback(host) && !token) throw new Error(`监听非回环地址 ${host} 时必须配置令牌（--token 或 http.token）/ a token is required when binding beyond loopback`);
  return { required: !!token, token };
}

function tokenMatches(req: Request, token: string): boolean {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  if (!m) return false;
  const a = Buffer.from(m[1]!);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface HttpHandler {
  fetch(req: Request, server?: { timeout(req: Request, seconds: number): void }): Promise<Response>;
  /** Number of open SSE streams (tests, status). */
  sseClients(): number;
  close(): void;
}

export function createHttpHandler(opts: HttpOptions): HttpHandler {
  const policy = tokenPolicy(opts.host, opts.token);
  const mcp: McpServer = createMcpServer({ bridge: opts.bridge, registry: opts.registry, log: opts.log });
  const heartbeatMs = opts.heartbeatMs ?? 15000;
  const closers = new Set<() => void>();
  const deps = { bridge: opts.bridge, registry: opts.registry };

  const headers = (extra: Record<string, string> = {}): Record<string, string> => {
    const h: Record<string, string> = { "cache-control": "no-store", "x-content-type-options": "nosniff", ...extra };
    if (opts.corsOrigin) {
      h["access-control-allow-origin"] = opts.corsOrigin;
      h["access-control-allow-headers"] = "authorization, content-type, mcp-protocol-version, mcp-session-id";
      h["access-control-allow-methods"] = "GET, POST, OPTIONS";
      h.vary = "origin";
    }
    return h;
  };
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: headers({ "content-type": "application/json; charset=utf-8" }) });
  const fail = (status: number, capability: string, code: ErrorCode, message: string) => json({ ok: false, capability, error: { code, message } } satisfies ErrorEnvelope, status);
  const envResponse = (env: Envelope | ErrorEnvelope) => json(env, env.ok ? 200 : STATUS[env.error.code] ?? 500);

  async function readJson(req: Request): Promise<{ ok: true; value: unknown } | { ok: false; message: string }> {
    const len = Number(req.headers.get("content-length") ?? "0");
    if (len > MAX_BODY_BYTES) return { ok: false, message: "请求体过大 / body too large" };
    const text = await req.text();
    if (Buffer.byteLength(text) > MAX_BODY_BYTES) return { ok: false, message: "请求体过大 / body too large" };
    if (!text.trim()) return { ok: true, value: {} };
    try { return { ok: true, value: JSON.parse(text) }; } catch { return { ok: false, message: "请求体不是有效 JSON / invalid JSON body" }; }
  }

  function sse(req: Request): Response {
    const enc = new TextEncoder();
    let cleanup = () => {};
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const send = (text: string) => { try { controller.enqueue(enc.encode(text)); } catch { cleanup(); } };
        send(`retry: 5000\n\n`);
        send(`event: hello\ndata: ${JSON.stringify({ version: VERSION, at: iso(Date.now() / 1000) })}\n\n`);
        const unsubscribe = opts.bridge.subscribe((e: BridgeEvent) => send(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
        const beat = setInterval(() => send(`: ping ${iso(Date.now() / 1000)}\n\n`), heartbeatMs);
        let done = false;
        cleanup = () => {
          if (done) return;
          done = true;
          clearInterval(beat);
          unsubscribe();
          closers.delete(cleanup);
          try { controller.close(); } catch { /* already closed */ }
        };
        closers.add(cleanup);
        req.signal.addEventListener("abort", () => cleanup());
      },
      cancel() { cleanup(); },
    });
    return new Response(stream, { headers: headers({ "content-type": "text/event-stream; charset=utf-8", connection: "keep-alive" }) });
  }

  async function handleMcp(req: Request): Promise<Response> {
    if (req.method !== "POST") return new Response(null, { status: 405, headers: headers({ allow: "POST" }) });
    const body = await readJson(req);
    if (!body.ok) return json(rpcError(null, -32700, body.message), 400);
    const res = await mcp.handle(body.value);
    if (res === null) return new Response(null, { status: 202, headers: headers() });
    return json(res);
  }

  function queryParams(url: URL): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of new Set(url.searchParams.keys())) {
      const all = url.searchParams.getAll(key);
      out[key] = all.length > 1 ? all.join(",") : all[0];
    }
    return out;
  }

  return {
    sseClients: () => closers.size,
    close() { for (const c of [...closers]) c(); },
    async fetch(req, server) {
      const url = new URL(req.url);
      const path = url.pathname.replace(/\/+$/, "") || "/";
      if (req.method === "OPTIONS") return new Response(null, { status: opts.corsOrigin ? 204 : 405, headers: headers() });
      if (policy.required && !tokenMatches(req, policy.token!)) {
        return new Response(JSON.stringify({ ok: false, capability: "", error: { code: "bad_params", message: "需要有效的 Bearer 令牌 / valid bearer token required" } }), {
          status: 401, headers: headers({ "content-type": "application/json; charset=utf-8", "www-authenticate": "Bearer" }),
        });
      }
      try {
        if (path === "/mcp") return await handleMcp(req);
        if (path === "/v1" && req.method === "GET") {
          return json({ ok: true, version: VERSION, capabilities: opts.registry.list().map((c) => describeCapability(opts.registry, c)) });
        }
        if (path === "/v1/events" && req.method === "GET") {
          server?.timeout(req, 0);
          return sse(req);
        }
        const m = /^\/v1\/([A-Za-z0-9_.]+)$/.exec(path);
        if (m) {
          const name = m[1]!;
          if (req.method === "GET") return envResponse(await runCapability(deps, name, queryParams(url), { coerce: true }));
          if (req.method === "POST") {
            const body = await readJson(req);
            if (!body.ok) return fail(400, name, "bad_params", body.message);
            if (!body.value || typeof body.value !== "object" || Array.isArray(body.value)) return fail(400, name, "bad_params", "请求体必须是 JSON 对象 / body must be a JSON object");
            return envResponse(await runCapability(deps, name, body.value as Record<string, unknown>, { coerce: true }));
          }
          return new Response(null, { status: 405, headers: headers({ allow: "GET, POST" }) });
        }
        return fail(404, "", "unknown_capability", `没有这个路径 / no route: ${path}`);
      } catch (e) {
        opts.log?.(`http error: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
        return fail(500, "", "internal", "内部错误 / internal error");
      }
    },
  };
}

export interface RunningHttp { url: string; port: number; stop(): Promise<void>; handler: HttpHandler }

export function startHttpServer(opts: HttpOptions): RunningHttp {
  const handler = createHttpHandler(opts);
  const server = Bun.serve({
    hostname: opts.host,
    port: opts.port,
    idleTimeout: 60,
    fetch: (req, srv) => handler.fetch(req, srv),
  });
  const host = opts.host.includes(":") ? `[${opts.host}]` : opts.host;
  const port = server.port ?? opts.port;
  return {
    url: `http://${host}:${port}`,
    port,
    handler,
    async stop() { handler.close(); await server.stop(true); },
  };
}
