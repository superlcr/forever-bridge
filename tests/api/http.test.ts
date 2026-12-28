import { afterEach, describe, expect, test } from "bun:test";
import { defaultRegistry } from "../../src/capabilities/index.ts";
import { isLoopback, startHttpServer, tokenPolicy, type RunningHttp } from "../../src/server/http.ts";
import { PROTOCOL_VERSION } from "../../src/server/mcp.ts";
import { FakeBridge, testConfig } from "./fake.ts";
import { buildFixture } from "./fixtures.ts";

const registry = defaultRegistry();
let running: RunningHttp | null = null;
afterEach(async () => { await running?.stop(); running = null; });

function start(opts: { token?: string | null; host?: string; cors?: string | null; heartbeatMs?: number } = {}) {
  const bridge = new FakeBridge(testConfig(), buildFixture());
  running = startHttpServer({ bridge, registry, host: opts.host ?? "127.0.0.1", port: 0, token: opts.token ?? null, corsOrigin: opts.cors ?? null, heartbeatMs: opts.heartbeatMs });
  return { bridge, url: running.url };
}

describe("http routes", () => {
  test("catalog", async () => {
    const { url } = start();
    const r = await fetch(`${url}/v1`);
    expect(r.status).toBe(200);
    const body = await r.json() as any;
    expect(body.capabilities.length).toBe(registry.list().length);
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
  });
  test("GET with query params calls ensureFresh and coerces", async () => {
    const { url, bridge } = start();
    const r = await fetch(`${url}/v1/inventory.all?limit=2&containers=bags&containers=bank`);
    expect(r.status).toBe(200);
    const env = await r.json() as any;
    expect(env).toMatchObject({ ok: true, capability: "inventory.all", page: { limit: 2 } });
    expect(bridge.ensureFreshCalls).toBe(1);
  });
  test("POST JSON body", async () => {
    const { url } = start();
    const r = await fetch(`${url}/v1/quests.completed`, { method: "POST", body: JSON.stringify({ id: 176 }), headers: { "content-type": "application/json" } });
    expect((await r.json() as any).data.has).toBe(true);
  });
  test("error statuses", async () => {
    const { url } = start();
    expect((await fetch(`${url}/v1/nope.nope`)).status).toBe(404);
    expect((await fetch(`${url}/v1/character.profile?char=nobody`)).status).toBe(404);
    expect((await fetch(`${url}/v1/inventory.all?limit=abc`)).status).toBe(400);
    expect((await fetch(`${url}/v1/character.profile`, { method: "POST", body: "{bad" })).status).toBe(400);
    expect((await fetch(`${url}/v1/character.profile`, { method: "POST", body: "[1]" })).status).toBe(400);
    expect((await fetch(`${url}/v1/character.profile`, { method: "DELETE" })).status).toBe(405);
    expect((await fetch(`${url}/elsewhere`)).status).toBe(404);
  });
  test("CORS only when configured", async () => {
    const { url } = start({ cors: "http://localhost:3000" });
    const r = await fetch(`${url}/v1`, { method: "OPTIONS" });
    expect(r.status).toBe(204);
    expect(r.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
  });
});

describe("token", () => {
  test("policy", () => {
    expect(isLoopback("127.0.0.1")).toBe(true);
    expect(isLoopback("::1")).toBe(true);
    expect(isLoopback("localhost")).toBe(true);
    expect(isLoopback("0.0.0.0")).toBe(false);
    expect(() => tokenPolicy("0.0.0.0", null)).toThrow();
    expect(tokenPolicy("0.0.0.0", "s3cret").required).toBe(true);
    expect(tokenPolicy("127.0.0.1", null).required).toBe(false);
  });
  test("enforced on every route when configured", async () => {
    const { url } = start({ token: "s3cret" });
    for (const path of ["/v1", "/v1/system.status", "/v1/events", "/mcp"]) {
      const r = await fetch(`${url}${path}`, { method: path === "/mcp" ? "POST" : "GET" });
      expect(r.status, path).toBe(401);
    }
    expect((await fetch(`${url}/v1`, { headers: { authorization: "Bearer wrong!" } })).status).toBe(401);
    expect((await fetch(`${url}/v1`, { headers: { authorization: "Bearer s3cret" } })).status).toBe(200);
  });
  test("non-loopback without token refuses to start", () => {
    expect(() => start({ host: "0.0.0.0" })).toThrow(/令牌/);
  });
});

describe("SSE", () => {
  test("hello, bridge events and heartbeat; unsubscribes on close", async () => {
    const { url, bridge } = start({ heartbeatMs: 50 });
    const ac = new AbortController();
    const r = await fetch(`${url}/v1/events`, { signal: ac.signal });
    expect(r.headers.get("content-type")).toContain("text/event-stream");
    const reader = r.body!.getReader();
    const dec = new TextDecoder();
    let text = "";
    const until = async (pred: () => boolean) => {
      while (!pred()) { const { value, done } = await reader.read(); if (done) break; text += dec.decode(value); }
    };
    await until(() => text.includes("event: hello"));
    expect(bridge.subscribers()).toBe(1);
    bridge.emit({ type: "snapshot", char: "c", kind: "bags", changedAt: 1, origin: "live" });
    await until(() => text.includes("event: snapshot"));
    expect(text).toContain('"kind":"bags"');
    await until(() => text.includes(": ping"));
    ac.abort();
    await reader.cancel().catch(() => {});
    for (let i = 0; i < 50 && bridge.subscribers() > 0; i++) await Bun.sleep(10);
    expect(bridge.subscribers()).toBe(0);
  });
});

describe("MCP over HTTP", () => {
  const rpc = (url: string, body: unknown) => fetch(`${url}/mcp`, { method: "POST", body: JSON.stringify(body), headers: { "content-type": "application/json", accept: "application/json, text/event-stream" } });
  test("initialize, notification, tools/list, tools/call", async () => {
    const { url } = start();
    const init = await (await rpc(url, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "t", version: "1" } } })).json() as any;
    expect(init.result.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(init.result.capabilities.tools).toBeDefined();
    const note = await rpc(url, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(note.status).toBe(202);
    const list = await (await rpc(url, { jsonrpc: "2.0", id: 2, method: "tools/list" })).json() as any;
    expect(list.result.tools.map((t: any) => t.name)).toContain("fb_inventory");
    const call = await (await rpc(url, { jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "fb_inventory", arguments: { view: "wealth" } } })).json() as any;
    expect(call.result.isError).toBe(false);
    expect(call.result.structuredContent.data.total.copper).toBe(221000);
    expect(JSON.parse(call.result.content[0].text).ok).toBe(true);
  });
  test("batch and parse errors", async () => {
    const { url } = start();
    const batch = await (await rpc(url, [{ jsonrpc: "2.0", id: 1, method: "ping" }, { jsonrpc: "2.0", id: 2, method: "nope" }])).json() as any;
    expect(batch[0].result).toEqual({});
    expect(batch[1].error.code).toBe(-32601);
    const bad = await fetch(`${url}/mcp`, { method: "POST", body: "{" });
    expect((await bad.json() as any).error.code).toBe(-32700);
    expect((await fetch(`${url}/mcp`)).status).toBe(405);
  });
});
