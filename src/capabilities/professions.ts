import type { SnapshotRow } from "../core/types.ts";
import { CapError, DEFAULT_LIMIT, iso, paginate, type UnknownField } from "./envelope.ts";
import { charHoldings, countsById, dedupeGuildBanks } from "./holdings.ts";
import { eventBase, filteredEvents, includesText, isObj, itemLookup, num, objs, ORDER_PARAM, readSnap, requireChar, snapRef, str, streamRef, TIME_PARAMS, type Obj } from "./helpers.ts";
import type { CapContext, Capability } from "./registry.ts";

const PROF_PARAM = { prof: { type: "string" as const, description: "专业名称（如 裁缝、烹饪），允许子串 / profession name (substring ok)" } };

function profSnaps(ctx: CapContext, prof?: string): SnapshotRow[] {
  return ctx.store.snapshots(requireChar(ctx).key, "prof.").filter((s) => !prof || s.kind.slice(5).includes(prof) || (isObj(s.data) && includesText(s.data.name, prof)));
}

function recipesOf(s: SnapshotRow): Array<Obj & { prof: string }> {
  const d = isObj(s.data) ? s.data : {};
  const prof = str(d.name) ?? s.kind.slice(5);
  let cat: unknown = null;
  const out: Array<Obj & { prof: string }> = [];
  for (const r of objs(d.recipes)) {
    if (r.type === "header") { cat = r.name ?? null; continue; }
    out.push({ ...r, cat: r.cat ?? cat, prof });
  }
  return out;
}

