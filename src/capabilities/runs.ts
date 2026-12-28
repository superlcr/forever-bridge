// Pairs instance enter/leave events into runs and attaches encounters, loot, money and XP inside each run.
import type { EventRow } from "../core/types.ts";
import { num, str } from "./helpers.ts";

export interface Run {
  instanceID: number | null; name: string | null; type: string | null; diff: number | null; diffName: string | null; maxPlayers: number | null;
  start: number; end: number | null;
  /** "leave": closed by a leave event; "next_enter": a new enter without leave; "logout": closed by session end; "open": still inside. */
  endedBy: "leave" | "next_enter" | "logout" | "open";
  encounters: EventRow[]; loot: EventRow[]; money: EventRow[]; xp: EventRow[]; deaths: EventRow[];
}

/** Same instance and difficulty: re-entering after a leave (e.g. corpse run) within this gap continues the run. */
export const REENTER_GAP_SECONDS = 15 * 60;

export function pairRuns(instanceEvents: EventRow[], sessionEvents: EventRow[]): Run[] {
  const ordered = [...instanceEvents].sort((a, b) => a.t - b.t || a.seq - b.seq);
  const logouts = sessionEvents.filter((e) => e.data.ev === "logout").map((e) => e.t).sort((a, b) => a - b);
  const runs: Run[] = [];
  let open: Run | null = null;
  const sameInstance = (r: Run, e: EventRow) => r.instanceID === num(e.data.instanceID) && r.diff === num(e.data.diff) && r.name === str(e.data.name);
  for (const e of ordered) {
    if (open && open.end === null) {
      const logout = logouts.find((t) => t > open!.start && t < e.t);
      if (logout !== undefined) { open.end = logout; open.endedBy = "logout"; }
    }
    if (e.data.ev === "enter") {
      if (open && open.end === null) {
        if (sameInstance(open, e)) continue; // duplicate enter (reload inside the instance)
        open.end = e.t; open.endedBy = "next_enter";
      }
      const last = runs[runs.length - 1];
      if (last && last.endedBy === "leave" && last.end !== null && e.t - last.end <= REENTER_GAP_SECONDS && sameInstance(last, e)) {
        last.end = null; last.endedBy = "open"; open = last;
        continue;
      }
      open = {
        instanceID: num(e.data.instanceID), name: str(e.data.name), type: str(e.data.type), diff: num(e.data.diff),
        diffName: str(e.data.diffName), maxPlayers: num(e.data.maxPlayers), start: e.t, end: null, endedBy: "open",
        encounters: [], loot: [], money: [], xp: [], deaths: [],
      };
      runs.push(open);
    } else if (e.data.ev === "leave" && open && open.end === null) {
      open.end = e.t; open.endedBy = "leave";
    }
  }
  if (open && open.end === null) {
    const logout = logouts.find((t) => t > open!.start);
    if (logout !== undefined) { open.end = logout; open.endedBy = "logout"; }
  }
  return runs;
}

/** Attach events whose time falls inside [start, end] (end = now for open runs). Input lists must be ascending. */
export function attachToRuns(runs: Run[], streams: Record<"encounter" | "loot" | "money" | "xp" | "death", EventRow[]>, now: number): void {
  for (const run of runs) {
    const end = run.end ?? now;
    const inside = (e: EventRow) => e.t >= run.start && e.t <= end;
    run.encounters = streams.encounter.filter(inside);
    run.loot = streams.loot.filter(inside);
    run.money = streams.money.filter(inside);
    run.xp = streams.xp.filter(inside);
    run.deaths = streams.death.filter(inside);
  }
}

export function sumField(rows: EventRow[], field: string, filter?: (v: number) => boolean): number {
  let total = 0;
  for (const r of rows) { const v = num(r.data[field]); if (v !== null && (!filter || filter(v))) total += v; }
  return total;
}
