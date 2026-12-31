// Derives play sessions from the session stream and computes XP/gold rates per session, zone and level.
import type { EventRow } from "../core/types.ts";
import { num, str } from "./helpers.ts";

export const MIN_RATE_SECONDS = 10 * 60;
export const LOW_CONFIDENCE_SECONDS = 30 * 60;
/** Money contexts that are transfers, not earnings: mail (alts; auction proceeds also arrive by mail) and player trades. */
export const NON_EARNING_CTX: ReadonlySet<string> = new Set(["mail", "trade"]);

export interface Session {
  start: number; end: number;
  startedBy: "login" | "reload" | "activity";
  /** logout: closed by a logout row; estimated: next login without logout, end = last activity; open: newest session. */
  endedBy: "logout" | "estimated" | "open";
  reloads: number;
  startLevel: number | null; endLevel: number | null;
  startMoney: number | null; endMoney: number | null;
  zone: string | null;
  logoutZone?: string | null;
}

/** activity = timestamps of every event of the character, ascending (used to estimate missing logouts). */
export function deriveSessions(sessionRows: EventRow[], activity: number[]): Session[] {
  const rows = [...sessionRows].sort((a, b) => a.t - b.t || a.seq - b.seq);
  const sessions: Session[] = [];
  let open: Session | null = null;
  const lastActivity = (from: number, to: number) => {
    let best = from;
    for (const t of activity) { if (t > to) break; if (t >= from) best = t; }
    return best;
  };
  const begin = (e: EventRow, by: Session["startedBy"]): Session => ({
    start: e.t, end: e.t, startedBy: by, endedBy: "open", reloads: 0,
    startLevel: num(e.data.level), endLevel: num(e.data.level), startMoney: num(e.data.money), endMoney: num(e.data.money), zone: str(e.data.zone),
  });
  for (let e of rows) {
    const ev = e.data.ev;
    if (ev === "login") {
      if (open) { open.end = lastActivity(open.start, e.t - 1); open.endedBy = "estimated"; }
      open = begin(e, "login");
      sessions.push(open);
    } else if (ev === "reload") {
      if (!open) { open = begin(e, "reload"); sessions.push(open); }
      else open.reloads++;
      update(open, e);
    } else if (ev === "logout") {
      if (!open) continue; // logout of a session whose start was overwritten in the ring buffer
      // Addon 1.0.0 wrote money = 0 on logout because the client answers GetMoney with 0 then; a drop to
      // exactly 0 with no money row explaining it is that bug, so the amount seen before is kept.
      if (num(e.data.money) === 0 && (open.endMoney ?? 0) > 0) e = { ...e, data: { ...e.data, money: open.endMoney } };
      update(open, e);
      open.logoutZone = str(e.data.zone);
      open.end = e.t; open.endedBy = "logout";
      open = null;
    }
  }
  if (open) { open.end = Math.max(open.end, lastActivity(open.start, Number.POSITIVE_INFINITY)); open.endedBy = "open"; }
  return sessions;
}

function update(s: Session, e: EventRow): void {
  s.end = Math.max(s.end, e.t);
  s.endLevel = num(e.data.level) ?? s.endLevel;
  s.endMoney = num(e.data.money) ?? s.endMoney;
}

export interface Bucket { key: string; seconds: number; xp: number; income: number; net: number; sessions: number }

export function emptyBucket(key: string): Bucket { return { key, seconds: 0, xp: 0, income: 0, net: 0, sessions: 0 }; }

function addMoney(b: Bucket, e: EventRow): void {
  const d = num(e.data.delta);
  if (d === null) return;
  if (NON_EARNING_CTX.has(str(e.data.ctx) ?? "")) return;
  b.net += d;
  if (d > 0) b.income += d;
}

/** Level at time t from level-up rows (ascending); fallback when no row helps. */
export function levelAt(levelRows: EventRow[], t: number, fallback: number | null): number | null {
  let lvl: number | null = null;
  for (const r of levelRows) { if (r.t > t) { if (lvl === null) { const n = num(r.data.level); lvl = n !== null ? n - 1 : null; } break; } lvl = num(r.data.level); }
  return lvl ?? fallback;
}

