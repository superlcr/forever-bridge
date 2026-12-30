import { DEFAULT_LIMIT, iso, money, paginate, type UnknownField } from "./envelope.ts";
import { arr, includesText, isObj, num, objs, str, type Obj } from "./helpers.ts";
import type { Capability, CapResult } from "./registry.ts";
import { charLabelMatches, dbRow, keyTail, questieRow, tpRef, tpRows, tpTime } from "./tp.ts";

function notInstalled(addon: string, label: string): CapResult {
  return { data: null, sources: [], unknown: [{ field: addon, why: `没有 ${label} 存档：未安装该插件，或还没同步` }], freshness: "missing", asOf: null };
}

const ints = (v: unknown) => arr(v).filter((x): x is number => typeof x === "number");

export const thirdPartyCapabilities: Capability[] = [
  {
    name: "thirdparty.list", group: "thirdparty", scope: "global",
    title: { zh: "第三方插件存档目录", en: "Third-party data catalog" },
    description: {
      zh: "已读取的第三方插件存档（Auctionator、Journalator、Questie、InstanceLog、SkillUpForever）及其条目与采集时间。",
      en: "Third-party addon data that has been read (Auctionator, Journalator, Questie, InstanceLog, SkillUpForever) with keys and capture times.",
    },
    handler(ctx) {
      const rows = ctx.store.thirdPartyList().filter((r) => !ctx.sourceId || r.source === ctx.sourceId);
      return { data: rows.map((r) => ({ source: r.source, addon: r.addon, key: r.key, capturedAt: iso(r.capturedAt) })), sources: rows.map(tpRef) };
    },
  },
  {
    name: "thirdparty.questie", group: "thirdparty", scope: "character",
    title: { zh: "Questie 任务记录", en: "Questie quest data" },
    description: {
      zh: "Questie 记录的本角色已完成任务 ID、正在追踪的任务和任务/升级历程。与 quests.completed 交叉核对；给 id 只返回 has。",
      en: "Completed quest IDs, tracked quests and quest/level journey recorded by Questie for this character. Cross-check with quests.completed; with id returns only has.",
    },
    params: {
      id: { type: "integer", minimum: 1, description: "只查这个任务 ID / check one quest id" },
      journey: { type: "boolean", default: false, description: "包含历程（最近 200 条）/ include journey (latest 200)" },
    },
    handler(ctx, p) {
      const row = questieRow(ctx, ctx.char!);
      if (!row) return notInstalled("questie", "Questie");
      const d = isObj(row.data) ? row.data : {};
      const completed = ints(d.completed).sort((a, b) => a - b);
      if (typeof p.id === "number") return { data: { id: p.id, has: completed.includes(p.id), totalCompleted: completed.length }, sources: [tpRef(row)] };
      const data: Obj = { charKey: d.charKey ?? null, completed, totalCompleted: completed.length, tracked: ints(d.tracked) };
      if (p.journey === true) data.journey = objs(d.journey).slice(-200).reverse().map((j) => ({ ...j, t: iso(tpTime(j.t)) }));
      return { data, sources: [tpRef(row)] };
    },
  },
  {
    name: "thirdparty.instanceLog", group: "thirdparty", scope: "global", paged: true,
    title: { zh: "InstanceLog 进本记录", en: "InstanceLog entries" },
    description: {
      zh: "InstanceLog 记录的进本历史、进本名额规则（limit 次/window 分钟）与被拒记录，并按规则估算当前窗口已用次数；给 char 时只看该角色。用于判断“还能不能再进本”，只是估算。",
      en: "Instance entry history, entry limit rule (limit per window minutes) and refusals from InstanceLog, with an estimate of entries used in the current window; with char, only that character. Estimate only.",
    },
    params: { name: { type: "string", description: "副本名称子串 / instance name substring" } },
    handler(ctx, p) {
      // Current InstanceLog first, then its legacy saves. The legacy id was "laininstancelog" before the
      // public rename, and rows stored under it must stay readable.
      const row = dbRow(ctx, "instancelog")
        ?? tpRows(ctx, "instancelog-legacy", (k) => keyTail(k) === "db-legacy")[0]
        ?? tpRows(ctx, "laininstancelog", () => true)[0]
        ?? null;
      if (!row) return notInstalled("instancelog", "InstanceLog（副本记）");
      const d = isObj(row.data) ? row.data : {};
      const char = ctx.char;
      const mine = (e: Obj) => !char || e.char === null || e.char === undefined || charLabelMatches(e.char, char);
      const entries = objs(d.entries).filter((e) => mine(e) && includesText(e.name, p.name as string | undefined))
        .sort((a, b) => (num(b.t) ?? 0) - (num(a.t) ?? 0));
      const rule = isObj(d.rule) ? d.rule : null;
      const unknown: UnknownField[] = [];
      let window: Obj | null = null;
      const limit = num(rule?.limit);
      const minutes = num(rule?.window);
      if (limit !== null && minutes !== null) {
        const from = ctx.now - minutes * 60;
        const used = objs(d.entries).filter((e) => mine(e) && (num(e.t) ?? 0) >= from).sort((a, b) => (num(a.t) ?? 0) - (num(b.t) ?? 0));
        const oldest = num(used[0]?.t);
        window = { limit, minutes, used: used.length, remaining: Math.max(0, limit - used.length), nextSlotAt: used.length >= limit && oldest !== null ? iso(oldest + minutes * 60) : null };
      } else unknown.push({ field: "rule", why: "存档里没有完整的名额规则，无法估算剩余次数" });
      const { items, page } = paginate(entries, (p.offset as number) ?? 0, (p.limit as number) ?? DEFAULT_LIMIT);
      return {
        data: {
          rule, window,
          entries: items.map((e) => ({ ...e, t: iso(num(e.t)), left: iso(num(e.left)), seen: iso(num(e.seen)) })),
          refusals: objs(d.refusals).slice(-50).reverse().map((r) => ({ ...r, t: iso(num(r.t)) })),
        },
        page, sources: [tpRef(row)], unknown,
      };
    },
  },
  {
    name: "thirdparty.skillup", group: "thirdparty", scope: "global", paged: true,
    title: { zh: "SkillUpForever 配方与训练师", en: "SkillUpForever recipes and trainers" },
    description: {
      zh: "SkillUpForever 存档：各专业可在训练师学的配方（法术 ID、花费、学习技能值）与本角色是否已学；可按专业、名称、是否已学过滤。配方名称来自法术缓存，可能缺失。",
      en: "SkillUpForever: trainer recipes per profession (spell id, cost, learn-at rank) and whether this character learned them; filter by profession, name, learned. Names come from the spell cache and may be missing.",
    },
    params: {
      prof: { type: "string", description: "专业名称子串 / profession substring" },
      name: { type: "string", description: "配方名称子串 / recipe name substring" },
      learned: { type: "boolean", description: "true 只看已学，false 只看未学（需要 char）/ learned filter (needs char)" },
    },
    handler(ctx, p) {
      const row = dbRow(ctx, "skillupforever");
      if (!row) return notInstalled("skillupforever", "SkillUpForever");
      const d = isObj(row.data) ? row.data : {};
      const profIds = isObj(d.professionIDs) ? d.professionIDs : {};
      const profName = new Map<string, string>(Object.entries(profIds).map(([n, id]) => [String(id), n]));
      const unknown: UnknownField[] = [];
      let learned: Set<number> | null = null;
      if (ctx.char) {
        const lr = isObj(d.learned) ? d.learned : {};
        const key = Object.keys(lr).find((k) => charLabelMatches(k, ctx.char!));
        if (key) learned = new Set(ints(lr[key]));
        else unknown.push({ field: "learned", why: "SkillUpForever 里没有该角色的已学记录" });
      }
      const trainer = isObj(d.trainer) ? d.trainer : {};
      const rows: Obj[] = [];
      for (const [skillId, recipes] of Object.entries(trainer)) {
        if (!isObj(recipes)) continue;
        const prof = profName.get(skillId) ?? null;
        if (p.prof && !includesText(prof, p.prof as string)) continue;
        for (const [spellId, info] of Object.entries(recipes)) {
          const id = Number(spellId);
          const spell = Number.isInteger(id) ? ctx.store.spell(id) : null;
          const name = spell?.name ?? null;
          if (p.name && !includesText(name, p.name as string)) continue;
          const has = learned ? learned.has(id) : null;
          if (p.learned !== undefined && has !== p.learned) continue;
          const i = isObj(info) ? info : {};
          rows.push({ prof, skillLine: Number(skillId), spell: id, name, cost: money(i.cost), learnAt: num(arr(i.values)[0]), values: arr(i.values), side: str(i.side), learned: has });
        }
      }
      rows.sort((a, b) => String(a.prof).localeCompare(String(b.prof)) || ((a.learnAt as number) ?? 0) - ((b.learnAt as number) ?? 0));
      if (p.learned !== undefined && learned === null) unknown.push({ field: "learned", why: "要按是否已学过滤，需要给 char" });
      const { items, page } = paginate(rows, (p.offset as number) ?? 0, (p.limit as number) ?? DEFAULT_LIMIT);
      return { data: items, page, sources: [tpRef(row)], unknown };
    },
  },
];
