import { DEFAULT_LIMIT, iso, money, paginate, type UnknownField } from "./envelope.ts";
import { allEvents, arr, eventBase, filteredEvents, includesText, missingResult, num, objs, ORDER_PARAM, readSnap, streamRef, TIME_PARAMS, type Obj } from "./helpers.ts";
import type { Capability } from "./registry.ts";

export const questCapabilities: Capability[] = [
  {
    name: "quests.log", group: "quests", scope: "character",
    title: { zh: "任务日志", en: "Quest log" },
    description: {
      zh: "当前任务日志：任务 id、标题、等级、所属分组（区域）、是否完成/失败/日常，以及每个目标的进度 have/need。ready=true 只看可交任务。",
      en: "Current quest log: id, title, level, group (zone header), complete/failed/daily, and each objective's have/need. ready=true lists only quests ready to turn in.",
    },
    params: {
      ready: { type: "boolean", description: "只看已完成可交的 / only ready to turn in" },
      title: { type: "string", description: "按标题子串过滤 / filter by title" },
    },
    handler(ctx, p) {
      const s = readSnap(ctx, "quests");
      if (!s.data) return missingResult("quests");
      let group: unknown = null;
      const entries: Obj[] = [];
      for (const e of objs(s.data.entries)) {
        if (e.header === true) { group = e.title ?? null; continue; }
        entries.push({ ...e, zone: typeof e.header === "string" ? e.header : group, objectives: objs(e.objectives) });
      }
      const shown = entries.filter((e) => (p.ready !== true || e.complete === true || e.complete === 1) && includesText(e.title, p.title as string | undefined));
      return { data: { quests: shown, count: shown.length, inLog: entries.length, changedAt: iso(s.row!.changedAt) }, sources: [s.ref!] };
    },
  },
  {
    name: "quests.completed", group: "quests", scope: "character", paged: true,
    title: { zh: "已完成任务", en: "Completed quests" },
    description: {
      zh: "已完成任务 ID 列表（登录后从服务器读取，交任务后追加）。给 id 则只返回 has=true/false，用于判断某任务是否做过。",
      en: "Completed quest IDs (queried from the server after login, appended on turn-in). With id, returns only has=true/false to check one quest.",
    },
    params: { id: { type: "integer", minimum: 1, description: "只查这个任务 ID / check one quest id" } },
    handler(ctx, p) {
      const s = readSnap(ctx, "questsDone");
      const turnins = allEvents(ctx, "quest").filter((e) => e.data.ev === "turnin" && (!s.row || e.t > s.row.capturedAt));
      if (!s.data && turnins.length === 0) return missingResult("questsDone");
      const ids = new Set<number>(arr(s.data?.ids).filter((x): x is number => typeof x === "number"));
      for (const e of turnins) { const id = num(e.data.id); if (id !== null) ids.add(id); }
      const sources = s.ref ? [s.ref] : [];
      if (turnins.length) sources.push(...streamRef(ctx, ["quest"]).filter((r) => r.id === "events:quest"));
      const unknown: UnknownField[] = s.data ? [] : [{ field: "questsDone", why: "还没有服务器的完成列表（登录 10 秒后读取），只算了交任务记录" }];
      if (typeof p.id === "number") {
        return { data: { id: p.id, has: ids.has(p.id), totalCompleted: ids.size }, sources, unknown };
      }
      const sorted = [...ids].sort((a, b) => a - b);
      const { items, page } = paginate(sorted, (p.offset as number) ?? 0, (p.limit as number) ?? DEFAULT_LIMIT);
      return { data: { ids: items, totalCompleted: sorted.length }, page, sources, unknown };
    },
  },
  {
    name: "quests.history", group: "quests", scope: "character", paged: true,
    title: { zh: "任务记录", en: "Quest history" },
    description: {
      zh: "接受/完成/交付/放弃任务的历史事件，含奖励经验与金币。可按 ev、id、时间过滤。",
      en: "History of quest accept/complete/turn-in/abandon with XP and money rewards. Filter by ev, id, time.",
    },
    params: {
      ev: { type: "string", enum: ["accept", "complete", "turnin", "abandon"], description: "事件类型 / event type" },
      id: { type: "integer", description: "任务 ID / quest id" },
      ...TIME_PARAMS, ...ORDER_PARAM,
    },
    handler(ctx, p) {
      const r = filteredEvents(ctx, "quest", p, (e) => (!p.ev || e.data.ev === p.ev) && (p.id === undefined || e.data.id === p.id));
      return {
        data: r.rows.map((e) => ({ ...e.data, ...eventBase(e), money: money(e.data.money) })),
        page: r.page, sources: streamRef(ctx, ["quest"]),
      };
    },
  },
];
