import type { ThirdPartyRow } from "../core/types.ts";
import { DEFAULT_LIMIT, iso, money, paginate, type UnknownField } from "./envelope.ts";
import { allEvents, eventBase, filteredEvents, includesText, isObj, itemLookup, missingResult, num, objs, ORDER_PARAM, readSnap, requireChar, str, streamRef, timeRange, TIME_PARAMS, type Obj } from "./helpers.ts";
import type { CapContext, Capability } from "./registry.ts";
import { charLabelMatches, keyTail, tpRef, tpRows, tpTime } from "./tp.ts";

const MONEY_CTX = ["loot", "vendor", "quest", "mail", "trade", "auction", "repair", "trainer", "taxi", "other"] as const;

function withItemNames(ctx: CapContext, rows: Obj[], idField = "id"): Obj[] {
  const cache = itemLookup(ctx.store, rows.map((r) => num(r[idField]) ?? -1));
  return rows.map((r) => {
    const id = num(r[idField]);
    const info = id !== null ? cache.get(id) : undefined;
    return { ...r, name: info?.name ?? str(r.name) ?? str(r.n) ?? null, quality: info?.quality ?? num(r.q) ?? null };
  });
}

function itemFilter(ctx: CapContext, q: string | undefined): ((id: number | null, name: string | null) => boolean) | null {
  if (!q) return null;
  if (/^\d+$/.test(q)) { const id = Number(q); return (i) => i === id; }
  const ids = new Set(ctx.store.searchItems(q, 500).map((i) => i.id));
  const needle = q.toLowerCase();
  return (i, n) => (i !== null && ids.has(i)) || (n !== null && n.toLowerCase().includes(needle));
}

const ITEM_PARAM = { item: { type: "string" as const, description: "物品 ID 或名称子串 / item id or name substring" } };

/**
 * Addon 1.0.0 recorded items bought from a merchant or taken from a letter as via=pushed. A pushed item within
 * 3 s of a vendor or mail money row of the same character is relabelled. Newer addons write vendor/mail themselves.
 */
function pushedVia(ctx: CapContext, rows: Array<{ seq: number; t: number; data: Obj }>): Map<number, string> {
  const out = new Map<number, string>();
  const pushed = rows.filter((e) => e.data.via === "pushed");
  if (!pushed.length) return out;
  const from = Math.min(...pushed.map((e) => e.t)) - 3, to = Math.max(...pushed.map((e) => e.t)) + 3;
  const money = ctx.store.events({ char: ctx.char!.key, stream: "money", since: from, until: to, limit: 5000 }).rows
    .filter((m) => m.data.ctx === "vendor" || m.data.ctx === "mail");
  for (const e of pushed) {
    const near = money.find((m) => Math.abs(m.t - e.t) <= 3);
    if (near) out.set(e.seq, near.data.ctx === "vendor" ? "vendor" : "mail");
  }
  return out;
}

interface House { row: ThirdPartyRow; house: string; realmKey: string; mine: boolean }

/** Auctionator price databases; the character's faction house and neutral first. realmKey is a ruleset label ("PvE Alliance"). */
function priceHouses(ctx: CapContext): House[] {
  const char = ctx.char;
  return tpRows(ctx, "auctionator", (k) => keyTail(k).startsWith("prices/")).map((row) => {
    const d = isObj(row.data) ? row.data : {};
    const realmKey = str(d.realmKey) ?? keyTail(row.key).slice(7);
    const house = str(d.house) ?? (/neutral/i.test(realmKey) ? "neutral" : "faction");
    const faction = str(d.faction) ?? realmKey.split(" ").at(-1) ?? "";
    const mine = !!char && (house === "neutral" || !char.faction || faction.toLowerCase() === char.faction.toLowerCase());
    return { row, house, realmKey, mine };
  }).sort((a, b) => Number(b.mine) - Number(a.mine) || (a.house === "faction" ? -1 : 1));
}

const JOURNAL_MONEY_FIELDS = ["value", "buyout", "deposit", "consignment", "unitPrice", "money", "rewardMoney"];

/** Journalator rows flattened to {kind, ...row} (data.kinds), oldest first. */
function journalRows(data: unknown): Obj[] {
  if (!isObj(data)) return [];
  const kinds = isObj(data.kinds) ? data.kinds : {};
  const out: Obj[] = [];
  for (const [kind, v] of Object.entries(kinds)) for (const r of objs(v)) out.push({ kind, ...r });
  return out;
}

