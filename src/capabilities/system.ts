import type { LiveStatus, SyncReport } from "../core/types.ts";
import { CapError, freshnessOf, iso } from "./envelope.ts";
import { num, objs, requireChar, snapRef, str } from "./helpers.ts";
import { describeCapability, type Capability, GROUPS } from "./registry.ts";
import { VERSION } from "../util/version.ts";

function reportView(r: SyncReport) {
  return {
    source: r.source, startedAt: iso(r.startedAt), finishedAt: iso(r.finishedAt), skipped: r.skipped,
    filesRead: r.filesRead, snapshots: r.snapshots, events: r.events, characters: r.characters,
    thirdParty: r.thirdParty, warnings: r.warnings,
  };
}

const SKIP_WHY: Record<string, string> = {
  game_running: "游戏客户端正在运行（或无法判断），离线模式不读取任何游戏文件；退出游戏后再同步",
  source_unavailable: "数据源连不上（SSH/本机目录）",
};

/** snap.__errors.d = [{t, kind, err, combat?}]: addon collector failures, newest first. */
function collectorErrors(data: unknown) {
  return objs(data).map((e) => ({ t: iso(num(e.t)), kind: str(e.kind), err: str(e.err), combat: e.combat === true })).reverse();
}

/** Live tail health: lines read, records applied, partial records dropped, warnings. null when not tailing. */
function liveView(l: LiveStatus | undefined) {
  if (!l) return null;
  return {
    polls: l.polls, lines: l.lines, records: l.records, resets: l.resets, droppedParts: l.droppedParts,
    lastPollAt: iso(l.lastPollAt), lastRecordAt: iso(l.lastRecordAt), lastError: l.lastError, warnings: l.warnings,
  };
}

