import { describe, expect, test } from "bun:test";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { LiveRunner } from "../../src/ingest/live-runner.ts";
import { LIMITS, LiveProcessor, parseLiveLine, Reassembler } from "../../src/ingest/live.ts";
import { LogTail, NUL_PATIENCE } from "../../src/ingest/live-tail.ts";
import { LocalSource } from "../../src/source/local.ts";
import { Store } from "../../src/store/db.ts";
import { FIXTURES, makeFakeWow } from "../helpers/fake-wow.ts";

const NL = String.fromCharCode(10);
const CRLF = String.fromCharCode(13, 10);
const GUID = "Player-6953-0000ABCD";
const env = (d: unknown, i = "a1b2c3d4e5f6") => JSON.stringify({ ck: GUID, i, v: 1, d });
const line = (session: string, seq: number, type: string, part: number, total: number, chunk: string) =>
  `12/27 16:10:00.123  [N][Lua] FBR1 ${session} ${seq} ${type} ${part}/${total} 1798310000 ${chunk}`;

function localSource(root: string) {
  return new LocalSource({ id: "local", wowRoot: root, processNames: [] }, async () => []);
}

describe("FBR1 line parsing and reassembly", () => {
  test("prefix tolerated, malformed rejected", () => {
    expect(parseLiveLine(line("0badf00d", 1, "h.money", 1, 1, "{}"))).toMatchObject({ session: "0badf00d", seq: 1, type: "h.money", part: 1, total: 1, chunk: "{}" });
    expect(parseLiveLine("FBR1 abc 1 hello 1/1 5 {}")).not.toBeNull();
    expect(parseLiveLine("FBRP0000")).toBeNull();
    expect(parseLiveLine("FBR1 abc 1 hello 2/1 5 {}")).toBeNull();
    expect(parseLiveLine("FBR1 abc x hello 1/1 5 {}")).toBeNull();
    expect(parseLiveLine("FBR1 abc 1 s.prof.炼金术 1/1 5 {}")).toMatchObject({ type: "s.prof.炼金术" });
  });

  test("out-of-order parts, replays ignored, expiry after 60 s", () => {
    let now = 0;
    const r = new Reassembler(() => now);
    const p = (seq: number, part: number, total: number, chunk: string) => r.push(parseLiveLine(line("s1", seq, "h.x", part, total, chunk))!);
    expect(p(1, 2, 2, "b")).toBeNull();
    expect(p(1, 1, 2, "a")).toMatchObject({ body: "ab" });
    expect(p(1, 1, 2, "a")).toBeNull(); // replay of a completed record
    expect(p(2, 1, 2, "x")).toBeNull();
    now += LIMITS.expireMs + 1;
    expect(p(2, 2, 2, "y")).toBeNull(); // first part expired, so this starts a new partial
    expect(r.dropped).toBe(1);
    // Conflicting duplicate part poisons the record.
    expect(p(3, 1, 2, "m")).toBeNull();
    expect(p(3, 1, 2, "DIFFERENT")).toBeNull();
    expect(p(3, 2, 2, "n")).toBeNull();
  });

  test("in-flight cap evicts oldest", () => {
    const r = new Reassembler(() => 0);
    for (let i = 0; i < LIMITS.maxInFlight + 5; i++) r.push(parseLiveLine(line("s", i, "h.x", 1, 2, "a"))!);
    expect(r.dropped).toBe(5);
  });
});

