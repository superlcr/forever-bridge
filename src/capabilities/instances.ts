import { DEFAULT_LIMIT, iso, money, paginate, type UnknownField } from "./envelope.ts";
import { allEvents, eventBase, filteredEvents, includesText, isObj, itemLookup, missingResult, num, objs, ORDER_PARAM, readSnap, streamRef, timeRange, TIME_PARAMS } from "./helpers.ts";
import type { Capability } from "./registry.ts";
import { attachToRuns, pairRuns, sumField } from "./runs.ts";

const NAME_PARAM = { name: { type: "string" as const, description: "副本名称子串 / instance name substring" } };

export const instanceCapabilities: Capability[] = [
  {
    name: "instances.lockouts", group: "instances", scope: "character",
    title: { zh: "副本锁定", en: "Instance lockouts" },
    description: {
      zh: "当前副本锁定：副本名、难度、重置时间（含是否已过期）、是否延长、各首领是否已击杀。下次登录前可能已重置。",
      en: "Current lockouts: instance, difficulty, reset time (and whether it has passed), extended, per-boss killed. Some may have reset since capture.",
    },
    handler(ctx) {
      const s = readSnap(ctx, "lockouts");
      if (!s.data) return missingResult("lockouts");
      const list = objs(s.data.list).map((l) => {
        const resetAt = num(l.resetAt);
        const bosses = objs(l.bosses);
        return { ...l, resetAt: iso(resetAt), expired: resetAt !== null ? resetAt <= ctx.now : null, bossesKilled: bosses.filter((b) => b.killed === true).length, bossesTotal: bosses.length };
      });
      return { data: { lockouts: list, active: list.filter((l) => l.expired !== true).length, changedAt: iso(s.row!.changedAt) }, sources: [s.ref!] };
    },
  },
  {
    name: "instances.runs", group: "instances", scope: "character", paged: true,
    title: { zh: "副本记录", en: "Instance runs" },
    description: {
      zh: "把进/出副本事件配对成一次次运行：副本、难度、开始/结束、时长、期间的首领战（成败、用时）、掉落、金币与经验收入、死亡次数。算“刷一次 X 多久/赚多少”。退出后 15 分钟内重进同一副本视为同一次。",
      en: "Pairs instance enter/leave into runs: instance, difficulty, start/end, duration, encounters inside (success, time), loot, money and XP gained, deaths. For 'how long / how much per run'. Re-entering the same instance within 15 min continues the run.",
    },
    params: { ...NAME_PARAM, details: { type: "boolean", default: false, description: "包含每条掉落/金币明细 / include loot and money rows" }, ...TIME_PARAMS },
    handler(ctx, p) {
      const { since, until } = timeRange(ctx, p);
      const inst = allEvents(ctx, "instance", since, until);
      const unknown: UnknownField[] = [];
      if (inst.length === 0) unknown.push({ field: "instance", why: "还没有进出副本的记录" });
      const runs = pairRuns(inst, allEvents(ctx, "session", since, until));
      const first = runs[0]?.start;
      const fetch = (s: string) => (first === undefined ? [] : allEvents(ctx, s, first, until));
      attachToRuns(runs, { encounter: fetch("encounter"), loot: fetch("loot"), money: fetch("money"), xp: fetch("xp"), death: fetch("death") }, ctx.now);
      const shown = runs.filter((r) => includesText(r.name, p.name as string | undefined)).reverse();
      const { items, page } = paginate(shown, (p.offset as number) ?? 0, (p.limit as number) ?? DEFAULT_LIMIT);
      const cache = itemLookup(ctx.store, items.flatMap((r) => r.loot.map((l) => num(l.data.id) ?? -1)));
      const data = items.map((r) => {
        const end = r.end ?? ctx.now;
        const gained = sumField(r.money, "delta", (v) => v > 0);
        const spent = sumField(r.money, "delta", (v) => v < 0);
        const bosses = r.encounters.filter((e) => e.data.ev === "end");
        return {
          instanceID: r.instanceID, name: r.name, type: r.type, diff: r.diff, diffName: r.diffName, maxPlayers: r.maxPlayers,
          start: iso(r.start), end: r.end === null ? null : iso(r.end), endedBy: r.endedBy, durationSeconds: Math.max(0, end - r.start),
          encounters: bosses.map((e) => ({ t: iso(e.t), id: e.data.id ?? null, name: e.data.name ?? null, ok: e.data.ok ?? null, dur: e.data.dur ?? null })),
          kills: bosses.filter((e) => e.data.ok === true || e.data.ok === 1).length,
          money: { gained: money(gained), spent: money(spent), net: money(gained + spent) },
          xp: sumField(r.xp, "delta"),
          deaths: r.deaths.length,
          lootCount: r.loot.reduce((a, l) => a + (num(l.data.count) ?? 1), 0),
          loot: p.details === true || r.loot.length <= 30
            ? r.loot.map((l) => { const id = num(l.data.id); return { t: iso(l.t), id, name: (id !== null ? cache.get(id)?.name : null) ?? null, count: num(l.data.count) ?? 1, q: l.data.q ?? cache.get(id ?? -1)?.quality ?? null }; })
            : undefined,
          moneyRows: p.details === true ? r.money.map((m) => ({ t: iso(m.t), delta: money(m.data.delta), ctx: m.data.ctx ?? null })) : undefined,
        };
      });
      return { data, page, sources: streamRef(ctx, ["instance", "encounter", "loot", "money"]), unknown };
    },
  },
  {
    name: "instances.encounters", group: "instances", scope: "character", paged: true,
    title: { zh: "首领战", en: "Boss encounters" },
    description: {
      zh: "首领战结束记录：首领、难度、人数、成败、用时，以及本人的伤害/治疗/承伤/DPS/打断/驱散（只有本人数据）。可按名称、成败过滤。",
      en: "Finished boss encounters: boss, difficulty, size, success, duration, and own damage/healing/taken/DPS/interrupts/dispels (self only). Filter by name and success.",
    },
    params: {
      name: { type: "string", description: "首领名称子串 / boss name substring" },
      ok: { type: "boolean", description: "true 只看击杀，false 只看灭团 / kills or wipes only" },
      ...TIME_PARAMS, ...ORDER_PARAM,
    },
    handler(ctx, p) {
      const r = filteredEvents(ctx, "encounter", p, (e) => {
        if (e.data.ev !== "end") return false;
        if (!includesText(e.data.name, p.name as string | undefined)) return false;
        if (p.ok === undefined) return true;
        return (e.data.ok === true || e.data.ok === 1) === p.ok;
      });
      return {
        data: r.rows.map((e) => ({ ...e.data, ...eventBase(e), meter: isObj(e.data.meter) ? e.data.meter : null })),
        page: r.page, sources: streamRef(ctx, ["encounter"]),
      };
    },
  },
];
