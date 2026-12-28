// Synthetic but design-conformant (design.md 4.2/4.3) data for capability tests.
import type { CharacterRow, EventRow, ItemInfo, SnapshotRow, ThirdPartyRow } from "../../src/core/types.ts";
import type { FakeData } from "./fake.ts";

export const NOW = Date.UTC(2026, 11, 27, 7, 0, 0) / 1000;
export const MAIN = "Player-4401-0A1B2C3D";
export const ALT = "Player-4401-0A1B2C3E";
const H = 3600;
export const T0 = NOW - 4 * H; // session 1 start

function char(key: string, name: string, level: number, lastSeen: number): CharacterRow {
  return { key, source: "pc", account: "ACCT", realmDir: "95", name, realm: "无限", class: "PRIEST", className: "牧师", race: "Human", faction: "Alliance", level, region: 5, firstSeen: NOW - 30 * 86400, lastSeen };
}

function snap(c: string, kind: string, data: unknown, capturedAt = NOW - H, origin: "saved" | "live" = "saved"): SnapshotRow {
  return { char: c, kind, capturedAt, changedAt: capturedAt - 60, origin, ingestedAt: NOW - 60, data };
}

function item(id: number, name: string, quality: number, extra: Partial<ItemInfo> = {}): ItemInfo {
  return { id, name, quality, itemLevel: 5, reqLevel: 0, type: "商品", subType: "布料", equipLoc: null, sellPrice: 10, stack: 20, bind: 0, seen: NOW - 86400, ...extra };
}