export const economyCapabilities: Capability[] = [
  {
    name: "economy.money", group: "economy", scope: "character", paged: true,
    title: { zh: "金币流水", en: "Money ledger" },
    description: {
      zh: "金币变化流水（变化量、余额、来源：拾取/商人/任务/邮件/交易/拍卖/修理/训练师/飞行/其他、区域、副本），并按来源汇总收入与支出。当前余额见 character.profile。",
      en: "Money changes (delta, balance, context: loot/vendor/quest/mail/trade/auction/repair/trainer/taxi/other, zone, instance) with income/spend totals by context. Current balance: character.profile.",
    },
    params: { ctx: { type: "string", enum: MONEY_CTX, description: "只看某类来源 / only this context" }, ...TIME_PARAMS, ...ORDER_PARAM },
    handler(ctx, p) {
      const keep = (e: { data: Obj }) => !p.ctx || e.data.ctx === p.ctx;
      const { since, until } = timeRange(ctx, p);
      const all = allEvents(ctx, "money", since, until).filter(keep);
      const byCtx: Record<string, { income: number; spent: number; count: number }> = {};
      let income = 0;
      let spent = 0;
      for (const e of all) {
        const d = num(e.data.delta) ?? 0;
        const c = str(e.data.ctx) ?? "other";
        const b = (byCtx[c] ??= { income: 0, spent: 0, count: 0 });
        b.count++;
        if (d >= 0) { b.income += d; income += d; } else { b.spent += d; spent += d; }
      }
      const r = filteredEvents(ctx, "money", p, keep);
      const player = readSnap(ctx, "player").data;
      return {
        data: {
          current: money(player?.money),
          totals: { income: money(income), spent: money(spent), net: money(income + spent) },
          byContext: Object.fromEntries(Object.entries(byCtx).map(([k, v]) => [k, { income: money(v.income), spent: money(v.spent), count: v.count }])),
          rows: r.rows.map((e) => ({ ...e.data, ...eventBase(e), delta: money(e.data.delta), total: money(e.data.total) })),
        },
        page: r.page, sources: streamRef(ctx, ["money"]),
      };
    },
  },
  {
    name: "economy.loot", group: "economy", scope: "character", paged: true,
    title: { zh: "掉落记录", en: "Loot history" },
    description: {
      zh: "拾取/获得物品记录（物品、数量、品质、区域、副本、来源 NPC/物体、方式）。可按物品、最低品质、区域过滤。",
      en: "Looted/received items (item, count, quality, zone, instance, source NPC/object, method). Filter by item, minimum quality, zone.",
    },
    params: {
      ...ITEM_PARAM,
      minQuality: { type: "integer", minimum: 0, maximum: 7, description: "最低品质（0 灰、1 白、2 绿、3 蓝、4 紫、5 橙）/ minimum quality" },
      zone: { type: "string", description: "区域或副本名称子串 / zone or instance substring" },
      ...TIME_PARAMS, ...ORDER_PARAM,
    },
    handler(ctx, p) {
      const match = itemFilter(ctx, p.item as string | undefined);
      const zone = p.zone as string | undefined;
      const minQ = p.minQuality as number | undefined;
      const cache = new Map<number, number | null>();
      const quality = (id: number | null, q: unknown) => {
        if (num(q) !== null) return num(q);
        if (id === null) return null;
        if (!cache.has(id)) cache.set(id, ctx.store.item(id)?.quality ?? null);
        return cache.get(id)!;
      };
      const r = filteredEvents(ctx, "loot", p, (e) => {
        const id = num(e.data.id);
        if (match && !match(id, ctx.store.item(id ?? -1)?.name ?? null)) return false;
        if (zone && !includesText(e.data.zone, zone) && !includesText(e.data.instance, zone)) return false;
        if (minQ !== undefined && (quality(id, e.data.q) ?? -1) < minQ) return false;
        return true;
      });
      const via = pushedVia(ctx, r.rows);
      return { data: withItemNames(ctx, r.rows.map((e) => ({ ...e.data, ...(via.get(e.seq) ? { via: via.get(e.seq) } : {}), ...eventBase(e) }))), page: r.page, sources: streamRef(ctx, ["loot"]) };
    },
  },
  {
    name: "economy.auctions", group: "economy", scope: "character",
    title: { zh: "我的拍卖", en: "My auctions" },
    description: {
      zh: "本人当前上架的拍卖（物品、数量、一口价、竞价、剩余时间档）与拍卖行（阵营/中立）。只在打开拍卖行时采集，之后可能已售出或过期。",
      en: "Own current listings (item, count, buyout, bid, time-left bucket) and house (faction/neutral). Captured only at the auction house; may have sold or expired since.",
    },
    handler(ctx) {
      const s = readSnap(ctx, "auctions");
      if (!s.data) return missingResult("auctions");
      const listings = withItemNames(ctx, objs(s.data.listings)).map((l) => ({ ...l, buyout: money(l.buyout), bid: money(l.bid) }));
      return {
        data: { house: s.data.house ?? null, listings, count: listings.length, changedAt: iso(s.row!.changedAt) },
        sources: [s.ref!], unknown: [{ field: "listings", why: "只在打开拍卖行时采集，之后可能已售出或过期" }],
      };
    },
  },
  {
    name: "economy.auctionHistory", group: "economy", scope: "character", paged: true,
    title: { zh: "拍卖记录", en: "Auction history" },
    description: {
      zh: "本人的拍卖事件：上架、售出、过期、赢得、被压价、取消、一口价购买（buy）、出价（bid）（物品、数量、价格；不含买家卖家）。购买花费见 economy.money ctx=auction。可按事件与物品过滤。",
      en: "Own auction events: post, sold, expired, won, outbid, cancel, buy (buyout purchase), bid (item, count, price; no buyer/seller). Purchase cost is in economy.money ctx=auction. Filter by event and item.",
    },
    params: { ev: { type: "string", enum: ["post", "sold", "expired", "won", "outbid", "cancel", "buy", "bid"], description: "事件类型 / event type" }, ...ITEM_PARAM, ...TIME_PARAMS, ...ORDER_PARAM },
    handler(ctx, p) {
      const match = itemFilter(ctx, p.item as string | undefined);
      const r = filteredEvents(ctx, "auction", p, (e) => (!p.ev || e.data.ev === p.ev) && (!match || match(num(e.data.id), ctx.store.item(num(e.data.id) ?? -1)?.name ?? null)));
      return { data: withItemNames(ctx, r.rows.map((e) => ({ ...e.data, ...eventBase(e), price: money(e.data.price) }))), page: r.page, sources: streamRef(ctx, ["auction"]) };
    },
  },
  {
    name: "economy.prices", group: "economy", scope: "global", paged: true,
    title: { zh: "拍卖行价格（Auctionator）", en: "AH prices (Auctionator)" },
    description: {
      zh: "Auctionator 扫描到的物品最低一口价与扫描日期，区分阵营/中立拍卖行；给 char 时优先该角色服务器与阵营。价格是本人最近一次扫描时的报价，可能已过时，注意 ageDays。",
      en: "Lowest buyout and scan date per item from Auctionator, separated by faction/neutral house; with char, that character's realm and faction first. Quotes are from your last scan and may be outdated; check ageDays.",
    },
    params: { ...ITEM_PARAM, ids: { type: "array", items: { type: "integer" }, description: "物品 ID 列表（逗号分隔）/ item ids" }, history: { type: "boolean", default: false, description: "包含历史价格 / include price history" } },
    handler(ctx, p) {
      const houses = priceHouses(ctx);
      if (houses.length === 0) return { data: [], sources: [], unknown: [{ field: "auctionator", why: "没有 Auctionator 价格数据：需要安装 Auctionator 并在拍卖行扫描过" }], freshness: "missing", asOf: null };
      const idList = new Set((p.ids as number[] | undefined) ?? []);
      const match = itemFilter(ctx, p.item as string | undefined);
      const candidates: Array<{ id: number | null; itemKey: string; v: Obj; h: House }> = [];
      for (const h of houses) {
        const items = isObj(h.row.data) && isObj(h.row.data.items) ? h.row.data.items : {};
        for (const [itemKey, v] of Object.entries(items)) {
          if (!isObj(v)) continue;
          const id = num(v.itemId) ?? (/^\d+$/.test(itemKey) ? Number(itemKey) : null);
          if (idList.size && (id === null || !idList.has(id))) continue;
          candidates.push({ id, itemKey, v, h });
        }
      }
      const cache = itemLookup(ctx.store, candidates.map((c) => c.id ?? -1));
      const rows = candidates.flatMap(({ id, itemKey, v, h }) => {
        const info = id !== null ? cache.get(id) : undefined;
        const name = info?.name ?? null;
        if (match && !match(id, name)) return [];
        const at = tpTime(v.day);
        return [{
          id, itemKey, name, quality: info?.quality ?? null, house: h.house, realmKey: h.realmKey, mine: h.mine,
          min: money(v.min), seenAt: iso(at), ageDays: at === null ? null : Math.floor((ctx.now - at) / 86400),
          vendorSell: money(info?.sellPrice ?? null),
          ...(p.history === true ? { history: historyView(v.history) } : {}),
        }];
      });
      rows.sort((a, b) => Number(b.mine) - Number(a.mine) || (a.id ?? 0) - (b.id ?? 0));
      const { items, page } = paginate(rows, (p.offset as number) ?? 0, (p.limit as number) ?? DEFAULT_LIMIT);
      const unknown: UnknownField[] = rows.length === 0 ? [{ field: "item", why: "Auctionator 里没有该物品的报价" }] : [];
      if (rows.some((r) => r.name === null)) unknown.push({ field: "name", why: "部分物品不在插件物品缓存里，没有名称" });
      return { data: items, page, sources: houses.map((h) => tpRef(h.row)), unknown };
    },
  },
  {
    name: "economy.sales", group: "economy", scope: "character", paged: true,
    title: { zh: "买卖记录（Journalator）", en: "Trade ledger (Journalator)" },
    description: {
      zh: "Journalator 记录的本人拍卖售出、购买、上架、过期、商人买卖等（不含对方名字）。可按 kind、物品、时间过滤。需要安装 Journalator。",
      en: "Own sales, purchases, posts, expirations, vendor trades from Journalator (no counterparty names). Filter by kind, item, time. Requires Journalator.",
    },
    params: { kind: { type: "string", description: "Journalator 记录类型（Invoices、Posting、Failures、Vendoring、VendorRepairs、Questing、LootContainers、Taxis 等）/ Journalator kind" }, ...ITEM_PARAM, ...TIME_PARAMS, ...ORDER_PARAM },
    handler(ctx, p) {
      const char = requireChar(ctx);
      const logs = tpRows(ctx, "journalator", (k) => keyTail(k) === "logs");
      if (logs.length === 0) return { data: [], sources: [], unknown: [{ field: "journalator", why: "没有 Journalator 数据：需要安装 Journalator" }], freshness: "missing", asOf: null };
      const { since, until } = timeRange(ctx, p);
      const match = itemFilter(ctx, p.item as string | undefined);
      const kind = (p.kind as string | undefined)?.toLowerCase();
      const all = journalRows(logs[0]!.data);
      const unknown: UnknownField[] = [];
      const anyCharField = all.some((r) => str(r.character) !== null);
      if (!anyCharField) unknown.push({ field: "character", why: "Journalator 记录没有角色字段，包含本账号全部角色" });
      let rows = all.map((r): Obj & { t: number | null } => ({ ...r, t: tpTime(r.time) }))
        .filter((r) => (!anyCharField || charLabelMatches(r.character, char))
          && (!kind || String(r.kind).toLowerCase() === kind)
          && (since === undefined || (r.t !== null && r.t >= since)) && (until === undefined || (r.t !== null && r.t <= until))
          && (!match || match(num(r.itemID ?? r.id), str(r.itemName))));
      rows.sort((a, b) => (a.t ?? 0) - (b.t ?? 0));
      if ((p.order ?? "desc") === "desc") rows = rows.reverse();
      const { items, page } = paginate(rows, (p.offset as number) ?? 0, (p.limit as number) ?? DEFAULT_LIMIT);
      const shaped = items.map((r) => {
        const out: Obj = { ...r, t: iso(r.t) };
        delete out.time;
        delete out.itemLink;
        for (const k of JOURNAL_MONEY_FIELDS) if (num(r[k]) !== null) out[k] = money(r[k]);
        return out;
      });
      return { data: shaped, page, sources: logs.slice(0, 1).map(tpRef), unknown };
    },
  },
  {
    name: "economy.merchants", group: "economy", scope: "character",
    title: { zh: "商人货物", en: "Merchant inventories" },
    description: {
      zh: "打开过的商人 NPC 及其货物（价格、堆叠、库存、特殊货币花费），最多 80 个。可按商人名或物品查找“哪里能买到 X”。",
      en: "Merchant NPCs you have opened and their wares (price, stack, stock, extended cost), up to 80. Filter by merchant name or item to find where X is sold.",
    },
    params: { npc: { type: "string", description: "商人名称子串 / merchant name substring" }, ...ITEM_PARAM },
    handler(ctx, p) {
      const s = readSnap(ctx, "merchants");
      if (!s.data) return missingResult("merchants");
      const npcs = isObj(s.data.npcs) ? s.data.npcs : {};
      const match = itemFilter(ctx, p.item as string | undefined);
      const out = Object.entries(npcs).filter(([, v]) => isObj(v) && includesText(v.name, p.npc as string | undefined)).map(([id, v]) => {
        const n = v as Obj;
        const items = withItemNames(ctx, objs(n.items)).filter((it) => !match || match(num(it.id), str(it.name))).map((it) => ({ ...it, price: money(it.price) }));
        return { npcID: /^\d+$/.test(id) ? Number(id) : id, name: n.name ?? null, seenAt: iso(num(n.t)), items };
      }).filter((n) => !match || n.items.length > 0);
      return { data: { merchants: out, count: out.length, changedAt: iso(s.row!.changedAt) }, sources: [s.ref!] };
    },
  },
];
/** Auctionator history rows [unixDay, high, low, available] -> readable objects, newest first. */
function historyView(h: unknown): Obj[] {
  if (!Array.isArray(h)) return [];
  return h.filter(Array.isArray).map((r) => ({ day: iso(tpTime(r[0])), high: money(r[1]), low: money(r[2]), available: num(r[3]) })).reverse();
}