export const systemCapabilities: Capability[] = [
  {
    name: "system.status", group: "system", scope: "global",
    title: { zh: "服务与数据源状态", en: "Service and source status" },
    description: {
      zh: "返回每个数据源的捕获模式、客户端是否在运行、最近同步结果和错误，以及角色数。答题前不确定数据是否可用时先调用。",
      en: "Per-source capture mode, whether the game client is running, last sync result and errors, plus character count. Call first when unsure whether data is available.",
    },
    handler(ctx) {
      const states = ctx.store.sourceStates();
      const chars = ctx.store.characters();
      const live = new Map(ctx.bridge.liveStatus().map((l) => [l.source, l]));
      return {
        asOf: ctx.now, freshness: "live", sources: [{ id: "service", capturedAt: ctx.now, origin: "derived" }],
        data: {
          version: VERSION,
          characters: chars.length,
          sources: states.map((s) => ({
            id: s.id, kind: s.kind, capture: s.capture,
            gameRunning: s.game?.running ?? null, runningNames: s.game?.names ?? [], gameError: s.game?.error ?? null,
            hello: s.hello, lastSyncAt: iso(s.lastSyncAt),
            lastSync: s.lastSyncResult ? reportView(s.lastSyncResult) : null, error: s.error,
            live: liveView(live.get(s.id)),
          })),
        },
      };
    },
  },
  {
    name: "system.sync", group: "system", scope: "global", refresh: false,
    title: { zh: "立即同步", en: "Sync now" },
    description: {
      zh: "立即从数据源读取 SavedVariables 并入库。游戏在运行时不读文件并返回 game_running 错误。普通查询会自动同步，一般不必调用。",
      en: "Read SavedVariables from sources and ingest now. Reads nothing and returns error game_running while the client runs. Queries sync automatically; rarely needed.",
    },
    params: { force: { type: "boolean", default: false, description: "忽略 mtime 重新读取 / re-read even if unchanged" } },
    async handler(ctx, p) {
      const reports = await ctx.bridge.sync({ source: ctx.sourceId ?? undefined, force: p.force === true });
      if (reports.length > 0 && reports.every((r) => r.skipped === "game_running")) {
        throw new CapError("game_running", SKIP_WHY.game_running!);
      }
      if (reports.length > 0 && reports.every((r) => r.skipped === "source_unavailable")) {
        throw new CapError("source_unavailable", SKIP_WHY.source_unavailable! + "：" + reports.flatMap((r) => r.warnings).join("; "));
      }
      const unknown = reports
        .filter((r) => r.skipped === "game_running" || r.skipped === "source_unavailable")
        .map((r) => ({ field: `source:${r.source}`, why: SKIP_WHY[r.skipped!]! }));
      return { asOf: ctx.now, freshness: "live", data: { reports: reports.map(reportView) }, unknown, sources: [{ id: "sync", capturedAt: ctx.now, origin: "derived" }] };
    },
  },
  {
    name: "system.capabilities", group: "system", scope: "global", refresh: false,
    title: { zh: "能力目录", en: "Capability catalog" },
    description: {
      zh: "列出全部能力及其参数 JSON Schema，可按组过滤。",
      en: "All capabilities with their parameter JSON Schema; optionally filtered by group.",
    },
    params: { group: { type: "string", enum: GROUPS, description: "只看某组 / only this group" } },
    handler(ctx, p) {
      const caps = ctx.registry.list().filter((c) => !p.group || c.group === p.group);
      return { asOf: ctx.now, freshness: "live", data: caps.map((c) => describeCapability(ctx.registry, c)) };
    },
  },
  {
    name: "system.characters", group: "system", scope: "global",
    title: { zh: "已知角色", en: "Known characters" },
    description: {
      zh: "列出入库的本人角色（key、名字、服务器、职业、等级、最近登录），按最近登录排序；其他能力的 char 参数取自这里。",
      en: "Own characters in the store (key, name, realm, class, level, last seen), newest first. Use these values for the char parameter.",
    },
    handler(ctx) {
      const chars = ctx.store.characters()
        .filter((c) => !ctx.sourceId || c.source === ctx.sourceId)
        .sort((a, b) => b.lastSeen - a.lastSeen);
      const newest = chars[0]?.lastSeen ?? null;
      return {
        asOf: newest, sources: newest === null ? [] : [{ id: "store:characters", capturedAt: newest, origin: "saved" }],
        data: chars.map((c) => ({
          key: c.key, name: c.name, realm: c.realm, class: c.class, className: c.className, race: c.race,
          faction: c.faction, level: c.level, source: c.source, account: c.account, realmDir: c.realmDir,
          firstSeen: iso(c.firstSeen), lastSeen: iso(c.lastSeen),
        })),
      };
    },
  },
  {
    name: "system.freshness", group: "system", scope: "character",
    title: { zh: "各数据的采集时间", en: "Per-kind data age" },
    description: {
      zh: "某角色每种快照的采集/变化时间与新鲜度，每个历史流的条数和时间范围，以及插件采集器的最近错误。用来判断某项数据有多旧、是否采集过。",
      en: "Capture/change time and freshness of every snapshot kind of a character, count and time span of each history stream, and recent addon collector errors. Use to judge how old or whether something was ever captured.",
    },
    handler(ctx) {
      const char = requireChar(ctx);
      const snaps = ctx.store.snapshots(char.key);
      const streams = ctx.store.streams(char.key);
      return {
        sources: snaps.map(snapRef),
        data: {
          snapshots: snaps.filter((s) => !s.kind.startsWith("__")).map((s) => ({
            kind: s.kind, capturedAt: iso(s.capturedAt), changedAt: iso(s.changedAt), origin: s.origin,
            ageSeconds: Math.max(0, ctx.now - s.capturedAt), freshness: freshnessOf(s.capturedAt, s.origin, ctx.now),
          })).sort((a, b) => a.kind.localeCompare(b.kind)),
          streams: streams.map((s) => ({ stream: s.stream, count: s.count, first: iso(s.first), last: iso(s.last) })),
          collectorErrors: collectorErrors(snaps.find((s) => s.kind === "__errors")?.data),
        },
      };
    },
  },
];
