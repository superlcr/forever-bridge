// Questie saves: account file QuestieConfig.char[<charKey>] (completed quests, journey) and the
// per-character QuestieConfigCharacter (tracked quests). NPC/vendor lists are not kept.
import type { LuaValue } from "../../core/types.ts";
import { luaToJs } from "../../lua/to-js.ts";
import { entriesOf, int, isObj, str } from "../addon.ts";
import type { QuestieChar, ReaderOutput, ThirdPartyReader } from "./types.ts";

export const questieReader: ThirdPartyReader = {
  addon: "questie",
  file: "Questie.lua",
  scope: "account",
  names: ["QuestieConfig"],
  keyPrefix: (ctx) => `${ctx.account}/char/`,
  read(values, ctx) {
    const cfg = js(values.get("QuestieConfig"));
    const out: ReaderOutput[] = [];
    if (!isObj(cfg) || !isObj(cfg.char)) return out;
    for (const [charKey, c] of Object.entries(cfg.char)) {
      if (!isObj(c)) continue;
      const guid = str(c.guid);
      const data: QuestieChar = {
        charKey,
        guid,
        completed: idKeys(c.complete),
        tracked: idKeys(c.TrackedQuests),
        journey: journey(c.journey),
      };
      out.push({ key: `${ctx.account}/char/${guid ?? charKey}`, data });
    }
    return out;
  },
};

/** Per-character Questie.lua: tracked quests when Questie stores them there. */
export const questieCharReader: ThirdPartyReader = {
  addon: "questie",
  file: "Questie.lua",
  scope: "character",
  names: ["QuestieConfigCharacter"],
  keyPrefix: (ctx) => `${ctx.account}/dir/${ctx.char?.realmDir}/${ctx.char?.dir}`,
  read(values, ctx) {
    const c = js(values.get("QuestieConfigCharacter"));
    if (!isObj(c)) return [];
    const tracked = idKeys(c.TrackedQuests ?? (isObj(c.char) ? c.char.TrackedQuests : undefined));
    return [{ key: `${ctx.account}/dir/${ctx.char?.realmDir}/${ctx.char?.dir}`, data: { tracked } }];
  },
};

function js(v: LuaValue | undefined): unknown {
  return v === undefined ? null : luaToJs(v, { emptyAs: "object" });
}

/** Questie stores sets as {[questId] = true}; also accept plain id arrays. */
function idKeys(v: unknown): number[] {
  const ids = new Set<number>();
  if (Array.isArray(v)) {
    v.forEach((x, i) => {
      if (typeof x === "number" && Number.isInteger(x)) ids.add(x);
      else if (x === true) ids.add(i + 1);
    });
  } else if (isObj(v)) {
    for (const [k, x] of Object.entries(v)) {
      const id = Number(k);
      if (Number.isInteger(id) && id > 0 && x !== false && x !== null) ids.add(id);
    }
  }
  return [...ids].sort((a, b) => a - b);
}

function journey(v: unknown): QuestieChar["journey"] {
  const out: QuestieChar["journey"] = [];
  for (const [, e] of entriesOf(v)) {
    if (!isObj(e)) continue;
    const t = int(e.Timestamp);
    const event = str(e.Event);
    if (t === null || !event) continue;
    out.push({ t, event, subType: str(e.SubType), quest: int(e.Quest), level: int(e.Level), newLevel: int(e.NewLevel) });
  }
  return out.sort((a, b) => a.t - b.t);
}