describe("LiveProcessor", () => {
  test("fixture log: hello, multi-part snapshot, event, beat", () => {
    const store = new Store(":memory:");
    const p = new LiveProcessor({ store, source: "local", account: "ACC" });
    const lines = readFileSync(join(FIXTURES, "General.log"), "utf8").split(CRLF);
    expect(p.process(lines)).toBe(4);
    expect(p.warnings).toEqual([]);
    expect(store.resolveCharacter()).toMatchObject({ key: GUID, name: "Testchar", level: 60, region: 5, lastSeen: 1798310120 });
    expect(store.snapshot(GUID, "player")).toMatchObject({ origin: "live", capturedAt: 1798310005, data: { zone: "暴风城" } });
    expect(store.events({ char: GUID }).rows[0]).toMatchObject({ stream: "money", seq: 5, origin: "live", install: "a1b2c3d4e5f6" });
  });

  test("live and saved events share the dedupe key", () => {
    const store = new Store(":memory:");
    store.putEvents([{ char: GUID, stream: "money", install: "a1b2c3d4e5f6", seq: 5, t: 1, origin: "saved", data: {} }]);
    const p = new LiveProcessor({ store, source: "local", account: "ACC" });
    p.process([line("s", 1, "h.money", 1, 1, env({ seq: 5, t: 1, delta: 1 }))]);
    expect(store.events({ char: GUID }).total).toBe(1);
    expect(store.events({ char: GUID }).rows[0]!.origin).toBe("saved");
  });

  test("bad envelopes become warnings", () => {
    const store = new Store(":memory:");
    const p = new LiveProcessor({ store, source: "local", account: "ACC" });
    p.process([line("s", 1, "h.money", 1, 1, "{not json"), line("s", 2, "h.money", 1, 1, JSON.stringify({ ck: "Nobody", v: 1, d: {} })), line("s", 3, "h.money", 1, 1, JSON.stringify({ ck: GUID, v: 1, d: { seq: 1, t: 1 } }))]);
    expect(p.warnings.length).toBe(3);
    expect(store.events({ char: GUID }).total).toBe(0);
  });
});

