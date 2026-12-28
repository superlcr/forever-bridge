import type { CharacterRow } from "../core/types.ts";
import { CapError, DEFAULT_LIMIT, iso, money, paginate, type SourceRef, type UnknownField } from "./envelope.ts";
import { charHoldings, CONTAINERS, dedupeGuildBanks, equipmentSlots, mergeHoldings, type Container, type MergedItem } from "./holdings.ts";
import { isObj, itemLookup, itemName, missingResult, num, objs, readSnap, requireChar, snapRef, type Obj } from "./helpers.ts";
import type { CapContext, Capability, Params } from "./registry.ts";

const SLOT_ZH: Record<number, string> = {
  0: "弹药", 1: "头部", 2: "颈部", 3: "肩部", 4: "衬衣", 5: "胸部", 6: "腰部", 7: "腿部", 8: "脚", 9: "手腕", 10: "手",
  11: "手指 1", 12: "手指 2", 13: "饰品 1", 14: "饰品 2", 15: "背部", 16: "主手", 17: "副手", 18: "远程", 19: "战袍",
};

const CONTAINER_PARAM = {
  containers: { type: "array" as const, items: { type: "string" as const, enum: CONTAINERS }, description: "只统计这些容器（逗号分隔）/ only these containers: equipment,bags,bank,mail,guildbank" },
};

function containersOf(p: Params): Container[] {
  const c = p.containers as Container[] | undefined;
  return c && c.length ? c : [...CONTAINERS];
}

function decorate(ctx: CapContext, items: MergedItem[]) {
  const cache = itemLookup(ctx.store, items.map((i) => i.id));
  return items.map((m) => {
    const n = itemName(cache, m.id, { n: m.n, q: m.q });
    return { id: m.id, name: n.name, quality: n.quality, total: m.total, byContainer: m.byContainer, locations: m.locations };
  });
}

/** Characters in scope: the resolved one, or all (same source when given) when all=true. */
function scopeChars(ctx: CapContext, all: boolean): CharacterRow[] {
  if (!all) return [requireChar(ctx)];
  return ctx.store.characters().filter((c) => !ctx.sourceId || c.source === ctx.sourceId);
}

function bagView(ctx: CapContext, data: Obj) {
  const ids: number[] = [];
  for (const b of objs(data.bags)) for (const it of objs(b.items)) { const id = num(it.id); if (id !== null) ids.push(id); }
  const cache = itemLookup(ctx.store, ids);
  const bags = objs(data.bags).map((b): Obj => ({
    ...b,
    items: objs(b.items).map((it) => ({ ...it, ...itemName(cache, num(it.id), it) })),
  }));
  const size = bags.reduce((a, b) => a + (num(b.size) ?? 0), 0);
  const free = bags.reduce((a, b) => a + (num(b.free) ?? 0), 0);
  return { bags, slots: { size, free, used: size - free } };
}

function containerCap(kind: "bags" | "bank", title: { zh: string; en: string }, description: { zh: string; en: string }): Capability {
  return {
    name: `inventory.${kind}`, group: "inventory", scope: "character", title, description,
    handler(ctx) {
      const s = readSnap(ctx, kind);
      if (!s.data) return missingResult(kind);
      const unknown: UnknownField[] = [];
      const view: Obj = { ...bagView(ctx, s.data), changedAt: iso(s.row!.changedAt) };
      if (kind === "bags") {
        const player = readSnap(ctx, "player").data;
        view.money = money(player?.money ?? s.data.money);
        if (s.data.keyring !== undefined) view.keyring = s.data.keyring;
      } else {
        view.purchasedSlots = s.data.purchasedSlots ?? null;
        view.openedAt = iso(num(s.data.openedAt));
        unknown.push({ field: "bank", why: "银行只在打开时采集，内容是最近一次打开银行时的状态" });
      }
      return { data: view, sources: [s.ref!], unknown };
    },
  };
}

