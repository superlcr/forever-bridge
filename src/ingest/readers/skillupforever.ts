// SkillUpForever account save: recipe sources (trainers, vendors, sellers) and learned recipes.
// Large caches (merchant evidence, stock) and UI settings are not kept.
import type { LuaValue } from "../../core/types.ts";
import { luaToJs } from "../../lua/to-js.ts";
import { entriesOf, int, isObj, num, str } from "../addon.ts";
import type { SkillUpForever, ThirdPartyReader } from "./types.ts";

export const skillUpForeverReader: ThirdPartyReader = {
  addon: "skillupforever",
  file: "SkillUpForever.lua",
  scope: "account",
  names: ["SkillUpForeverDB"],
  keyPrefix: (ctx) => `${ctx.account}/`,
  read(values, ctx) {
    const v: LuaValue | undefined = values.get("SkillUpForeverDB");
    const db = v === undefined ? null : luaToJs(v, { emptyAs: "object" });
    if (!isObj(db)) return [];
    const data: SkillUpForever = {
      professionIDs: numberMap(db.professionIDs),
      trainer: {},
      trainerRanks: {},
      vendorPrices: numberMap(db.vendor),
      sellers: isObj(db.sellers) ? db.sellers : {},
      learned: {},
      observed: {},
      routeTargets: numberMap(db.routeTargets),
    };
    for (const [skill, recipes] of entriesOf(db.trainer)) {
      const m: SkillUpForever["trainer"][string] = {};
      for (const [spell, info] of entriesOf(recipes)) {
        if (!isObj(info) && !Array.isArray(info)) continue;
        const values = entriesOf(info).filter(([k]) => /^\d+$/.test(k)).map(([, x]) => num(x) ?? 0);
        m[spell] = { cost: values[0] ?? null, values, side: isObj(info) ? str(info.side) : null };
      }
      data.trainer[skill] = m;
    }
    for (const [skill, ranks] of entriesOf(db.trainerRanks)) data.trainerRanks[skill] = numberMap(ranks);
    for (const [who, ids] of entriesOf(db.learned)) data.learned[who] = trueKeys(ids);
    for (const [who, o] of entriesOf(db.observedRecipes)) data.observed[who] = trueKeys(isObj(o) ? o.ids : undefined);
    return [{ key: `${ctx.account}/db`, data }];
  },
};

function numberMap(v: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, x] of entriesOf(v)) {
    const n = num(x) ?? int(x);
    if (n !== null) out[k] = n;
  }
  return out;
}

function trueKeys(v: unknown): number[] {
  return entriesOf(v).filter(([k, x]) => x === true && /^\d+$/.test(k)).map(([k]) => Number(k)).sort((a, b) => a - b);
}
