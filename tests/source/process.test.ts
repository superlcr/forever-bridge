import { describe, expect, test } from "bun:test";
import { checkGameRunning, listProcessNames, matchGameProcesses, parsePsComm, parseTasklistCsv } from "../../src/source/process.ts";

describe("game process detection", () => {
  test("tasklist CSV", () => {
    const out = ["\"System Idle Process\",\"0\",\"Services\",\"0\",\"8 K\"", "\"Wow.exe\",\"1234\",\"Console\",\"1\",\"2,000,000 K\"", ""].join(String.fromCharCode(13, 10));
    expect(parseTasklistCsv(out)).toEqual(["System Idle Process", "Wow.exe"]);
  });

  test("ps comm with full paths", () => {
    const names = parsePsComm("/Applications/World of Warcraft/_classic_/World of Warcraft Classic.app/Contents/MacOS/World of Warcraft Classic\nbash\n");
    expect(names).toContain("World of Warcraft Classic");
    expect(names).toContain("bash");
  });

  test("match is exact and case-insensitive", () => {
    expect(matchGameProcesses(["wow.exe", "WowVoiceProxy.exe", "notWow.exe"], ["Wow.exe"])).toEqual(["wow.exe"]);
  });

  test("failure counts as running", async () => {
    const g = await checkGameRunning(["Wow.exe"], async () => { throw new Error("no tasklist"); });
    expect(g.running).toBe(true);
    expect(g.error).toContain("no tasklist");
  });

  test("not running", async () => {
    const g = await checkGameRunning(["Wow.exe"], async () => ["explorer.exe"]);
    expect(g).toMatchObject({ running: false, names: [] });
  });

  test("real process list on this machine works", async () => {
    const names = await listProcessNames();
    expect(names.length).toBeGreaterThan(0);
  });
});