export interface Streams { xp: EventRow[]; money: EventRow[]; zone: EventRow[]; level: EventRow[] }

export function inWindow(rows: EventRow[], start: number, end: number): EventRow[] {
  return rows.filter((r) => r.t >= start && r.t <= end);
}

export function sessionBucket(s: Session, st: Streams): Bucket {
  const b = emptyBucket(String(s.start));
  b.seconds = s.end - s.start;
  b.sessions = 1;
  for (const e of inWindow(st.xp, s.start, s.end)) b.xp += num(e.data.delta) ?? 0;
  for (const e of inWindow(st.money, s.start, s.end)) addMoney(b, e);
  return b;
}

/** Split each session into zone segments and level segments; attribute XP and money by event time. */
export function splitBuckets(sessions: Session[], st: Streams): { zones: Map<string, Bucket>; levels: Map<string, Bucket> } {
  const zones = new Map<string, Bucket>();
  const levels = new Map<string, Bucket>();
  const get = (m: Map<string, Bucket>, k: string) => { let b = m.get(k); if (!b) { b = emptyBucket(k); m.set(k, b); } return b; };
  for (const s of sessions) {
    // zone segments
    const zoneRows = inWindow(st.zone, s.start, s.end);
    const marks: Array<{ t: number; zone: string }> = [{ t: s.start, zone: s.zone ?? "?" }];
    for (const z of zoneRows) marks.push({ t: z.t, zone: str(z.data.zone) ?? "?" });
    const seenZone = new Set<string>();
    for (let i = 0; i < marks.length; i++) {
      const from = marks[i]!.t;
      const to = marks[i + 1]?.t ?? s.end;
      const b = get(zones, marks[i]!.zone);
      b.seconds += Math.max(0, to - from);
      if (!seenZone.has(b.key)) { b.sessions++; seenZone.add(b.key); }
    }
    // level segments
    const ups = inWindow(st.level, s.start, s.end);
    const cuts: Array<{ t: number; level: number | null }> = [{ t: s.start, level: levelAt(st.level, s.start, s.startLevel) }];
    for (const u of ups) cuts.push({ t: u.t, level: num(u.data.level) });
    const seenLevel = new Set<string>();
    for (let i = 0; i < cuts.length; i++) {
      const to = cuts[i + 1]?.t ?? s.end;
      const b = get(levels, String(cuts[i]!.level ?? "?"));
      b.seconds += Math.max(0, to - cuts[i]!.t);
      if (!seenLevel.has(b.key)) { b.sessions++; seenLevel.add(b.key); }
    }
    for (const e of inWindow(st.xp, s.start, s.end)) {
      get(zones, str(e.data.zone) ?? zoneAt(marks, e.t)).xp += num(e.data.delta) ?? 0;
      const lvl = num(e.data.level) ?? levelAt(st.level, e.t, s.startLevel);
      get(levels, String(lvl ?? "?")).xp += num(e.data.delta) ?? 0;
    }
    for (const e of inWindow(st.money, s.start, s.end)) {
      addMoney(get(zones, str(e.data.zone) ?? zoneAt(marks, e.t)), e);
      addMoney(get(levels, String(levelAt(st.level, e.t, s.startLevel) ?? "?")), e);
    }
  }
  return { zones, levels };
}

function zoneAt(marks: Array<{ t: number; zone: string }>, t: number): string {
  let z = marks[0]?.zone ?? "?";
  for (const m of marks) { if (m.t > t) break; z = m.zone; }
  return z;
}

export interface Rate { xpPerHour: number | null; incomePerHour: number | null; netPerHour: number | null; lowConfidence: boolean; excluded: boolean }

export function rateOf(b: Bucket): Rate {
  if (b.seconds < MIN_RATE_SECONDS) return { xpPerHour: null, incomePerHour: null, netPerHour: null, lowConfidence: true, excluded: true };
  const h = b.seconds / 3600;
  return {
    xpPerHour: Math.round(b.xp / h), incomePerHour: Math.round(b.income / h), netPerHour: Math.round(b.net / h),
    lowConfidence: b.seconds < LOW_CONFIDENCE_SECONDS, excluded: false,
  };
}
