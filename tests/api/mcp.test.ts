import { describe, expect, test } from "bun:test";
import { defaultRegistry } from "../../src/capabilities/index.ts";
import { buildTools, createMcpServer, flatToolName, runMcpStdio } from "../../src/server/mcp.ts";
import { FakeBridge, testConfig } from "./fake.ts";
import { buildFixture } from "./fixtures.ts";

const registry = defaultRegistry();
const server = (mode: "grouped" | "flat" = "grouped") => createMcpServer({ bridge: new FakeBridge(testConfig(), buildFixture()), registry, mode });
const call = async (s: ReturnType<typeof server>, name: string, args: Record<string, unknown>) => ((await s.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } })) as any).result;

describe("tool definitions", () => {
  test("grouped: one tool per group, view enum lists every capability", () => {
    const tools = buildTools(registry, "grouped").map((b) => b.tool);
    expect(tools.map((t) => t.name)).toEqual(["fb_system", "fb_character", "fb_inventory", "fb_quests", "fb_professions", "fb_instances", "fb_economy", "fb_activity", "fb_world", "fb_items", "fb_thirdparty", "fb_raw"]);
    const views = tools.flatMap((t) => ((t.inputSchema.properties as any).view.enum as string[]));
    expect(views.sort()).toEqual(registry.list().map((c) => c.name).sort());
    for (const t of tools) {
      for (const v of (t.inputSchema.properties as any).view.enum) expect(t.description).toContain(v);
      expect(t.inputSchema.required).toEqual(["view"]);
    }
  });
  test("flat: one tool per capability with valid names", () => {
    const tools = buildTools(registry, "flat").map((b) => b.tool);
    expect(tools.length).toBe(registry.list().length);
    for (const t of tools) expect(t.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
    expect(tools.find((t) => t.name === flatToolName("inventory.search"))!.inputSchema.required).toEqual(["q"]);
  });
});

describe("tools/call", () => {
  test("short and full view names, unused args ignored and reported", async () => {
    const s = server();
    const a = await call(s, "fb_quests", { view: "completed", id: 176, ready: true, title: "" });
    expect(a.isError).toBe(false);
    expect(a.structuredContent.data.has).toBe(true);
    expect(a.structuredContent.ignoredArguments).toEqual(["ready"]);
    const b = await call(s, "fb_quests", { view: "quests.completed", id: "176" });
    expect(b.structuredContent.data.has).toBe(true);
  });
  test("errors are isError results", async () => {
    const s = server();
    expect((await call(s, "fb_quests", { view: "nope" })).isError).toBe(true);
    const e = await call(s, "fb_character", { view: "profile", char: "nobody" });
    expect(e.isError).toBe(true);
    expect(e.structuredContent.error.code).toBe("no_character");
    const unknownTool = (await s.handle({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "zzz" } })) as any;
    expect(unknownTool.error.code).toBe(-32602);
  });
  test("flat mode call", async () => {
    const r = await call(server("flat"), "fb_inventory_search", { q: "亚麻布" });
    expect(r.structuredContent.data.totalCount).toBe(45);
  });
});

describe("protocol", () => {
  test("initialize negotiates version; ping; unknown method; invalid request", async () => {
    const s = server();
    const init = (await s.handle({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05" } })) as any;
    expect(init.result.protocolVersion).toBe("2024-11-05");
    expect(init.result.serverInfo.name).toBe("forever-bridge");
    const odd = (await s.handle({ jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } })) as any;
    expect(odd.result.protocolVersion).toBe("2025-06-18");
    expect(await s.handle({ jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(((await s.handle({ jsonrpc: "2.0", id: 3, method: "ping" })) as any).result).toEqual({});
    expect(((await s.handle({ jsonrpc: "2.0", id: 4, method: "resources/list" })) as any).error.code).toBe(-32601);
    expect(((await s.handle(42)) as any).error.code).toBe(-32600);
  });
  test("stdio framing: one JSON per line, parse errors answered", async () => {
    const s = server();
    const enc = new TextEncoder();
    const input = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode('{"jsonrpc":"2.0","id":1,"method":"ping"}\n{"jsonrpc":"2.0","method":"notifications/initialized"}\nnot json\n{"jsonrpc":"2.0","id"'));
        c.enqueue(enc.encode(':2,"method":"tools/list"}'));
        c.close();
      },
    });
    const out: string[] = [];
    await runMcpStdio(s, input, (l) => out.push(l));
    expect(out.every((l) => l.endsWith("\n") && !l.slice(0, -1).includes("\n"))).toBe(true);
    const msgs = out.map((l) => JSON.parse(l));
    expect(msgs.find((m) => m.id === 1).result).toEqual({});
    expect(msgs.find((m) => m.error?.code === -32700)).toBeDefined();
    expect(msgs.find((m) => m.id === 2).result.tools.length).toBe(12);
  });
});
