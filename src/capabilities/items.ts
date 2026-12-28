import type { ItemInfo } from "../core/types.ts";
import { CapError, iso, money } from "./envelope.ts";
import type { Capability } from "./registry.ts";

const QUALITY_ZH = ["粗糙", "普通", "优秀", "精良", "史诗", "传说", "神器", "传家宝"];

function itemView(i: ItemInfo) {
  return { ...i, qualityText: i.quality !== null ? QUALITY_ZH[i.quality] ?? null : null, sellPrice: money(i.sellPrice), seen: iso(i.seen) };
}

const CACHE_NOTE = "物品/法术缓存只包含插件在游戏里见过的条目，不是完整数据库";

export const itemCapabilities: Capability[] = [
  {
    name: "items.info", group: "items", scope: "global", required: ["ids"],
    title: { zh: "物品信息", en: "Item info" },
    description: {
      zh: "按物品 ID 查名称、品质、物品等级、需求等级、类型、装备位置、售价、堆叠、绑定。来自插件缓存，只含见过的物品。",
      en: "Name, quality, item level, required level, type, equip slot, vendor price, stack size, bind type by item id. From the addon cache; only items it has seen.",
    },
    params: { ids: { type: "array", items: { type: "integer" }, description: "物品 ID（逗号分隔，最多 200）/ item ids" } },
    handler(ctx, p) {
      const ids = (p.ids as number[]).slice(0, 200);
      const found = ctx.store.items(ids);
      const missing = ids.filter((id) => !found.has(id));
      return {
        data: { items: ids.filter((id) => found.has(id)).map((id) => itemView(found.get(id)!)), missing },
        asOf: ctx.now, freshness: "saved", sources: [{ id: "cache:items", capturedAt: null, origin: "saved" }],
        unknown: missing.length ? [{ field: "missing", why: CACHE_NOTE }] : [],
      };
    },
  },
  {
    name: "items.search", group: "items", scope: "global", required: ["q"],
    title: { zh: "搜索物品", en: "Search items" },
    description: {
      zh: "按名称子串在物品缓存中搜索，返回 ID 与基本信息；用于把名称换成 ID。查自己有没有用 inventory.search。",
      en: "Search the item cache by name substring; returns ids and basic info. Use to map names to ids. To check ownership use inventory.search.",
    },
    params: {
      q: { type: "string", description: "名称子串 / name substring" },
      limit: { type: "integer", default: 50, minimum: 1, maximum: 500, description: "最多返回条数 / max results" },
    },
    handler(ctx, p) {
      const q = String(p.q).trim();
      if (!q) throw new CapError("bad_params", "q 不能为空 / q must not be empty");
      const items = ctx.store.searchItems(q, (p.limit as number) ?? 50);
      return {
        data: items.map(itemView), asOf: ctx.now, freshness: "saved", sources: [{ id: "cache:items", capturedAt: null, origin: "saved" }],
        unknown: items.length ? [] : [{ field: "q", why: CACHE_NOTE }],
      };
    },
  },
  {
    name: "spells.info", group: "items", scope: "global", required: ["ids"],
    title: { zh: "法术信息", en: "Spell info" },
    description: { zh: "按法术 ID 查名称与等级文字（插件缓存）。", en: "Spell name and rank text by spell id (addon cache)." },
    params: { ids: { type: "array", items: { type: "integer" }, description: "法术 ID（逗号分隔，最多 200）/ spell ids" } },
    handler(ctx, p) {
      const ids = (p.ids as number[]).slice(0, 200);
      const spells = ids.map((id) => ctx.store.spell(id));
      const missing = ids.filter((_, i) => !spells[i]);
      return {
        data: { spells: spells.filter((s) => s !== null), missing },
        asOf: ctx.now, freshness: "saved", sources: [{ id: "cache:spells", capturedAt: null, origin: "saved" }],
        unknown: missing.length ? [{ field: "missing", why: CACHE_NOTE }] : [],
      };
    },
  },
];