export function buildFixture(): FakeData {
  let seq = 0;
  const events: EventRow[] = [];
  const ev = (stream: string, t: number, data: Record<string, unknown>, c = MAIN) => events.push({ char: c, stream, install: "abc123abc123", seq: ++seq, t, origin: "saved", data });
  // session 3 (short, yesterday)
  ev("session", NOW - 30 * H, { ev: "login", money: 100000, xp: 10, level: 41, zone: "暴风城" });
  ev("session", NOW - 30 * H + 300, { ev: "logout", money: 100000, xp: 10, level: 41, zone: "暴风城" });
  // session 1: 2 h in Westfall, Deadmines run inside, level-up at +1 h
  ev("session", T0, { ev: "login", money: 100000, xp: 100, level: 41, zone: "西部荒野" });
  ev("zone", T0 + 5, { mapID: 52, zone: "西部荒野", subzone: "月溪镇" });
  ev("money", T0 + 600, { delta: 1000, total: 101000, ctx: "loot", zone: "西部荒野" });
  ev("xp", T0 + 700, { delta: 500, level: 41, ctx: "kill", zone: "西部荒野" });
  ev("quest", T0 + 1200, { ev: "turnin", id: 176, title: "通缉：霸王老鼠", level: 40, xp: 2000, money: 5000 });
  ev("xp", T0 + 1201, { delta: 2000, level: 41, ctx: "quest", zone: "西部荒野" });
  ev("money", T0 + 1201, { delta: 5000, total: 106000, ctx: "quest", zone: "西部荒野" });
  ev("instance", T0 + 1800, { ev: "enter", instanceID: 36, name: "死亡矿井", type: "party", diff: 1, diffName: "普通", maxPlayers: 5 });
  ev("encounter", T0 + 2400, { ev: "start", id: 1081, name: "艾尔三世", diff: 1, size: 5 });
  ev("encounter", T0 + 2520, { ev: "end", id: 1081, name: "艾尔三世", diff: 1, size: 5, ok: true, dur: 120, meter: { dmg: 50000, heal: 20000, dps: 416 } });
  ev("loot", T0 + 2530, { id: 2589, count: 3, q: 1, zone: "死亡矿井", instance: "死亡矿井", via: "self" });
  ev("loot", T0 + 2540, { id: 1000, count: 1, q: 3, zone: "死亡矿井", instance: "死亡矿井", via: "roll" });
  ev("money", T0 + 2550, { delta: 3000, total: 109000, ctx: "loot", zone: "死亡矿井", instance: "死亡矿井" });
  ev("death", T0 + 3000, { zone: "死亡矿井", instance: "死亡矿井", killer: { npc: 1, id: 639, name: "艾弗里亚船长" } });
  ev("level", T0 + H, { level: 42, played: 500000 });
  ev("instance", T0 + 4500, { ev: "leave", instanceID: 36, name: "死亡矿井", type: "party", diff: 1, diffName: "普通", maxPlayers: 5 });
  ev("xp", T0 + 5000, { delta: 1500, level: 42, ctx: "kill", zone: "西部荒野" });
  ev("money", T0 + 5400, { delta: -2000, total: 107000, ctx: "repair", zone: "西部荒野" });
  ev("money", T0 + 5500, { delta: 100000, total: 207000, ctx: "mail", zone: "西部荒野" });
  ev("money", T0 + 5550, { delta: 50000, total: 257000, ctx: "trade", zone: "西部荒野" });
  ev("money", T0 + 5560, { delta: -50000, total: 207000, ctx: "trade", zone: "西部荒野" });
  ev("skillup", T0 + 5600, { skill: "裁缝", from: 99, to: 100 });
  ev("craft", T0 + 5600, { spell: 2963, item: 2996, count: 1, prof: "裁缝" });
  ev("rep", T0 + 5700, { id: 72, name: "暴风城", delta: 250, standing: 6, value: 9250 });
  ev("auction", T0 + 5800, { ev: "post", id: 2996, count: 5, price: 1200 });
  ev("session", T0 + 2 * H, { ev: "logout", money: 207000, xp: 1500, level: 42, zone: "西部荒野" });
  // session 2: login 90 min ago, reload, no logout yet (still open)
  ev("session", NOW - 1.5 * H, { ev: "login", money: 207000, xp: 1500, level: 42, zone: "赤脊山" });
  ev("zone", NOW - 1.5 * H + 5, { mapID: 49, zone: "赤脊山", subzone: "湖畔镇" });
  ev("session", NOW - 1.4 * H, { ev: "reload", money: 207000, xp: 1500, level: 42, zone: "赤脊山" });
  ev("xp", NOW - 1.2 * H, { delta: 3000, level: 42, ctx: "kill", zone: "赤脊山" });
  ev("quest", NOW - 3000, { ev: "turnin", id: 999, title: "测试任务", level: 42, xp: 0, money: 0 });
  ev("money", NOW - H, { delta: 4000, total: 211000, ctx: "vendor", zone: "赤脊山" });

  const bagsMain = {
    bags: [
      { bag: 0, size: 16, free: 13, family: 0, items: [{ slot: 1, id: 2589, count: 10 }, { slot: 2, id: 6948, count: 1, bound: true }, { slot: 3, id: 99999, count: 1, n: "未知宝箱", q: 2 }] },
      { bag: 1, size: 6, free: 6, family: 0, items: [] },
    ],
    money: 211000,
  };
  const snapshots: SnapshotRow[] = [
    snap(MAIN, "player", {
      name: "莱恩", realm: "无限", guid: MAIN, class: "PRIEST", className: "牧师", race: "Human", raceName: "人类", sex: 3, faction: "Alliance",
      level: 42, xp: 4500, xpMax: 90000, rested: 1000, resting: false, money: 211000, zone: "赤脊山", subzone: "湖畔镇", mapID: 49,
      guild: { name: "永恒之桥", rank: "成员", rankIndex: 3 }, region: 5, portal: "CN", locale: "zhCN", build: { version: "1.60.1", build: 60001, interface: 16001 }, dead: false, ghost: false,
    }),
    snap(MAIN, "played", { total: 600000, level: 3600 }, NOW - 2 * 86400),
    snap(MAIN, "__errors", [{ t: NOW - 7200, kind: "stats", err: "attempt to index nil" }, { t: NOW - 3600, kind: "auras", err: "secret value", combat: true }]),
    snap(MAIN, "equipment", { slots: [{ id: 1000, n: "船长之剑", q: 3, l: 25, dur: { cur: 30, max: 60 } }, null, { id: 1001, dur: { cur: 50, max: 50 } }], repairCost: 1234 }),
    snap(MAIN, "bags", bagsMain),
    snap(MAIN, "bank", { bags: [{ bag: -1, size: 24, free: 23, items: [{ slot: 1, id: 2589, count: 6 }] }], purchasedSlots: 1, openedAt: NOW - 5 * 86400 }, NOW - 5 * 86400),
    snap(MAIN, "mail", { mails: [{ idx: 1, kind: "auction", money: 5000, days: 29.5, items: [] }, { idx: 2, kind: "ownAlt", money: 0, days: 10, items: [{ id: 2589, count: 4 }] }] }),
    snap(MAIN, "guildbank", { guild: "永恒之桥", tabs: [{ index: 1, name: "材料", items: [{ slot: 1, id: 2589, count: 99 }] }] }, NOW - 10 * 86400),
    snap(MAIN, "quests", { entries: [
      { header: true, title: "赤脊山" },
      { id: 125, title: "山中的狼", level: 41, complete: true, objectives: [{ text: "狼", type: "monster", done: true, have: 10, need: 10 }] },
      { id: 126, title: "强盗之死", level: 42, complete: false, objectives: [{ text: "强盗", type: "monster", done: false, have: 3, need: 8 }] },
    ] }),
    snap(MAIN, "questsDone", { ids: [1, 2, 176] }),
    snap(MAIN, "skills", { lines: [
      { name: "专业", header: true }, { name: "裁缝", rank: 100, max: 150, kind: "profession" }, { name: "附魔", rank: 80, max: 150, kind: "profession" },
      { name: "烹饪", rank: 50, max: 75, kind: "secondary" }, { name: "法杖", rank: 200, max: 210, kind: "weapon" },
    ] }),
    snap(MAIN, "prof.裁缝", { name: "裁缝", rank: 100, max: 150, recipes: [
      { name: "布料", type: "header" },
      { name: "亚麻布卷", spell: 2963, item: 2996, type: "trivial", avail: 10, reagents: [{ id: 2589, count: 2, n: "亚麻布" }] },
      { name: "羊毛布卷", spell: 2964, item: 2997, type: "optimal", avail: 0, reagents: [{ id: 2592, count: 3 }] },
    ] }),
    snap(MAIN, "reputation", { factions: [{ id: 72, name: "暴风城", standing: 6, min: 9000, max: 21000, value: 9250 }, { id: 47, name: "铁炉堡", standing: 5, min: 3000, max: 9000, value: 3000 }] }),
    snap(MAIN, "talents", { activeGroup: 1, numGroups: 1, unspent: 0, groups: [{ group: 1, trees: [{ name: "暗影", spent: 33, nodes: [] }] }] }),
    snap(MAIN, "stats", { attrs: { int: { base: 100, eff: 150 } }, hp: 2000, mp: 3000, armor: 500, melee: {}, spell: { crit: {} }, def: {} }),
    snap(MAIN, "spellbook", { tabs: [{ name: "暗影", spells: [{ id: 589, n: "暗言术：痛", rank: "等级 5" }, { id: 15407, n: "精神鞭笞" }] }] }),
    snap(MAIN, "lockouts", { list: [{ name: "死亡矿井", lockId: 1, resetAt: NOW + 86400, diff: 1, raid: false, bosses: [{ n: "艾尔三世", killed: true }, { n: "船长", killed: false }] }, { name: "旧本", resetAt: NOW - 10, bosses: [] }] }),
    snap(MAIN, "travel", { bind: "湖畔镇", hearthCD: { left: 1800, ready: false } }, NOW - 600),
    snap(MAIN, "exploration", { maps: { "52": { name: "西部荒野", explored: [1, 2, 3], t: NOW - 86400 }, "49": { name: "赤脊山", explored: [4], t: NOW - 3600 } } }),
    snap(MAIN, "auctions", { house: "faction", listings: [{ id: 2996, count: 5, buyout: 1200, bid: 1000, timeLeft: 3 }] }),
    snap(MAIN, "merchants", { npcs: { "1250": { name: "商人艾尔", t: NOW - 86400, items: [{ id: 2320, price: 10, count: 1, stock: -1 }] } } }),
    snap(MAIN, "achievements", { earned: { "6": { date: NOW - 86400 } }, total: 1 }),
    snap(MAIN, "auras", { buffs: [{ id: 1243, n: "真言术：韧", count: 1, dur: 1800, left: 1200, self: true }], debuffs: [] }, NOW - 30, "live"),
    snap(ALT, "player", { name: "小号", level: 20, money: 5000, zone: "闪金镇", class: "MAGE", race: "Gnome" }, NOW - 3 * 86400),
    snap(ALT, "bags", { bags: [{ bag: 0, size: 16, free: 15, items: [{ slot: 1, id: 2589, count: 5 }] }], money: 5000 }, NOW - 3 * 86400),
    snap(ALT, "guildbank", { guild: "永恒之桥", tabs: [{ index: 1, name: "材料", items: [{ slot: 1, id: 2589, count: 20 }] }] }, NOW - 2 * 86400),
  ];
  const versions: SnapshotRow[] = [
    { ...snap(MAIN, "bags", { ...bagsMain, money: 100000, bags: [{ bag: 0, size: 16, free: 14, items: [{ slot: 1, id: 2589, count: 4 }] }] }, NOW - 2 * 86400), changedAt: NOW - 2 * 86400 },
    { ...snap(MAIN, "bags", bagsMain), changedAt: NOW - H },
  ];
  const items: ItemInfo[] = [
    item(2589, "亚麻布", 1), item(2996, "亚麻布卷", 1), item(2592, "羊毛布", 1), item(6948, "炉石", 1, { stack: 1, sellPrice: 0 }),
    item(1000, "船长之剑", 3, { itemLevel: 25, equipLoc: "INVTYPE_WEAPON" }), item(2320, "粗线", 1),
  ];
  const tp = (addon: string, key: string, data: unknown): ThirdPartyRow => ({ source: "pc", addon, key, capturedAt: NOW - 2 * H, data });
  const thirdParty: ThirdPartyRow[] = [
    tp("auctionator", "ACCT/prices/PvE Alliance", { realmKey: "PvE Alliance", realm: "PvE", faction: "Alliance", house: "faction", items: {
      "2589": { itemId: 2589, min: 50, day: Math.floor((NOW - 86400) / 86400), history: [[Math.floor(NOW / 86400) - 2, 60, 55, 100], [Math.floor(NOW / 86400) - 1, 52, 50, 80]] },
      "2996": { itemId: 2996, min: 300, day: Math.floor((NOW - 3 * 86400) / 86400), history: [] },
      "gr:9841:11": { itemId: 9841, min: 9999, day: Math.floor(NOW / 86400), history: [] },
    } }),
    tp("auctionator", "ACCT/prices/PvE Neutral", { realmKey: "PvE Neutral", realm: "PvE", faction: "Neutral", house: "neutral", items: { "2589": { itemId: 2589, min: 80, day: Math.floor((NOW - 86400) / 86400), history: [] } } }),
    tp("auctionator", "ACCT/prices/PvE Horde", { realmKey: "PvE Horde", realm: "PvE", faction: "Horde", house: "faction", items: { "2589": { itemId: 2589, min: 10, day: Math.floor(NOW / 86400), history: [] } } }),
    tp("journalator", "ACCT/logs", { archives: 0, kinds: {
      Invoices: [{ time: NOW - 86400, character: "莱恩", realm: "PvE", faction: "Alliance", invoiceType: "seller", itemName: "亚麻布卷", count: 5, value: 1200 }, { time: NOW - 86000, character: "小号", realm: "PvE", faction: "Alliance", invoiceType: "seller", itemName: "铜矿", count: 1, value: 50 }],
      Vendoring: [{ time: NOW - 2 * 86400, character: "莱恩", realm: "PvE", faction: "Alliance", vendorType: "buy", itemName: "粗线", count: 20, unitPrice: 10 }],
    } }),
    tp("questie", `ACCT/char/${MAIN}`, { charKey: "莱恩 无限", guid: MAIN, completed: [1, 2, 176], tracked: [126], journey: [{ t: NOW - 86400, event: "Quest", subType: "Complete", quest: 176, level: 41, newLevel: null }] }),
    tp("instancelog", "ACCT/db", { version: 1, ruleVersion: 1, rule: { limit: 5, window: 60, scope: "account", who: null, start: null },
      entries: [{ char: "莱恩", name: "死亡矿井", key: 36, t: NOW - 1800, left: NOW - 600, seen: NOW - 600, inside: false, why: null }, { char: "小号", name: "怒焰裂谷", key: 389, t: NOW - 86400, left: null, seen: null, inside: false, why: null }],
      refusals: [] }),
    tp("skillupforever", "ACCT/db", { professionIDs: { 裁缝: 197 }, trainer: { "197": { "2963": { cost: 10, values: [1], side: null }, "2964": { cost: 100, values: [75], side: null } } },
      trainerRanks: {}, vendorPrices: {}, sellers: {}, learned: { "莱恩-95": [2963] }, observed: {}, routeTargets: {} }),
  ];
  return {
    characters: [char(MAIN, "莱恩", 42, NOW - H), char(ALT, "小号", 20, NOW - 3 * 86400)],
    snapshots, versions, events, items, spells: [{ id: 589, name: "暗言术：痛", rank: "等级 5" }, { id: 2963, name: "亚麻布卷", rank: null }], thirdParty,
    sourceStates: [{ id: "pc", kind: "local", capture: "offline", hello: null, game: { running: false, names: [], checkedAt: NOW * 1000 }, lastSyncAt: NOW - 60, lastSyncResult: null, error: null }],
  };
}