export const inventoryCapabilities: Capability[] = [
  {
    name: "inventory.equipment", group: "inventory", scope: "character",
    title: { zh: "当前装备", en: "Equipped gear" },
    description: {
      zh: "各装备槽位（0 弹药、1–19）的物品：id、名称、品质、物品等级、附魔、后缀、耐久，以及最近一次商人处看到的修理费。",
      en: "Item in each equipment slot (0 = ammo, 1-19): id, name, quality, item level, enchant, suffix, durability, plus repair cost last seen at a merchant.",
    },
    handler(ctx) {
      const s = readSnap(ctx, "equipment");
      if (!s.data) return missingResult("equipment");
      const slots = equipmentSlots(s.data);
      const cache = itemLookup(ctx.store, slots.map((x) => num(x.item.id) ?? -1));
      const unknown: UnknownField[] = [];
      if (s.data.repairCost === undefined || s.data.repairCost === null) unknown.push({ field: "repairCost", why: "修理费只在打开商人时采集" });
      let lowest: number | null = null;
      const out = slots.map(({ slot, item }) => {
        const dur = isObj(item.dur) ? item.dur : null;
        const cur = num(dur?.cur);
        const max = num(dur?.max);
        const pct = cur !== null && max ? Math.round((cur / max) * 100) : null;
        if (pct !== null && (lowest === null || pct < lowest)) lowest = pct;
        return { slot, slotName: SLOT_ZH[slot] ?? null, ...item, ...itemName(cache, num(item.id), item), durabilityPercent: pct };
      });
      return {
        data: { slots: out, repairCost: money(s.data.repairCost), lowestDurabilityPercent: lowest, changedAt: iso(s.row!.changedAt) },
        sources: [s.ref!], unknown,
      };
    },
  },
  containerCap("bags",
    { zh: "背包", en: "Bags" },
    {
      zh: "背包里每个格子的物品（含名称、数量、是否绑定）、各包大小与空位、金币。战斗中不更新。跨容器合计用 inventory.all。",
      en: "Every bag slot with item name, count and bound flag, bag sizes and free slots, money. Not updated in combat. For totals across containers use inventory.all.",
    }),
  containerCap("bank",
    { zh: "银行", en: "Bank" },
    {
      zh: "银行与银行背包的物品、已购买栏位。只在打开银行时采集，可能较旧。",
      en: "Bank and bank-bag items and purchased slots. Captured only while the bank is open, so it can be old.",
    }),
  {
    name: "inventory.mail", group: "inventory", scope: "character",
    title: { zh: "邮箱", en: "Mailbox" },
    description: {
      zh: "邮箱里的邮件：类型（拍卖行/本人小号/NPC/玩家）、金币、货到付款、剩余天数、附件。不含发件人和正文。只在打开邮箱时采集，注意剩余天数会随时间减少。",
      en: "Mails: kind (auction/own alt/npc/player), money, COD, days left, attachments. No sender or body. Captured only at the mailbox; days left keep counting down after capture.",
    },
    handler(ctx) {
      const s = readSnap(ctx, "mail");
      if (!s.data) return missingResult("mail");
      const mails = objs(s.data.mails);
      const ids = mails.flatMap((m) => objs(m.items).map((i) => num(i.id) ?? -1));
      const cache = itemLookup(ctx.store, ids);
      const elapsedDays = (ctx.now - s.row!.capturedAt) / 86400;
      const out = mails.map((m) => {
        const days = num(m.days);
        return {
          ...m, money: money(m.money), cod: money(m.cod),
          daysLeftNow: days === null ? null : Math.round((days - elapsedDays) * 10) / 10,
          items: objs(m.items).map((i) => ({ ...i, ...itemName(cache, num(i.id), i) })),
        };
      });
      const totalMoney = mails.reduce((a, m) => a + (num(m.money) ?? 0), 0);
      return { data: { mails: out, count: out.length, totalMoney: money(totalMoney), changedAt: iso(s.row!.changedAt) }, sources: [s.ref!] };
    },
  },
  {
    name: "inventory.guildbank", group: "inventory", scope: "character",
    title: { zh: "公会银行", en: "Guild bank" },
    description: {
      zh: "公会银行各标签页的物品。只包含打开时已加载的标签页，可能不完整。",
      en: "Items per guild bank tab. Only tabs loaded while it was open, so it may be incomplete.",
    },
    handler(ctx) {
      const s = readSnap(ctx, "guildbank");
      if (!s.data) return missingResult("guildbank");
      const tabs = objs(s.data.tabs);
      const cache = itemLookup(ctx.store, tabs.flatMap((t) => objs(t.items).map((i) => num(i.id) ?? -1)));
      return {
        data: {
          guild: s.data.guild ?? null,
          tabs: tabs.map((t) => ({ ...t, items: objs(t.items).map((i) => ({ ...i, ...itemName(cache, num(i.id), i) })) })),
          changedAt: iso(s.row!.changedAt),
        },
        sources: [s.ref!],
        unknown: [{ field: "tabs", why: "只包含打开公会银行时已加载的标签页" }],
      };
    },
  },
  {
    name: "inventory.all", group: "inventory", scope: "character", paged: true,
    title: { zh: "全部物品合计", en: "All items merged" },
    description: {
      zh: "把装备、背包、银行、邮箱、公会银行合并成每种物品的总数与所在位置。all=true 合计全部角色（公会银行只算一次）。各容器采集时间不同，见 sources。",
      en: "Merges equipment, bags, bank, mail and guild bank into per-item totals with locations. all=true sums every character (guild bank counted once). Containers have different capture times; see sources.",
    },
    params: {
      ...CONTAINER_PARAM,
      all: { type: "boolean", default: false, description: "合计全部角色 / all characters" },
      sort: { type: "string", enum: ["count", "id", "name"], default: "count", description: "排序 / sort order" },
    },
    handler(ctx, p) {
      const all = p.all === true;
      let list = scopeChars(ctx, all).map((c) => charHoldings(ctx.store, c, containersOf(p)));
      if (all) list = dedupeGuildBanks(list);
      const items = decorate(ctx, mergeHoldings(list, all));
      if (p.sort === "id") items.sort((a, b) => a.id - b.id);
      else if (p.sort === "name") items.sort((a, b) => (a.name ?? "").localeCompare(b.name ?? "", "zh"));
      else items.sort((a, b) => b.total - a.total || a.id - b.id);
      const { items: pageItems, page } = paginate(items, (p.offset as number) ?? 0, (p.limit as number) ?? DEFAULT_LIMIT);
      return { data: { items: pageItems, distinctItems: items.length }, page, sources: list.flatMap((h) => h.sources), unknown: list.flatMap((h) => h.unknown) };
    },
  },
  {
    name: "inventory.search", group: "inventory", scope: "global", required: ["q"],
    title: { zh: "查找物品在哪", en: "Find an item" },
    description: {
      zh: "按物品 ID 或名称子串，在全部本人角色的装备/背包/银行/邮箱/公会银行中查找数量和位置；给 char 则只查该角色。回答“我有没有 X / X 在哪”。",
      en: "Find counts and locations of an item by id or name substring across all own characters (equipment, bags, bank, mail, guild bank); char limits to one. Answers 'do I have X / where is X'.",
    },
    params: {
      q: { type: "string", description: "物品 ID 或名称子串 / item id or name substring" },
      ...CONTAINER_PARAM,
    },
    handler(ctx, p) {
      const q = String(p.q).trim();
      const wanted = new Set<number>();
      const asId = /^\d+$/.test(q) ? Number(q) : null;
      if (asId !== null) wanted.add(asId);
      else for (const it of ctx.store.searchItems(q, 500)) wanted.add(it.id);
      const chars = ctx.char ? [ctx.char] : ctx.store.characters().filter((c) => !ctx.sourceId || c.source === ctx.sourceId);
      if (chars.length === 0) throw new CapError("no_character", "还没有任何角色数据 / no character data yet");
      const needle = q.toLowerCase();
      let list = chars.map((c) => charHoldings(ctx.store, c, containersOf(p)));
      if (!ctx.char) list = dedupeGuildBanks(list);
      list = list.map((h) => ({
        ...h,
        items: h.items.filter((i) => wanted.has(i.id) || (asId === null && i.n !== null && i.n.toLowerCase().includes(needle))),
      }));
      const items = decorate(ctx, mergeHoldings(list, true)).sort((a, b) => b.total - a.total);
      const unknown: UnknownField[] = list.flatMap((h) => h.unknown);
      if (asId === null && wanted.size === 0 && items.length === 0) unknown.push({ field: "q", why: "物品缓存里没有匹配的名称；插件只缓存见过的物品，可改用物品 ID" });
      return { data: { query: q, items, totalCount: items.reduce((a, i) => a + i.total, 0) }, sources: list.flatMap((h) => h.sources), unknown };
    },
  },
  {
    name: "inventory.wealth", group: "inventory", scope: "global",
    title: { zh: "全部角色金币", en: "Gold across characters" },
    description: {
      zh: "每个本人角色的身上金币与邮箱里未领取的金币及合计。各角色数据来自各自最近一次登录。",
      en: "Carried gold and unclaimed mail gold per own character, plus totals. Each character's value is from its own last session.",
    },
    handler(ctx) {
      const chars = ctx.store.characters().filter((c) => !ctx.sourceId || c.source === ctx.sourceId);
      if (chars.length === 0) throw new CapError("no_character", "还没有任何角色数据 / no character data yet");
      const sources: SourceRef[] = [];
      const unknown: UnknownField[] = [];
      let carried = 0;
      let mailed = 0;
      const rows = chars.sort((a, b) => b.lastSeen - a.lastSeen).map((c) => {
        const player = ctx.store.snapshot(c.key, "player");
        const bags = ctx.store.snapshot(c.key, "bags");
        const mail = ctx.store.snapshot(c.key, "mail");
        const pm = isObj(player?.data) ? num(player.data.money) : null;
        const bm = isObj(bags?.data) ? num(bags.data.money) : null;
        const m = pm ?? bm;
        if (m === null) unknown.push({ field: `${c.name}.money`, why: "该角色还没有金币快照" });
        else carried += m;
        if (player) sources.push({ ...snapRef(player), id: `addon:player:${c.name}` });
        let mm: number | null = null;
        if (mail && isObj(mail.data)) {
          mm = objs(mail.data.mails).reduce((a, x) => a + (num(x.money) ?? 0), 0);
          mailed += mm;
          sources.push({ ...snapRef(mail), id: `addon:mail:${c.name}` });
        }
        return { key: c.key, name: c.name, realm: c.realm, level: c.level, money: money(m), mailMoney: money(mm), lastSeen: iso(c.lastSeen) };
      });
      return { data: { characters: rows, carried: money(carried), inMail: money(mailed), total: money(carried + mailed) }, sources, unknown };
    },
  },
];
