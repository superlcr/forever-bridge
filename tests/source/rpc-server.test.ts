import { describe, expect, test } from "bun:test";
import { symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { handleLine, runRpcServer } from "../../src/source/rpc-server.ts";
import { MAX_READ } from "../../src/source/fs-ops.ts";
import { makeFakeWow, tempDir } from "../helpers/fake-wow.ts";

const lister = async () => ["bash"];

describe("rpc server", () => {
  const wow = makeFakeWow();
  const call = async (op: string, args: Record<string, unknown> = {}) => handleLine(wow.root, JSON.stringify({ id: 1, op, args }), { processLister: lister });

  test("hello, gameRunning, list, stat, read", async () => {
    const hello = await call("hello");
    expect(hello).toMatchObject({ ok: true, result: { flavors: ["_forever_"], maxRead: MAX_READ } });
    expect(await call("gameRunning", { processNames: ["Wow.exe"] })).toMatchObject({ ok: true, result: { running: false } });
    const list = await call("list", { path: "_forever_/WTF/Account" });
    expect(list.ok && (list.result as Array<{ name: string }>).map((e) => e.name)).toEqual(["12345678#1", "SavedVariables"]);
    const rel = "_forever_/WTF/Account/12345678#1/SavedVariables/ForeverBridge.lua";
    const st = await call("stat", { path: rel });
    expect(st.ok && (st.result as { size: number }).size).toBeGreaterThan(100);
    const rd = await call("read", { path: rel, offset: 3, length: 10 });
    const bytes = Buffer.from((rd as { result: { data: string } }).result.data, "base64");
    expect(bytes.toString()).toBe("Minimal Fo");
    expect(await call("stat", { path: "_forever_/nope.lua" })).toMatchObject({ ok: true, result: null });
    expect(await call("read", { path: "_forever_/nope.lua" })).toMatchObject({ ok: false, error: { code: "not_found" } });
  });

  test("path containment", async () => {
    for (const path of ["/etc/passwd", "../x", "_forever_/../../x", "C:/Windows/win.ini", "_forever_\\WTF"]) {
      const r = await call("read", { path });
      expect(r.ok).toBe(false);
      expect(["bad_path", "outside_root"]).toContain((r as { error: { code: string } }).error.code);
    }
    // A symlink inside the root that points outside it.
    const outside = tempDir("fb-outside-");
    writeFileSync(join(outside, "secret.txt"), "secret");
    symlinkSync(outside, join(wow.root, "escape"));
    expect(await call("read", { path: "escape/secret.txt" })).toMatchObject({ ok: false, error: { code: "outside_root" } });
    expect(await call("stat", { path: "escape/secret.txt" })).toMatchObject({ ok: false, error: { code: "outside_root" } });
    const list = await call("list", { path: "" });
    expect((list as { result: Array<{ name: string }> }).result.map((e) => e.name)).not.toContain("escape");
  });

  test("bad requests", async () => {
    expect(await handleLine(wow.root, "not json")).toMatchObject({ ok: false, id: null, error: { code: "bad_request" } });
    expect(await handleLine(wow.root, JSON.stringify({ id: "x", op: "hello" }))).toMatchObject({ ok: false });
    expect(await handleLine(wow.root, JSON.stringify({ id: 2, op: "write" }))).toMatchObject({ id: 2, ok: false, error: { code: "bad_request" } });
  });

  test("JSON lines over streams", async () => {
    const enc = new TextEncoder();
    const stdin = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(enc.encode(JSON.stringify({ id: 1, op: "hello" }) + String.fromCharCode(10) + "{\"id\":2,"));
        c.enqueue(enc.encode("\"op\":\"stat\",\"args\":{\"path\":\"x\"}}" + String.fromCharCode(13, 10)));
        c.close();
      },
    });
    let out = "";
    await runRpcServer(wow.root, stdin, { write: (s: string) => (out += s) });
    const lines = out.trim().split(String.fromCharCode(10)).map((l) => JSON.parse(l));
    expect(lines.map((l) => [l.id, l.ok])).toEqual([[1, true], [2, true]]);
  });
});