export const professionCapabilities: Capability[] = [
  {
    name: "professions.list", group: "professions", scope: "character",
    title: { zh: "专业列表", en: "Professions" },
    description: {
      zh: "主专业与副专业的技能值/上限，以及哪些专业已采集配方（需要在游戏里打开过专业窗口）和配方数。",
      en: "Primary and secondary profession rank/max, and which professions have captured recipes (the profession window must have been opened) with recipe counts.",
    },
    handler(ctx) {
      const skills = readSnap(ctx, "skills");
      const lines = skills.data ? objs(skills.data.lines).filter((l) => l.kind === "profession" || l.kind === "secondary") : [];
      const snaps = profSnaps(ctx);
      const unknown: UnknownField[] = [];
      if (!skills.data) unknown.push({ field: "skills", why: "还没有技能快照" });
      const captured = snaps.map((s) => {
        const d = isObj(s.data) ? s.data : {};
        return { name: str(d.name) ?? s.kind.slice(5), rank: num(d.rank), max: num(d.max), recipes: recipesOf(s).length, capturedAt: iso(s.capturedAt) };
      });
      const professions = lines.map((l) => ({ name: l.name, kind: l.kind, rank: l.rank, max: l.max, mod: l.mod, recipesCaptured: captured.some((c) => c.name === l.name) }));
      for (const p of professions) if (!p.recipesCaptured) unknown.push({ field: `recipes.${String(p.name)}`, why: "还没打开过该专业窗口，没有配方列表" });
      return { data: { professions, captured }, sources: [...(skills.ref ? [skills.ref] : []), ...snaps.map(snapRef)], unknown };
    },
  },
  {
    name: "professions.recipes", group: "professions", scope: "character", paged: true,
    title: { zh: "配方", en: "Recipes" },
    description: {
      zh: "已学配方：名称、法术/产物 id、分类、难度（optimal/medium/easy/trivial）、现有材料可做数量、冷却、材料。可按专业、名称、难度过滤。数据来自最近一次打开专业窗口。",
      en: "Known recipes: name, spell/item id, category, difficulty (optimal/medium/easy/trivial), craftable count, cooldown, reagents. Filter by profession, name, difficulty. From the last time the profession window was opened.",
    },
    params: {
      ...PROF_PARAM,
      name: { type: "string", description: "配方名称子串 / recipe name substring" },
      type: { type: "string", enum: ["optimal", "medium", "easy", "trivial"], description: "难度（能否涨点）/ difficulty" },
    },
    handler(ctx, p) {
      const snaps = profSnaps(ctx, p.prof as string | undefined);
      if (snaps.length === 0) return { data: [], sources: [], unknown: [{ field: "recipes", why: "还没打开过专业窗口（或没有匹配的专业）" }], freshness: "missing", asOf: null };
      const all = snaps.flatMap(recipesOf).filter((r) => includesText(r.name, p.name as string | undefined) && (!p.type || r.type === p.type));
      const { items, page } = paginate(all, (p.offset as number) ?? 0, (p.limit as number) ?? DEFAULT_LIMIT);
      return { data: items, page, sources: snaps.map(snapRef) };
    },
  },
  {
    name: "professions.reagents", group: "professions", scope: "character", required: ["recipe"],
    title: { zh: "配方材料对照库存", en: "Recipe reagents vs owned" },
    description: {
      zh: "某配方（名称、法术 ID 或产物 ID）做 count 次所需的每种材料、本角色现有数量（装备/背包/银行/邮箱/公会银行合计）与缺口；all=true 把全部角色的库存也算上。银行和邮箱数量可能较旧。",
      en: "For a recipe (name, spell id or product item id) crafted count times: each reagent needed, owned by this character (equipment/bags/bank/mail/guild bank) and missing; all=true also counts every character. Bank and mail counts may be old.",
    },
    params: {
      recipe: { type: "string", description: "配方名称子串、法术 ID 或产物 ID / recipe name, spell id or item id" },
      ...PROF_PARAM,
      count: { type: "integer", default: 1, minimum: 1, maximum: 10000, description: "制作次数 / number of crafts" },
      all: { type: "boolean", default: false, description: "算上全部角色库存 / include all characters' stock" },
    },
    handler(ctx, p) {
      const q = String(p.recipe).trim();
      const asId = /^\d+$/.test(q) ? Number(q) : null;
      const snaps = profSnaps(ctx, p.prof as string | undefined);
      const recipes = snaps.flatMap(recipesOf);
      const exact = recipes.filter((r) => (asId !== null ? r.spell === asId || r.item === asId : r.name === q));
      const matches = exact.length ? exact : asId === null ? recipes.filter((r) => includesText(r.name, q)) : [];
      if (matches.length === 0) {
        if (snaps.length === 0) throw new CapError("no_data", "还没打开过专业窗口，没有配方数据 / no recipes captured");
        throw new CapError("no_data", `没有找到配方 ${q}（用 professions.recipes 查看）/ recipe not found`);
      }
      if (matches.length > 1) {
        return { data: { ambiguous: true, matches: matches.slice(0, 30).map((r) => ({ name: r.name, spell: r.spell, item: r.item, prof: r.prof })) }, sources: snaps.map(snapRef), unknown: [{ field: "recipe", why: `有 ${matches.length} 个配方匹配，请用完整名称或 ID` }] };
      }
      const recipe = matches[0]!;
      const times = (p.count as number) ?? 1;
      const self = charHoldings(ctx.store, requireChar(ctx));
      const own = countsById([self]);
      const everyone = p.all === true
        ? countsById(dedupeGuildBanks(ctx.store.characters().map((c) => (c.key === self.char.key ? self : charHoldings(ctx.store, c)))))
        : null;
      const reagentRows = objs(recipe.reagents);
      const cache = itemLookup(ctx.store, reagentRows.map((r) => num(r.id) ?? -1));
      const unknown: UnknownField[] = [...self.unknown];
      if (reagentRows.length === 0) unknown.push({ field: "reagents", why: "该配方没有采集到材料列表" });
      const reagents = reagentRows.map((r) => {
        const id = num(r.id);
        const per = num(r.count) ?? 1;
        const need = per * times;
        const have = id === null ? 0 : own.get(id) ?? 0;
        const haveAll = everyone && id !== null ? everyone.get(id) ?? 0 : null;
        return {
          id, name: (id !== null ? cache.get(id)?.name : null) ?? str(r.n), perCraft: per, need, have, missing: Math.max(0, need - have),
          ...(haveAll !== null ? { haveAllChars: haveAll, missingAllChars: Math.max(0, need - haveAll) } : {}),
        };
      });
      const craftable = reagents.length ? Math.min(...reagents.map((r) => Math.floor(r.have / r.perCraft))) : null;
      return {
        data: { recipe: { name: recipe.name, spell: recipe.spell, item: recipe.item, prof: recipe.prof, type: recipe.type }, count: times, reagents, craftableNow: craftable, complete: reagents.every((r) => r.missing === 0) },
        sources: [...snaps.map(snapRef), ...self.sources], unknown,
      };
    },
  },
  {
    name: "professions.history", group: "professions", scope: "character", paged: true,
    title: { zh: "制作与涨点记录", en: "Crafting and skill-up history" },
    description: {
      zh: "制作记录（法术、产物、数量、专业）与技能涨点记录（技能、从→到），按时间合并。可按专业和时间过滤。",
      en: "Craft events (spell, product, count, profession) and skill-ups (skill, from -> to) merged by time. Filter by profession and time.",
    },
    params: { ...PROF_PARAM, ...TIME_PARAMS, ...ORDER_PARAM },
    handler(ctx, p) {
      const prof = p.prof as string | undefined;
      const r = filteredEvents(ctx, ["craft", "skillup"], p, (e) => !prof || includesText(e.stream === "craft" ? e.data.prof : e.data.skill, prof));
      return { data: r.rows.map((e) => ({ ...e.data, ...eventBase(e), stream: e.stream })), page: r.page, sources: streamRef(ctx, ["craft", "skillup"]) };
    },
  },
];
