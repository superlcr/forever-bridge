import type { EventRow } from "../core/types.ts";
import { DEFAULT_LIMIT, iso, money, paginate, type UnknownField } from "./envelope.ts";
import { allEvents, eventBase, filteredEvents, includesText, num, ORDER_PARAM, requireChar, streamRef, str, timeRange, TIME_PARAMS } from "./helpers.ts";
import type { CapContext, Capability, Params } from "./registry.ts";
import { deriveSessions, emptyBucket, LOW_CONFIDENCE_SECONDS, MIN_RATE_SECONDS, NON_EARNING_CTX, rateOf, sessionBucket, splitBuckets, type Bucket, type Session, type Streams } from "./sessions.ts";

const ALL_STREAMS = ["session", "money", "loot", "xp", "level", "quest", "death", "instance", "encounter", "zone", "skillup", "rep", "auction", "craft"] as const;

function sessionsFor(ctx: CapContext, p: Params): { sessions: Session[]; streams: Streams } {
  const { since, until } = timeRange(ctx, p);
  const activity = allEvents(ctx, undefined, since, until);
  const by = (s: string) => activity.filter((e) => e.stream === s);
  const sessions = deriveSessions(by("session"), activity.map((e) => e.t));
  const zones = by("zone");
  // At the very first login the client has no zone text yet (the login row has none), so the session takes
  // the first zone row written while it ran.
  for (const s of sessions) {
    if (s.zone) continue;
    const first = zones.filter((z) => z.t >= s.start && z.t <= s.end).sort((a, b) => a.t - b.t || a.seq - b.seq)[0];
    s.zone = first ? str(first.data.zone) : null;
  }
  return { sessions, streams: { xp: by("xp"), money: by("money"), zone: zones, level: by("level") } };
}

function noSessionWhy(_s: Streams, ctx: CapContext, p: Params): string {
  const { since, until } = timeRange(ctx, p);
  const rows = ctx.store.events({ char: ctx.char!.key, stream: "session", since, until, limit: 1 });
  return rows.total > 0 ? "只有登出记录，缺少对应的登录记录（可能已被插件的环形缓冲覆盖）" : "还没有会话记录";
}

function sessionView(s: Session, b: Bucket) {
  return {
    start: iso(s.start), end: iso(s.end), startedBy: s.startedBy, endedBy: s.endedBy, durationSeconds: s.end - s.start, reloads: s.reloads,
    // Display only: never attribute the entire session to its final location in rate calculations.
    startLevel: s.startLevel, endLevel: s.endLevel, zone: s.zone ?? s.logoutZone ?? null,
    ...(!s.zone && s.logoutZone ? { zoneSource: "logout" } : {}),
    xp: b.xp, income: money(b.income), net: money(b.net),
    moneyChange: s.startMoney !== null && s.endMoney !== null ? money(s.endMoney - s.startMoney) : null,
  };
}

function bucketView(b: Bucket) {
  const r = rateOf(b);
  return {
    key: b.key, seconds: b.seconds, sessions: b.sessions, xp: b.xp, income: money(b.income), net: money(b.net),
    xpPerHour: r.xpPerHour, incomePerHour: r.incomePerHour === null ? null : money(r.incomePerHour), netPerHour: r.netPerHour === null ? null : money(r.netPerHour),
    lowConfidence: r.lowConfidence, excludedFromRates: r.excluded,
  };
}

function simpleStream(name: string, stream: string, title: { zh: string; en: string }, description: { zh: string; en: string }, filterName?: { param: string; fields: string[]; zh: string }): Capability {
  return {
    name, group: "activity", scope: "character", paged: true, title, description,
    params: { ...(filterName ? { [filterName.param]: { type: "string" as const, description: filterName.zh } } : {}), ...TIME_PARAMS, ...ORDER_PARAM },
    handler(ctx, p) {
      const needle = filterName ? (p[filterName.param] as string | undefined) : undefined;
      const r = filteredEvents(ctx, stream, p, (e) => !needle || filterName!.fields.some((f) => includesText(e.data[f], needle)));
      return { data: r.rows.map((e) => ({ ...e.data, ...eventBase(e) })), page: r.page, sources: streamRef(ctx, [stream]) };
    },
  };
}