describe("LogTail and LiveRunner", () => {
  test("only complete lines; half line waits", async () => {
    const wow = makeFakeWow({ withAddon: false });
    writeFileSync(wow.log, "one" + CRLF + "tw");
    const tail = new LogTail(localSource(wow.root), "_forever_/Logs/General.log");
    expect((await tail.poll()).lines).toEqual(["one"]);
    expect((await tail.poll()).lines).toEqual([]);
    appendFileSync(wow.log, "o" + NL + "three" + NL);
    expect((await tail.poll()).lines).toEqual(["two", "three"]);
  });

  test("truncation and rewrite are detected via size and anchor", async () => {
    const wow = makeFakeWow({ withAddon: false });
    writeFileSync(wow.log, "a".repeat(300) + NL + "b" + NL);
    const tail = new LogTail(localSource(wow.root), "_forever_/Logs/General.log");
    expect((await tail.poll()).lines.length).toBe(2);
    writeFileSync(wow.log, "new" + NL);
    const r1 = await tail.poll();
    expect(r1).toMatchObject({ reset: true, lines: ["new"] });
    // Same length or longer but different content before the cursor: anchor mismatch.
    writeFileSync(wow.log, "NEW" + NL + "more" + NL);
    expect(await tail.poll()).toMatchObject({ reset: true, lines: ["NEW", "more"] });
  });

  test("NUL pre-allocation is waited for", async () => {
    const wow = makeFakeWow({ withAddon: false });
    writeFileSync(wow.log, Buffer.concat([Buffer.from("x" + NL), Buffer.alloc(10)]));
    const tail = new LogTail(localSource(wow.root), "_forever_/Logs/General.log");
    expect((await tail.poll()).lines).toEqual(["x"]);
    const r = await tail.poll();
    expect(r.lines).toEqual([]);
    expect(tail.offset).toBe(2);
  });

  test("zero-filled, fixed-size log written in place: never skip ahead of the text", async () => {
    // The Windows client creates General.log at its full size filled with NUL bytes and writes text over them;
    // the size never changes (seen 2026-12-27: 6,240,864 bytes). A long quiet spell must not jump the cursor
    // to the end of the zeros, or nothing written later is ever read.
    const wow = makeFakeWow({ withAddon: false });
    const size = 4096;
    const file = Buffer.alloc(size);
    file.write("first" + NL, 0);
    writeFileSync(wow.log, file);
    const tail = new LogTail(localSource(wow.root), "_forever_/Logs/General.log");
    expect((await tail.poll()).lines).toEqual(["first"]);
    for (let i = 0; i < 50; i++) expect((await tail.poll()).lines).toEqual([]);
    expect(tail.offset).toBe(6);
    file.write("second" + NL + "third" + NL, 6);
    writeFileSync(wow.log, file);
    expect((await tail.poll()).lines).toEqual(["second", "third"]);
    expect(tail.offset).toBe(19);
  });

  test("a new client run written over the old file from byte 0, same size, is detected by the head", async () => {
    // Seen 2026-12-27 on gamepc: after a restart the client writes the new run from offset 0 over the old log,
    // zeroes part of the old text and leaves the end of the old run (and the file size) as it was.
    const wow = makeFakeWow({ withAddon: false });
    const ts = (s: string) => `12/27 21:2${s}.000  [N][Lua] `;
    const old = Buffer.from(ts("0:00") + "old one" + NL + ts("0:01") + "old two" + NL + "x".repeat(1000) + NL);
    writeFileSync(wow.log, old);
    const tail = new LogTail(localSource(wow.root), "_forever_/Logs/General.log");
    expect((await tail.poll()).lines.length).toBe(3);
    const rewritten = Buffer.from(old);
    const fresh = Buffer.from(ts("4:02") + "new one" + NL);
    fresh.copy(rewritten, 0);
    // The last 256 bytes before the cursor are left untouched, so only the head shows the rewrite.
    rewritten.fill(0, fresh.length, old.length - 400);
    writeFileSync(wow.log, rewritten);
    const r = await tail.poll();
    expect(r.reset).toBe(true);
    expect(r.lines).toEqual([ts("4:02") + "new one"]);
  });

  test("bytes before the cursor change within one run: no re-read once the head is known", async () => {
    const wow = makeFakeWow({ withAddon: false });
    const first = "12/27 21:24:02.371  [N][BleepTokenManager] Constructing BLEEP token manager" + NL;
    const hole = Buffer.alloc(300);
    writeFileSync(wow.log, Buffer.concat([Buffer.from(first), hole, Buffer.from("after" + NL)]));
    const tail = new LogTail(localSource(wow.root), "_forever_/Logs/General.log");
    expect((await tail.poll()).lines.length).toBe(1);
    for (let i = 0; i < NUL_PATIENCE + 2; i++) await tail.poll();
    // The hole is filled later; the client did not restart.
    const filled = Buffer.concat([Buffer.from(first), Buffer.from("x".repeat(299) + NL), Buffer.from("after" + NL + "next" + NL)]);
    writeFileSync(wow.log, filled);
    const r = await tail.poll();
    expect(r.reset).toBe(false);
    expect(r.lines).toEqual(["next"]);
  });

  test("a saved cursor that sits after unwritten zeros starts over", async () => {
    const wow = makeFakeWow({ withAddon: false });
    const file = Buffer.alloc(1024);
    file.write("one" + NL + "two" + NL, 0);
    writeFileSync(wow.log, file);
    const stuck = new LogTail(localSource(wow.root), "_forever_/Logs/General.log", { offset: 1024, anchor: new Uint8Array(256) });
    expect(await stuck.poll()).toMatchObject({ reset: true, lines: ["one", "two"] });
  });

  test("a run of NUL bytes inside written text is stepped over", async () => {
    const wow = makeFakeWow({ withAddon: false });
    writeFileSync(wow.log, Buffer.concat([Buffer.from("a" + NL), Buffer.alloc(8), Buffer.from("b" + NL)]));
    const tail = new LogTail(localSource(wow.root), "_forever_/Logs/General.log");
    const got: string[] = [];
    for (let i = 0; i < 30 && !got.includes("b"); i++) got.push(...(await tail.poll()).lines);
    expect(got).toEqual(["a", "b"]);
  });

  test("runner persists the cursor and resumes without duplicates", async () => {
    const wow = makeFakeWow({ withAddon: false, withLog: true });
    const store = new Store(":memory:");
    const src = localSource(wow.root);
    const r1 = new LiveRunner(store, src, "_forever_", "ACC");
    expect((await r1.poll()).records).toBe(4);
    const cur = store.getCursor("local", "_forever_/Logs/General.log")!;
    expect(cur.offset).toBe(readFileSync(wow.log).length);
    expect(cur.session).toBe("0badf00d");
    appendFileSync(wow.log, line("0badf00d", 9, "h.money", 1, 1, env({ seq: 6, t: 1798310200, delta: 1 })) + CRLF);
    const r2 = new LiveRunner(store, src, "_forever_", "ACC");
    expect((await r2.poll()).records).toBe(1);
    expect(store.events({ char: GUID }).total).toBe(2);
  });
});
