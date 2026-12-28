import { iso, money } from "./envelope.ts";
import { includesText, num, objs, readSnap, type Obj } from "./helpers.ts";
import type { Capability } from "./registry.ts";
import { snapCap } from "./snapcap.ts";

const NAME_FILTER = { name: { type: "string" as const, description: "按名称子串过滤 / filter by name substring" } };

export function durationText(seconds: number | null): string | null {
  if (seconds === null) return null;
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d}天${h}小时${m}分` : h > 0 ? `${h}小时${m}分` : `${m}分`;
}

const STANDING_ZH = ["", "仇恨", "敌对", "冗视", "中立", "友善", "尊敬", "崇敬", "崇拜"];

export const characterCapabilities: Capability[] = [
  snapCap({
    name: "character.profile", group: "character", kind: "player",
    title: { zh: "角色概况", en: "Character profile" },
    description: {
      zh: "名字、职业种族、等级与经验（含休息）、金币、所在区域/副本、公会、客户端版本、是否死亡。回答“我现在怎么样”类问题的起点；离线模式下是最近一次写盘的值。",
      en: "Name, class/race, level and XP (incl. rested), money, current zone/instance, guild, client build, dead/ghost. Starting point for overview questions; offline values are from the last save.",
    },
    expect: ["name", "class", "race", "level", "money", "zone"],
    view(d, ctx) {
      const xp = num(d.xp);
      const xpMax = num(d.xpMax);
      const played = readSnap(ctx, "played").data;
      return {
        ...d,
        money: money(d.money),
        xpPercent: xp !== null && xpMax ? Math.round((xp / xpMax) * 1000) / 10 : null,
        played: played ? { total: num(played.total), level: num(played.level), totalText: durationText(num(played.total)) } : null,
      };
    },
  }),
  snapCap({
    name: "character.stats", group: "character", kind: "stats",
    title: { zh: "属性", en: "Stats" },
    description: {
      zh: "主属性（基础/有效）、生命法力、护甲抗性、近战/远程/法术强度暴击命中、回复、防御闪躲招架格挡。战斗中不更新，反映最近一次脱战时的装备和光环。",
      en: "Primary attributes (base/effective), HP/mana, armor/resistances, melee/ranged/spell power, crit, hit, regen, defense/avoidance. Not updated in combat; reflects gear and auras at last out-of-combat read.",
    },
    expect: ["attrs", "hp", "armor", "melee", "spell", "def"],
  }),
  snapCap({
    name: "character.talents", group: "character", kind: "talents",
    title: { zh: "天赋", en: "Talents" },
    description: {
      zh: "当前启用的天赋组、未分配点数，以及每组每系的投入与已点节点（名称、等级/上限、位置）。",
      en: "Active talent group, unspent points, and per group/tree spent points with learned nodes (name, rank/max, position).",
    },
    expect: ["activeGroup", "groups"],
  }),
  snapCap({
    name: "character.legacy", group: "character", kind: "legacy",
    title: { zh: "传承", en: "Legacy" },
    description: {
      zh: "无限服传承系统：各传承树的投入与节点，以及可用/已用/上限点数。",
      en: "Forever legacy system: spent points and nodes per legacy tree, plus available/spent/cap points.",
    },
    expect: ["trees", "points"],
  }),
  snapCap({
    name: "character.spellbook", group: "character", kind: "spellbook",
    title: { zh: "法术书", en: "Spellbook" },
    description: {
      zh: "法术书各页的法术（id、名称、等级、是否被动）。用 name 按名称过滤，判断是否已学会某法术。",
      en: "Spells per spellbook tab (id, name, rank, passive). Filter with name to check whether a spell is known.",
    },
    params: NAME_FILTER,
    expect: ["tabs"],
    view(d, _ctx, p) {
      const name = p.name as string | undefined;
      return { tabs: objs(d.tabs).map((t) => ({ ...t, spells: objs(t.spells).filter((s) => includesText(s.n, name)) })).filter((t) => !name || t.spells.length > 0) };
    },
  }),
  snapCap({
    name: "character.actionbars", group: "character", kind: "actionbars",
    title: { zh: "动作条与按键", en: "Action bars and bindings" },
    description: {
      zh: "动作条各格内容（法术/物品/宏）、按键绑定、宏列表；宏正文只有在插件设置 macroBodies 开启时才有。",
      en: "Action slot contents (spell/item/macro), key bindings and macros; macro bodies only when the addon setting macroBodies is on.",
    },
    expect: ["slots", "bindings", "macros"],
  }),
  snapCap({
    name: "character.auras", group: "character", kind: "auras",
    title: { zh: "光环", en: "Auras" },
    description: {
      zh: "身上的增益和减益（id、名称、层数、持续/剩余秒数、是否自己施放）。变化快，离线数据只代表写盘时刻。",
      en: "Buffs and debuffs (id, name, stacks, duration/remaining, self-cast). Changes quickly; offline data only reflects the save moment.",
    },
    expect: ["buffs", "debuffs"],
  }),
  snapCap({
    name: "character.reputation", group: "character", kind: "reputation",
    title: { zh: "声望", en: "Reputation" },
    description: {
      zh: "各阵营声望：等级（中文名）、本级进度 value/min/max、是否交战、是否追踪。用 name 过滤阵营。声望增长记录见 activity.reputationGains。",
      en: "Faction standings: standing (with Chinese label), progress value/min/max, at war, watched. Filter with name. For gains over time see activity.reputationGains.",
    },
    params: NAME_FILTER,
    expect: ["factions"],
    view(d, _ctx, p) {
      const name = p.name as string | undefined;
      return {
        factions: objs(d.factions).filter((f) => includesText(f.name, name)).map((f) => {
          const st = num(f.standing);
          const v = num(f.value);
          const min = num(f.min);
          const max = num(f.max);
          return { ...f, standingText: st !== null ? STANDING_ZH[st] ?? null : null, progress: v !== null && min !== null ? v - min : null, needed: max !== null && min !== null ? max - min : null };
        }),
      };
    },
  }),
  snapCap({
    name: "character.currencies", group: "character", kind: "currencies",
    title: { zh: "货币", en: "Currencies" },
    description: { zh: "各种货币的数量、上限和每周上限。金币见 character.profile 或 inventory.wealth。", en: "Currency amounts, caps and weekly caps. For gold see character.profile or inventory.wealth." },
    expect: ["list"],
  }),
  snapCap({
    name: "character.skills", group: "character", kind: "skills",
    title: { zh: "技能", en: "Skills" },
    description: {
      zh: "技能条：专业、副专业、武器、护甲、语言、骑术的当前值/上限/加成。用 kind 只看某类。配方见 professions.recipes。",
      en: "Skill lines: professions, secondary, weapon, armor, language, riding with rank/max/modifier. Filter with kind. Recipes: professions.recipes.",
    },
    params: { kind: { type: "string", enum: ["profession", "secondary", "weapon", "armor", "language", "riding", "other"], description: "只看某类 / only this kind" } },
    expect: ["lines"],
    view(d, _ctx, p) {
      return { lines: objs(d.lines).filter((l) => l.header !== true && (!p.kind || l.kind === p.kind)) };
    },
  }),
  snapCap({
    name: "character.titles", group: "character", kind: "titles",
    title: { zh: "头衔", en: "Titles" },
    description: { zh: "当前头衔与已获得的头衔列表。", en: "Current title and the list of known titles." },
    expect: ["current", "known"],
  }),
  snapCap({
    name: "character.pvp", group: "character", kind: "pvp",
    title: { zh: "PvP 荣誉", en: "PvP honor" },
    description: { zh: "荣誉值、各时段击杀数、军衔与进度。", en: "Honor, kills by period, rank and rank progress." },
    expect: ["honor", "kills", "rank"],
  }),
  snapCap({
    name: "character.collections", group: "character", kind: "collections",
    title: { zh: "收藏", en: "Collections" },
    description: { zh: "坐骑、宠物、玩具列表与计数；客户端没有对应 API 时缺失。", en: "Mounts, pets, toys and counts; missing when the client lacks the APIs." },
    expect: ["counts"],
  }),
  snapCap({
    name: "character.achievements", group: "character", kind: "achievements",
    title: { zh: "成就", en: "Achievements" },
    description: {
      zh: "已获得成就（id → 日期）、分类与总数，含传承挑战。用 id 参数判断某成就是否获得。",
      en: "Earned achievements (id -> date), categories and totals, including legacy challenges. Pass id to check one.",
    },
    params: { id: { type: "integer", description: "只查询这个成就 id / check one achievement" } },
    expect: ["earned"],
    view(d, _ctx, p) {
      if (p.id === undefined) return d;
      const earned = (d.earned && typeof d.earned === "object" ? d.earned : {}) as Obj;
      const hit = earned[String(p.id)] as Obj | undefined;
      return { id: p.id, has: hit !== undefined, date: hit ? (typeof hit.date === "number" ? iso(hit.date) : hit.date ?? null) : null };
    },
  }),
  snapCap({
    name: "character.played", group: "character", kind: "played",
    title: { zh: "游戏时间", en: "Time played" },
    description: {
      zh: "总游戏时间和本级时间（秒与文字）。只在游戏里执行 /fb played 或其他插件请求时更新，可能较旧。",
      en: "Total and this-level played time (seconds and text). Updated only after /fb played or another addon request, so it may be old.",
    },
    expect: ["total", "level"],
    view(d) {
      return { total: num(d.total), level: num(d.level), totalText: durationText(num(d.total)), levelText: durationText(num(d.level)) };
    },
  }),
  snapCap({
    name: "character.group", group: "character", kind: "group",
    title: { zh: "队伍状态", en: "Group state" },
    description: { zh: "是否在队伍/团队、人数、本人职责与是否队长。不含任何队友信息。", en: "In party/raid, size, own role and leader flag. Contains no member information." },
    expect: ["inGroup"],
  }),
  snapCap({
    name: "character.pet", group: "character", kind: "pet",
    title: { zh: "宠物", en: "Pet" },
    description: { zh: "猎人/术士宠物：是否在场、名字、种类、等级、快乐度、忠诚度。", en: "Hunter/warlock pet: present, name, family, level, happiness, loyalty." },
    expect: ["present"],
  }),
];