export const activityCapabilities: Capability[] = [
  {
    name: "activity.sessions", group: "activity", scope: "character", paged: true,
    title: { zh: "游戏会话", en: "Play sessions" },
    description: {
      zh: "按登录/重载/登出推导的每次游戏：开始结束、时长、等级变化、获得经验、金币收入与净变化。没有登出记录时结束时间按最后一次活动估算（endedBy=estimated）。",
      en: "Each play session from login/reload/logout: start/end, duration, level change, XP gained, income and net money. Without a logout row the end is estimated from the last activity (endedBy=estimated).",
    },
    params: { ...TIME_PARAMS, ...ORDER_PARAM },
    handler(ctx, p) {
      const { sessions, streams } = sessionsFor(ctx, p);
      let list = sessions.map((s) => sessionView(s, sessionBucket(s, streams)));
      if ((p.order ?? "desc") === "desc") list = list.reverse();
      const { items, page } = paginate(list, (p.offset as number) ?? 0, (p.limit as number) ?? DEFAULT_LIMIT);
      const unknown: UnknownField[] = sessions.length ? [] : [{ field: "session", why: noSessionWhy(streams, ctx, p) }];
      return { data: items, page, sources: streamRef(ctx, ["session", "xp", "money"]), unknown };
    },
  },
  {
    name: "activity.rates", group: "activity", scope: "character",
    title: { zh: "每小时经验与金币", en: "XP and gold per hour" },
    description: {
      zh: "按会话、区域、等级统计每小时经验、每小时金币收入与净收入（不计邮件与交易转账）。不足 10 分钟的会话不参与速率但计入总量；不足 30 分钟标 lowConfidence。用于“哪里刷得快/赚得多”。",
      en: "XP/hour, income/hour and net/hour (mail and trade transfers excluded) by session, zone and level. Sessions under 10 min are excluded from rates but counted in totals; under 30 min is lowConfidence. For 'where do I level/earn fastest'.",
    },
    params: { by: { type: "array", items: { type: "string", enum: ["session", "zone", "level"] }, default: ["session", "zone", "level"], description: "分组方式 / groupings" }, ...TIME_PARAMS },
    handler(ctx, p) {
      const { sessions, streams } = sessionsFor(ctx, p);
      const by = new Set((p.by as string[] | undefined) ?? ["session", "zone", "level"]);
      const perSession = sessions.map((s) => ({ s, b: sessionBucket(s, streams) }));
      const total = emptyBucket("total");
      const eligible = emptyBucket("eligible");
      for (const { b } of perSession) {
        for (const t of [total, ...(b.seconds >= MIN_RATE_SECONDS ? [eligible] : [])]) {
          t.seconds += b.seconds; t.xp += b.xp; t.income += b.income; t.net += b.net; t.sessions++;
        }
      }
      const eligibleSessions = perSession.filter(({ b }) => b.seconds >= MIN_RATE_SECONDS).map(({ s }) => s);
      const split = by.has("zone") || by.has("level") ? splitBuckets(eligibleSessions, streams) : null;
      const order = (m: Map<string, Bucket>) => [...m.values()].sort((a, b) => b.seconds - a.seconds).map(bucketView);
      const unknown: UnknownField[] = [];
      if (sessions.length === 0) unknown.push({ field: "session", why: `${noSessionWhy(streams, ctx, p)}，无法计算速率` });
      else if (eligible.seconds < LOW_CONFIDENCE_SECONDS) unknown.push({ field: "rates", why: "有效游戏时间不足 30 分钟，速率可信度低" });
      const overall = bucketView(eligible);
      return {
        data: {
          rules: { minSessionSeconds: MIN_RATE_SECONDS, lowConfidenceSeconds: LOW_CONFIDENCE_SECONDS, excludedMoneyContexts: [...NON_EARNING_CTX] },
          totals: { seconds: total.seconds, sessions: total.sessions, xp: total.xp, income: money(total.income), net: money(total.net) },
          overall: { ...overall, key: undefined },
          bySession: by.has("session") ? perSession.map(({ s, b }) => ({ start: iso(s.start), end: iso(s.end), endedBy: s.endedBy, ...bucketView(b), key: undefined })).reverse() : undefined,
          byZone: split && by.has("zone") ? order(split.zones).map((z) => ({ zone: z.key, ...z, key: undefined })) : undefined,
          byLevel: split && by.has("level") ? order(split.levels).map((l) => ({ level: l.key === "?" ? null : Number(l.key), ...l, key: undefined })) : undefined,
        },
        sources: streamRef(ctx, ["session", "xp", "money", "zone", "level"]),
        unknown,
      };
    },
  },
  simpleStream("activity.deaths", "death",
    { zh: "死亡记录", en: "Deaths" },
    { zh: "死亡时间、区域、副本与致死者（NPC id/名称；PvP 致死只记 player）。", en: "Death time, zone, instance and killer (NPC id/name; PvP deaths only say player)." },
    { param: "zone", fields: ["zone", "instance"], zh: "区域或副本子串 / zone or instance substring" }),
  simpleStream("activity.zones", "zone",
    { zh: "区域足迹", en: "Zone changes" },
    { zh: "进入各区域/子区域的时间记录（mapID、区域、子区域）。", en: "Times of entering zones/subzones (mapID, zone, subzone)." },
    { param: "zone", fields: ["zone", "subzone"], zh: "区域子串 / zone substring" }),
  simpleStream("activity.skillups", "skillup",
    { zh: "技能提升", en: "Skill-ups" },
    { zh: "技能值提升记录（技能、从→到），包括专业、武器、防御等。", en: "Skill rank increases (skill, from -> to), including professions, weapons, defense." },
    { param: "skill", fields: ["skill"], zh: "技能名称子串 / skill name substring" }),
  simpleStream("activity.reputationGains", "rep",
    { zh: "声望变化", en: "Reputation gains" },
    { zh: "声望变化记录（阵营、变化量、等级、当前值）。当前声望见 character.reputation。", en: "Reputation changes (faction, delta, standing, value). Current standings: character.reputation." },
    { param: "faction", fields: ["name"], zh: "阵营名称子串 / faction name substring" }),
  {
    name: "activity.timeline", group: "activity", scope: "character", paged: true,
    title: { zh: "时间线", en: "Timeline" },
    description: {
      zh: "把多个历史流（会话、金币、掉落、经验、升级、任务、死亡、副本、首领、区域、技能、声望、拍卖、制作）按时间合并，可按流、时间、区域过滤。用来回答“昨晚我都干了什么”。",
      en: "Merges history streams (session, money, loot, xp, level, quest, death, instance, encounter, zone, skillup, rep, auction, craft) by time; filter by streams, time, zone. For 'what did I do last night'.",
    },
    params: {
      streams: { type: "array", items: { type: "string", enum: ALL_STREAMS }, description: "只看这些流（逗号分隔）/ only these streams" },
      zone: { type: "string", description: "区域或副本子串 / zone or instance substring" },
      ...TIME_PARAMS, ...ORDER_PARAM,
    },
    handler(ctx, p) {
      requireChar(ctx);
      const streams = (p.streams as string[] | undefined)?.length ? (p.streams as string[]) : undefined;
      const zone = p.zone as string | undefined;
      const limit = (p.limit as number) ?? DEFAULT_LIMIT;
      const offset = (p.offset as number) ?? 0;
      let rows: EventRow[];
      let total: number;
      if (!zone) {
        const { since, until } = timeRange(ctx, p);
        const r = ctx.store.events({ char: ctx.char!.key, stream: streams, since, until, order: (p.order as "asc" | "desc") ?? "desc", limit, offset });
        rows = r.rows; total = r.total;
      } else {
        const r = filteredEvents(ctx, streams ?? [...ALL_STREAMS], p, (e) => includesText(e.data.zone, zone) || includesText(e.data.instance, zone) || includesText(e.data.name, zone));
        rows = r.rows; total = r.page.total;
      }
      const data = rows.map((e) => ({ ...e.data, ...eventBase(e), stream: e.stream, summary: summarize(e) }));
      const next = offset + limit < total ? offset + limit : null;
      return { data, page: { offset, limit, next, total }, sources: streamRef(ctx, streams ?? [...ALL_STREAMS]) };
    },
  },
];

