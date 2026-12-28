// Session derivation fixes found in the 2026-12-27 trial run on the real client.
import { expect, test } from "bun:test";
import type { EventRow } from "../../src/core/types.ts";
import { deriveSessions } from "../../src/capabilities/sessions.ts";

const row = (seq: number, t: number, data: Record<string, unknown>): EventRow =>
  ({ char: "c", stream: "session", install: "i", seq, t, origin: "live", data });

test("a logout row with money 0 (addon 1.0.0 bug) keeps the amount seen before", () => {
  const [s] = deriveSessions([
    row(1, 1000, { ev: "login", money: 6099110, level: 60 }),
    row(2, 1500, { ev: "reload", money: 6384176, level: 60 }),
    row(3, 2000, { ev: "logout", money: 0, level: 60 }),
  ], []);
  expect(s).toMatchObject({ endedBy: "logout", startMoney: 6099110, endMoney: 6384176 });
});

test("a real drop to 0 from 0 stays 0", () => {
  const [s] = deriveSessions([row(1, 1000, { ev: "login", money: 0 }), row(2, 2000, { ev: "logout", money: 0 })], []);
  expect(s!.endMoney).toBe(0);
});