/** One-line Chinese summary per row so a reader can scan the timeline without knowing every stream schema. */
export function summarize(e: EventRow): string {
  const d = e.data;
  const s = (v: unknown) => (v === undefined || v === null ? "" : String(v));
  switch (e.stream) {
    case "session": return ({ login: "登录", reload: "重载界面", logout: "登出" } as Record<string, string>)[s(d.ev)] ?? s(d.ev);
    case "money": { const m = money(d.delta); return m ? `金币 ${m.copper >= 0 ? "+" : ""}${m.gold}（${s(d.ctx)}）` : "金币变化"; }
    case "loot": return `获得物品 ${s(d.id)} x${s(d.count ?? 1)}`;
    case "xp": return `经验 +${s(d.delta)}（${s(d.ctx)}）`;
    case "level": return `升到 ${s(d.level)} 级`;
    case "quest": return `任务${({ accept: "接受", complete: "完成", turnin: "交付", abandon: "放弃" } as Record<string, string>)[s(d.ev)] ?? s(d.ev)}：${s(d.title || d.id)}`;
    case "death": return `死亡（${s(d.instance || d.zone)}）`;
    case "instance": return `${d.ev === "enter" ? "进入" : "离开"}副本 ${s(d.name)}`;
    case "encounter": return `首领战${d.ev === "start" ? "开始" : d.ok ? "胜利" : "失败"}：${s(d.name)}`;
    case "zone": return `进入 ${s(d.zone)}${d.subzone ? " - " + s(d.subzone) : ""}`;
    case "skillup": return `${s(d.skill)} ${s(d.from)}→${s(d.to)}`;
    case "rep": return `${s(d.name)} 声望 ${num(d.delta) !== null && num(d.delta)! >= 0 ? "+" : ""}${s(d.delta)}`;
    case "auction": {
      const item = d.id ? `物品 ${s(d.id)}` : s(d.name) || "未知物品";
      const bid = d.ev === "bid" ? money(d.price) : null;
      return `拍卖 ${d.ev === "bid" ? "竞价" : s(d.ev)} ${item}${bid ? `（${bid.gold}）` : ""}`;
    }
    case "craft": return `制作 ${s(d.item || d.spell)} x${s(d.count ?? 1)}`;
    default: return str(d.ev) ?? e.stream;
  }
}
