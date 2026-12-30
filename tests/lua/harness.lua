-- Runs the ForeverBridge addon against the mock client (mock_wow.lua) through two UI sessions, asserts on
-- ForeverBridgeDB and writes the fixtures the Bun service tests read:
--   tests/fixtures/generated/ForeverBridge.lua  (SavedVariables as the client writes them)
--   tests/fixtures/generated/General.log        (the client log with the live channel lines)
-- Usage: luajit tests/lua/harness.lua [outDir]. Exits 1 on any failed check.

local here = (arg and arg[0] or ""):match("^(.*)[/]") or "."
package.path = here .. "/?.lua;" .. package.path
local ROOT = here .. "/../.."
local ADDON = ROOT .. "/addon/ForeverBridge"
local OUT = arg and arg[1] or (ROOT .. "/tests/fixtures/generated")

local mock = require("mock_wow")
local svw = require("sv_writer")
local CRLF = string.char(13, 10)

local failures, checks = {}, 0
local function check(ok, msg)
  checks = checks + 1
  if not ok then failures[#failures + 1] = msg; print("FAIL " .. msg) end
end
local function eq(a, b, msg) check(a == b, msg .. " (got " .. tostring(a) .. ", want " .. tostring(b) .. ")") end

local function tocFiles()
  local list = {}
  for line in io.lines(ADDON .. "/ForeverBridge.toc") do
    line = line:gsub("%s+$", "")
    if line ~= "" and not line:match("^##") then list[#list + 1] = line end
  end
  return list
end

local G = _G
local logLines = {} -- General.log text lines across both sessions

-- Loads the addon like the client: every TOC file gets (addonName, namespace).
local function loadAddon()
  local ns = {}
  for _, file in ipairs(tocFiles()) do
    local chunk = assert(loadfile(ADDON .. "/" .. file))
    chunk("ForeverBridge", ns)
  end
  return ns
end

local function stamp(clock)
  local t = mock.EPOCH0 + (clock - 1000)
  local whole = math.floor(t)
  return os.date("!%m/%d %H:%M:%S", whole + mock.TZ) .. string.format(".%03d", math.floor((t - whole) * 1000))
end

local function flushLog(W)
  for _, row in ipairs(W.log) do
    logLines[#logLines + 1] = stamp(row.t) .. "  " .. (row.console and row.line or "[N][Lua] " .. row.line)
  end
  W.log = {}
end

local function console(W, text) W.log[#W.log + 1] = { t = W.clock, line = text, console = true } end

local function snap(kind) return ForeverBridgeDB.chars[mock.world().guid].snap[kind] end
local function rows(stream)
  local h = ForeverBridgeDB.chars[mock.world().guid].hist[stream]
  return h and h.rows or {}
end
local function lastRow(stream) local r = rows(stream); local best; for _, x in pairs(r) do if not best or x.seq > best.seq then best = x end end return best end
local function find(stream, pred) for _, r in pairs(rows(stream)) do if pred(r) then return r end end end

local function chat(event, msg, guid)
  mock.fire(event, msg, "", "", "", "", "", 0, 0, "", 0, 1, guid)
end

local function slash(text) G.SlashCmdList.FOREVERBRIDGE(text) end

---------------------------------------------------------------- session 1: first login with live channel

math.randomseed(20261227) -- reproducible session tokens in the fixture
local W = mock.reset()
mock.install(G)
local ALT = "Player-4701-0A1B2C40"
-- The account already has an older character (an alt) saved by an earlier session.
ForeverBridgeDB = { schema = 1, addon = "1.0.0", install = "a1b2c3d4e5f6",
  settings = { live = false, pad = 25, debug = false, macroBodies = false }, items = {}, spells = {},
  chars = { [ALT] = { meta = { name = "莱娜", realm = "无尽之海", class = "MAGE", race = "Human", faction = "Alliance",
    level = 20, region = 5, portal = "CN", locale = "zhCN", firstSeen = mock.EPOCH0 - 86400 * 3, lastSeen = mock.EPOCH0 - 86400,
    lastLogout = mock.EPOCH0 - 86400 }, seq = 2,
    snap = { player = { t = mock.EPOCH0 - 86400, c = mock.EPOCH0 - 86400, d = { name = "莱娜", realm = "无尽之海", level = 20, money = 5000 } } },
    hist = { session = { head = 3, n = 200, rows = { { seq = 1, t = mock.EPOCH0 - 90000, ev = "login", money = 4000, level = 20 },
      { seq = 2, t = mock.EPOCH0 - 86400, ev = "logout", money = 5000, level = 20 } } } } } } }

local ns = loadAddon()
mock.fire("ADDON_LOADED", "ForeverBridge")
mock.fire("PLAYER_LOGIN")
mock.fire("PLAYER_ENTERING_WORLD", true, false)
mock.advance(6)

local DB = ForeverBridgeDB
eq(DB.schema, 1, "schema")
eq(DB.install, "a1b2c3d4e5f6", "install kept from SV")
local me = DB.chars[W.guid]
check(me ~= nil, "character record keyed by GUID")
eq(me.meta.name, "莱恩", "meta.name")
eq(me.meta.region, 5, "meta.region")
eq(lastRow("session").ev, "login", "session login row")
for _, kind in ipairs({ "player", "equipment", "bags", "quests", "skills", "reputation", "talents", "legacy", "stats",
  "auras", "currencies", "spellbook", "actionbars", "pvp", "collections", "titles", "travel", "exploration", "group" }) do
  check(snap(kind) and snap(kind).d, "snapshot after full sync: " .. kind)
end
check(snap("pet") == nil, "no pet snapshot for a priest")
eq(snap("player").d.money, 1234567, "player money")
eq(snap("player").d.guild.name, "测试公会", "own guild name")
eq(#snap("talents").d.groups[1].trees, 3, "talents split into three trees")
eq(snap("talents").d.groups[1].trees[3].spent, 11, "third tree points")
eq(snap("talents").d.groups[1].trees[3].name, "暗影", "tree title from group display info")
eq(snap("talents").d.groups[1].trees[1].name, "戒律", "0-based orderIndex maps to the first tree")
eq(#snap("legacy").d.trees, 3, "legacy trees")
eq(snap("legacy").d.points.available, 3, "legacy currency 4225")
eq(snap("equipment").d.slots[1].ench, 2588, "head enchant from item string")
eq(snap("equipment").d.slots[1].s, "item:16693:2588", "item string without link wrapper, trailing zero fields trimmed")
eq(snap("equipment").d.slots[4].sfx, 1199, "weapon random suffix")
eq(snap("quests").d.entries[3].objectives[1].text, nil, "player-linked objective text dropped")
eq(snap("quests").d.entries[1].id, 9, "quests sorted by header then id")
eq(snap("titles").d.known[1].name, "上士", "title trimmed")
eq(snap("auras").d.buffs[2].self, false, "other caster recorded as not self, no name")
check(snap("skills").d.lines[2].kind == "profession", "skill kind from header")
eq(snap("actionbars").d.macros[1].body, nil, "macro body omitted by default")
check(DB.items[16693] and DB.items[16693].n == "虔诚之冠", "item cache filled")
check(DB.spells[10938] ~= nil, "spell cache filled from auras")
check(snap("lockouts") ~= nil, "lockouts after RequestRaidInfo answer")

-- Live channel on, small padding for a small fixture.
slash("pad 1")
slash("live on")
check(DB.settings.live == true, "live on")
check(W.chat[#W.chat]:find("实时通道已打开", 1, true) ~= nil, "live on message")
local warned = false
for _, m in ipairs(W.chat) do if m:find("国服", 1, true) then warned = true end end
check(warned, "China risk warning printed")
mock.advance(3)
check(W.log[1] and W.log[1].line:match("^FBR1 %x+ 1 hello 1/1 %d+ {") ~= nil, "hello line first")
flushLog(W)

-- The client reorders the quest log while objectives update: the snapshot must not count that as a change.
do
  local before = snap("quests").c
  local q = W.quests
  q[2], q[3] = q[3], q[2]
  mock.advance(5)
  mock.fire("QUEST_LOG_UPDATE")
  mock.advance(3)
  eq(snap("quests").c, before, "reordered quest log is not a change")
  q[2], q[3] = q[3], q[2]
  mock.fire("QUEST_LOG_UPDATE")
  mock.advance(3)
  flushLog(W)
end

-- Padding: a routine record (position) waits ~30 s; a history row (loot) pulls the padding forward.
do
  local function pads() local n = 0; for _, r in ipairs(W.log) do if r.line:match("^FBRP") then n = n + 1 end end return n end
  mock.advance(40); flushLog(W)
  W.mapX = (W.mapX or 0.5) + 0.05
  ns.publish("s.position", { t = time(), c = time(), d = { x = 1 } })
  mock.advance(5)
  eq(pads(), 0, "no padding within 5 s of a routine record")
  mock.advance(30)
  check(pads() > 0, "routine record padded within ~30 s")
  flushLog(W); mock.advance(40); flushLog(W)
  ns.publish("s.position", { t = time(), c = time(), d = { x = 2 } })
  mock.advance(1)
  ns.addHist("loot", { id = 4306, count = 1, via = "self" }) -- a real history row: saved and live agree
  mock.advance(3)
  check(pads() > 0, "news pulls the padding forward")
  flushLog(W)
  -- A kill burst: rep, money and bags within a few seconds share padding bursts at most every 5 s.
  local bursts, inPad = 0, false
  for k = 1, 4 do
    ns.addHist("rep", { id = 529, name = "银色黎明", delta = 5 })
    mock.advance(1)
  end
  mock.advance(8)
  for _, r in ipairs(W.log) do
    local p = r.line:match("^FBRP") ~= nil
    if p and not inPad then bursts = bursts + 1 end
    inPad = p
  end
  check(bursts >= 1 and bursts <= 2, "four records in 4 s give at most 2 padding bursts (got " .. bursts .. ")")
  flushLog(W)
end

-- Combat: bag changes wait until combat ends.
local bagsC = snap("bags").c
mock.advance(2)
mock.setCombat(true)
W.bags[0].items[7] = { 2770, 3 }
mock.fire("BAG_UPDATE_DELAYED")
mock.advance(2)
eq(snap("bags").c, bagsC, "bags deferred in combat")

-- Own loot from a creature, a party member's loot (ignored), coin loot and a kill.
local lootBefore = 0; for _ in pairs(rows("loot")) do lootBefore = lootBefore + 1 end
W.lootSource = "Creature-0-4701-0-1-1234-0000ABCD"
mock.fire("LOOT_OPENED")
chat("CHAT_MSG_LOOT", "你获得了物品：" .. mock.link(2770, "铜矿石", 1) .. "x3。", W.guid)
chat("CHAT_MSG_LOOT", "队友朱迪获得了物品：" .. mock.link(2589, "亚麻布", 1) .. "。", "Player-4701-0F0F0F0F")
chat("CHAT_MSG_MONEY", "你拾取了" .. "1银币35铜币")
W.money = W.money + 135
mock.fire("PLAYER_MONEY")
chat("CHAT_MSG_COMBAT_XP_GAIN", "迷菲亚盗贼死亡，你获得了150点经验值。")
W.xp, W.rest = W.xp + 150, W.rest - 75
mock.fire("PLAYER_XP_UPDATE", "player")
mock.fire("LOOT_CLOSED")
mock.advance(1)
local loot = lastRow("loot")
eq(loot and loot.id, 2770, "own loot id")
eq(loot and loot.count, 3, "own loot count")
eq(loot and loot.src and loot.src.npc, 1234, "loot source creature id")
local lootAfter = 0; for _ in pairs(rows("loot")) do lootAfter = lootAfter + 1 end
eq(lootAfter - lootBefore, 1, "party member loot ignored")
eq(loot and loot.n, "铜矿石", "loot row carries the item name")
-- A roll line that starts with a loot-history number, like the Forever client writes it.
do
  local fmt = G.LOOT_ROLL_YOU_WON
  G.LOOT_ROLL_YOU_WON = "|HlootHistory:%d|h[拾取]|h：你赢得了：%s"
  if ns.resetPatterns then ns.resetPatterns() end
  chat("CHAT_MSG_LOOT", "|HlootHistory:102611459|h[拾取]|h：你赢得了：" .. mock.link(99001, "未缓存的戒指", 3) .. "", W.guid)
  local rolled = lastRow("loot")
  local receipt = "你获得了物品：" .. mock.link(99001, "未缓存的戒指", 3) .. "。"
  chat("CHAT_MSG_LOOT", receipt, W.guid)
  eq(lastRow("loot").seq, rolled.seq, "roll and its receipt count once")
  G.LOOT_ROLL_YOU_WON = fmt
  mock.advance(1)
  local won = lastRow("loot")
  eq(won.id, 99001, "roll won: item id from the link, not the history number")
  eq(won.via, "roll", "roll won via")
  eq(won.n, "未缓存的戒指", "name from the link when item info is not loaded")
  chat("CHAT_MSG_LOOT", receipt, W.guid)
  check(lastRow("loot").seq > rolled.seq, "another identical item is not suppressed")
end
eq(lastRow("money").ctx, "loot", "money from loot")
eq(lastRow("money").delta, 135, "money delta")
eq(lastRow("xp").ctx, "kill", "xp from kill")
eq(lastRow("xp").rested, 75, "rested part of xp")
-- Forever order: PLAYER_MONEY first, then the coin chat line, no loot window.
do
  mock.advance(3)
  W.money = W.money + 507
  mock.fire("PLAYER_MONEY")
  chat("CHAT_MSG_MONEY", "你拾取了" .. "5银币7铜币")
  mock.advance(3)
  eq(lastRow("money").delta, 507, "late coin line: delta")
  eq(lastRow("money").ctx, "loot", "coin line after PLAYER_MONEY is still loot")
  mock.advance(3)
  W.money = W.money + 294
  mock.fire("PLAYER_MONEY")
  mock.advance(0.7)
  chat("CHAT_MSG_MONEY", "你拾取了" .. "2银币94铜币。")
  mock.advance(3)
  eq(lastRow("money").ctx, "loot", "coin line with punctuation, 0.7 s late, is loot")
  -- Raid kill: the coin line arrives 1.5 s after PLAYER_MONEY.
  mock.advance(3)
  W.money = W.money + 12227
  mock.fire("PLAYER_MONEY")
  mock.advance(1.5)
  chat("CHAT_MSG_MONEY", "你拾取了" .. "1金币22银币27铜币")
  mock.advance(3)
  eq(lastRow("money").delta, 12227, "raid coin line: delta")
  eq(lastRow("money").ctx, "loot", "coin line 1.5 s after PLAYER_MONEY is still loot")
end

-- Hidden auras while a boss fight hides them: the last snapshot stays, marked hidden.
mock.setCombat(false)
mock.advance(2)
check(snap("bags").c > bagsC, "bags collected after combat")
W.hidden.auras = true
local auraC = snap("auras").c
mock.fire("UNIT_AURA", "player")
mock.advance(2)
eq(snap("auras").hidden, true, "auras hidden flag")
eq(snap("auras").c, auraC, "hidden auras keep last data")
W.hidden.auras = nil
W.hidden.stats = true
mock.fire("UNIT_STATS", "player")
mock.advance(2)
eq(snap("stats").hidden, true, "hidden stats keep last snapshot")
check(snap("stats").d.attrs.str ~= nil, "stats data retained while hidden")
W.hidden.stats = nil
mock.fire("UNIT_STATS", "player")
mock.fire("UNIT_AURA", "player")
mock.advance(2)
eq(snap("stats").hidden, nil, "stats readable again")

-- Skill, reputation and quest events.
chat("CHAT_MSG_SKILL", "你的急救技能提高到了271。")
W.skills[5][3] = 271
console(W, "[N][Console] Skill 129 increased from 270 to 271")
chat("CHAT_MSG_COMBAT_FACTION_CHANGE", "你在暴风城中的声望值提高了250点。")
mock.advance(1)
eq(lastRow("skillup").from, 270, "skillup from")
eq(lastRow("skillup").to, 271, "skillup to")
eq(lastRow("rep").id, 72, "rep faction id from snapshot")
eq(lastRow("rep").delta, 250, "rep delta")

W.quests[2].complete = true
W.quests[2].objectives[1].finished, W.quests[2].objectives[1].numFulfilled = true, 10
mock.fire("QUEST_LOG_UPDATE")
mock.advance(2)
check(find("quest", function(r) return r.ev == "complete" and r.id == 9 end), "quest complete row")
mock.fire("QUEST_TURNED_IN", 22, 1200, 500)
table.remove(W.quests, 3)
W.money, W.xp = W.money + 500, W.xp + 1200
mock.fire("PLAYER_MONEY")
mock.fire("PLAYER_XP_UPDATE", "player")
mock.fire("QUEST_REMOVED", 22)
mock.advance(2)
local turnin = find("quest", function(r) return r.ev == "turnin" end)
eq(turnin and turnin.id, 22, "turn-in row")
eq(turnin and turnin.xp, 1200, "turn-in xp")
check(not find("quest", function(r) return r.ev == "remove" and r.id == 22 end), "no remove row after turn-in")
eq(lastRow("money").ctx, "quest", "money from quest")
eq(lastRow("xp").ctx, "quest", "xp from quest")
table.insert(W.quests, { id = 60, title = "狼的威胁", level = 15, complete = false, objectives = {} })
mock.fire("QUEST_ACCEPTED", 60)
G.C_QuestLog.SetAbandonQuest(151)
G.C_QuestLog.AbandonQuest()
mock.advance(3)
check(find("quest", function(r) return r.ev == "accept" and r.id == 60 and r.title == "狼的威胁" end), "accept row")
check(find("quest", function(r) return r.ev == "abandon" and r.id == 151 end), "abandon row")
local done = snap("questsDone").d.ids
check(done[#done] == 783 or (function() for _, id in ipairs(done) do if id == 22 then return true end end end)(), "questsDone includes turn-in")

-- Merchant with repair.
W.npc = { guid = "Creature-0-4701-0-1-5512-00000ABC", name = "商人凯特" }
mock.fire("MERCHANT_SHOW")
mock.advance(1)
eq(snap("equipment").d.repairCost, 2345, "repair cost while merchant open")
G.RepairAllItems()
mock.advance(1)
eq(lastRow("money").ctx, "repair", "repair money context")
eq(lastRow("money").delta, -2345, "repair delta")
check(snap("merchants").d.npcs[5512] and #snap("merchants").d.npcs[5512].items == 3, "merchant items")
-- A purchase: the item is a pushed line (not loot); the money of the last purchase lands after the window closed.
G.BuyMerchantItem(1, 1)
chat("CHAT_MSG_LOOT", "你得到了物品：" .. mock.link(159, "清凉的泉水", 1) .. "。", W.guid)
mock.advance(0.2)
eq(lastRow("loot").via, "vendor", "bought item is via=vendor, not pushed loot")
mock.fire("MERCHANT_CLOSED")
W.money = W.money - W.pendingBuy; W.pendingBuy = 0
mock.fire("PLAYER_MONEY")
mock.advance(0.5)
eq(lastRow("money").ctx, "vendor", "money just after the merchant closed is vendor")
W.npc = nil

-- Bank with an item whose info loads late.
mock.fire("BANKFRAME_OPENED")
mock.advance(4)
check(snap("bank") and #snap("bank").d.bags == 2, "bank tabs read")
eq(snap("bank").d.purchasedSlots, 2, "bank purchased tabs")
check(DB.items[7076] and DB.items[7076].n == "大地精华", "late item info cached after GET_ITEM_INFO_RECEIVED")
mock.fire("BANKFRAME_CLOSED")

-- Mail: auction result, own alt, another player, an NPC.
W.mail = {
  { sender = "拍卖行", subject = "拍卖成功：亚麻布", money = 950, days = 29.5, canReply = false,
    invoice = { type = "seller", item = "亚麻布", player = "买家小王", bid = 1000, buyout = 1000, deposit = 30, fee = 50 } },
  { sender = "莱娜", subject = "给你的", days = 3, canReply = true, items = { { 2840, 20 } } },
  { sender = "陌生人甲", subject = "私信内容", money = 100, days = 2, canReply = true },
  { sender = "雷吉纳德·索斯", subject = "任务奖励", days = 30, canReply = false, items = { { 858, 2 } } },
}
mock.fire("MAIL_SHOW")
mock.fire("MAIL_INBOX_UPDATE")
mock.advance(2)
local mails = snap("mail").d.mails
eq(#mails, 4, "mail count")
eq(mails[1].kind, "auction", "auction mail kind")
eq(mails[1].auctionResult.buyout, 1000, "auction result buyout")
eq(mails[1].title, "拍卖成功：亚麻布", "auction mail title kept")
eq(mails[2].kind, "own", "own alt mail")
eq(mails[2].ownAlt, "莱娜", "own alt name")
eq(mails[3].kind, "player", "player mail kind")
eq(mails[3].title, nil, "player mail subject dropped")
eq(mails[4].kind, "npc", "npc mail kind")
G.TakeInboxMoney(1)
mock.advance(1)
eq(lastRow("money").ctx, "mail", "money from mail")
chat("CHAT_MSG_LOOT", "你得到了物品：" .. mock.link(2840, "铜锭", 1) .. "x20。", W.guid)
mock.advance(1)
eq(lastRow("loot").via, "mail", "item taken from a letter is via=mail, not pushed")
mock.fire("MAIL_CLOSED")

-- In combat a system line can arrive as a secret string; it must be skipped, not compared.
do
  local n0 = 0; for _ in pairs(rows("auction")) do n0 = n0 + 1 end
  local errs0 = snap("__errors") and #snap("__errors").d or 0
  W.secretStrings = { [G.ERR_AUCTION_STARTED] = true }
  chat("CHAT_MSG_SYSTEM", G.ERR_AUCTION_STARTED)
  W.secretStrings = nil
  mock.advance(1)
  local n1 = 0; for _ in pairs(rows("auction")) do n1 = n1 + 1 end
  eq(n1, n0, "secret system line is skipped")
  eq(snap("__errors") and #snap("__errors").d or 0, errs0, "secret system line raises no error")
end

-- Auction house: post, owned list, sold notice.
mock.fire("AUCTION_HOUSE_SHOW")
G.C_AuctionHouse.PostCommodity({ id = 2589 }, 2, 10, 50)
chat("CHAT_MSG_SYSTEM", "拍卖已创建。")
mock.advance(3)
local post = find("auction", function(r) return r.ev == "post" end)
eq(post and post.price, 500, "auction post price")
eq(#rows("auction"), 1, "system post notice not double counted")
eq(snap("auctions").d.listings[1].id, 2589, "owned auction listed")
eq(snap("auctions").d.house, "faction", "auction house kind")
chat("CHAT_MSG_SYSTEM", "你拍卖的亚麻布已经售出。")
mock.fire("AUCTION_HOUSE_CLOSED")
eq(lastRow("auction").ev, "sold", "auction sold row")
eq(lastRow("auction").id, 2589, "sold item resolved by cached name")
-- A commodity purchase: start then confirm; the confirm without arguments still gets item and count.
mock.fire("AUCTION_HOUSE_SHOW")
G.C_AuctionHouse.StartCommoditiesPurchase(14047, 20)
G.C_AuctionHouse.ConfirmCommoditiesPurchase()
mock.advance(1)
local buy = find("auction", function(r) return r.ev == "buy" end)
eq(buy and buy.id, 14047, "auction purchase item")
eq(buy and buy.count, 20, "auction purchase count from the start call")
eq(lastRow("money").ctx, "auction", "purchase money is auction")
mock.fire("AUCTION_HOUSE_CLOSED")

-- Profession window and a craft.
W.tradeskill = "急救"
mock.fire("TRADE_SKILL_SHOW")
mock.advance(1)
local prof = snap("prof.急救")
check(prof and #prof.d.recipes == 2, "learned recipes only")
eq(prof and prof.d.recipes[2].reagents[1].count, 2, "recipe reagent count")
mock.fire("UNIT_SPELLCAST_SUCCEEDED", "player", "Cast-3-4701-0-1-3276-0001", 3276)
chat("CHAT_MSG_LOOT", "你制造了：" .. mock.link(2581, "厚亚麻绷带", 1) .. "。", W.guid)
mock.advance(1)
eq(lastRow("craft").spell, 3276, "craft spell")
eq(lastRow("craft").prof, "急救", "craft profession")
eq(lastRow("loot").via, "created", "created loot")
mock.fire("TRADE_SKILL_CLOSE")
W.tradeskill = nil

-- Trade window: money changes are labelled, the partner is never read.
mock.fire("TRADE_SHOW")
W.money = W.money + 5000
mock.fire("PLAYER_MONEY")
mock.fire("TRADE_CLOSED")
eq(lastRow("money").ctx, "trade", "money from trade")
-- Forever order: the window closes first, then the money of the finished trade (paying for an enchant).
mock.advance(5)
mock.fire("TRADE_SHOW")
mock.fire("TRADE_CLOSED")
W.money = W.money - 3200
mock.fire("PLAYER_MONEY")
mock.advance(1)
eq(lastRow("money").delta, -3200, "payment after trade window closed: delta")
eq(lastRow("money").ctx, "trade", "payment after trade window closed is trade")
mock.advance(5)

-- Flight map, guild bank, group.
mock.fire("TAXIMAP_OPENED")
mock.advance(1)
eq(#snap("travel").d.taxi, 2, "taxi nodes")
eq(snap("travel").d.taxi[2].known, false, "unreachable node")
mock.fire("TAXIMAP_CLOSED")
mock.fire("GUILDBANKFRAME_OPENED")
mock.advance(2)
eq(snap("guildbank").d.tabs[1].items[1].id, 2589, "guild bank current tab")
mock.fire("GUILDBANKFRAME_CLOSED")
W.group = { size = 5, role = "HEALER", leader = false }
mock.fire("GROUP_ROSTER_UPDATE")
mock.advance(2)
eq(snap("group").d.size, 5, "group size")
eq(snap("group").d.role, "HEALER", "own role")

-- Walking along a subzone border: a quick back-and-forth writes nothing; staying 5 s writes one row.
do
  local zone0 = lastRow("zone")
  local before = 0; for _ in pairs(rows("zone")) do before = before + 1 end
  local home, other = W.subzone, (W.subzone == "贸易区") and "月光林地" or "贸易区"
  for _ = 1, 3 do
    W.subzone = other; mock.fire("ZONE_CHANGED"); mock.advance(1)
    W.subzone = home; mock.fire("ZONE_CHANGED"); mock.advance(1)
  end
  mock.advance(6)
  local after = 0; for _ in pairs(rows("zone")) do after = after + 1 end
  eq(after, before, "border back-and-forth writes no zone rows")
  W.subzone = other; mock.fire("ZONE_CHANGED"); mock.advance(7)
  eq(lastRow("zone").subzone, other, "a subzone held for 5 s is written")
  check(lastRow("zone").seq > zone0.seq, "settled subzone gets a new row")
  W.subzone = home; mock.fire("ZONE_CHANGED"); mock.advance(7)
  -- Subzone equal to the zone name is the same place as no subzone.
  local n0 = 0; for _ in pairs(rows("zone")) do n0 = n0 + 1 end
  W.subzone = ""; mock.fire("ZONE_CHANGED"); mock.advance(7)
  local n1 = 0; for _ in pairs(rows("zone")) do n1 = n1 + 1 end
  W.subzone = W.zone; mock.fire("ZONE_CHANGED"); mock.advance(7)
  local n2 = 0; for _ in pairs(rows("zone")) do n2 = n2 + 1 end
  eq(n2 - n1, 0, "subzone = zone name counts as no subzone")
  check(n1 - n0 <= 1, "leaving the subzone writes at most one row")
W.subzone = home; mock.fire("ZONE_CHANGED"); mock.advance(7)
-- The client can alternate area and subzone names while standing still (Mount Hyjal: 海加尔峰 / 根源尖塔).
local altBefore = 0; for _ in pairs(rows("zone")) do altBefore = altBefore + 1 end
local area, sub = W.zone, W.subzone
for i = 1, 6 do
  W.zone, W.subzone = area, (i % 2 == 1) and "根源尖塔" or ""
  mock.fire("ZONE_CHANGED")
  mock.advance(i % 3 + 1)
end
mock.advance(7)
local altAfter = 0; for _ in pairs(rows("zone")) do altAfter = altAfter + 1 end
check(altAfter - altBefore <= 1, "area/subzone name flapping writes at most one row")
W.zone, W.subzone = area, sub; mock.fire("ZONE_CHANGED"); mock.advance(7)
end

-- Dungeon: enter, boss fight with damage meter, death, lockout, leave.
W.instance = { name = "死亡矿井", type = "party", diff = 1, diffName = "普通", maxPlayers = 5, id = 36 }
W.zone, W.subzone, W.mapID = "死亡矿井", "", 291
mock.fire("ZONE_CHANGED_NEW_AREA")
mock.advance(1)
eq(lastRow("instance").ev, "enter", "instance enter")
eq(lastRow("instance").instanceID, 36, "instance id")
eq(lastRow("zone").zone, "死亡矿井", "zone row")
mock.fire("ENCOUNTER_START", 1144, "艾德温·范克里夫", 1, 5)
mock.setCombat(true)
W.meter = { [0] = 152000, [2] = 21000, [7] = 34000, [5] = 2, [6] = 1, secs = 95 }
mock.advance(5)
W.recap = { { timestamp = mock.now(), sourceGUID = "Creature-0-4701-36-1-639-00001", sourceName = "艾德温·范克里夫", amount = 900 } }
mock.fire("PLAYER_DEAD")
mock.fire("ENCOUNTER_END", 1144, "艾德温·范克里夫", 1, 5, 1)
mock.advance(2)
mock.setCombat(false)
W.lockouts = { { name = "死亡矿井", id = 12345, reset = 7200, diff = 1, raid = false, max = 5, diffName = "普通",
  bosses = { { "艾德温·范克里夫", true } } } }
mock.advance(8)
local fight = find("encounter", function(r) return r.ev == "end" end)
check(fight ~= nil, "encounter end row")
eq(fight and fight.meter and fight.meter.dmg, 152000, "own damage from meter after combat")
eq(fight and fight.ok, true, "encounter success")
local death = lastRow("death")
eq(death and death.killer and death.killer.npc, 639, "killer creature id")
eq(death and death.instance, "死亡矿井", "death instance")
eq(#snap("lockouts").d.list, 1, "lockout listed")
W.instance = nil
W.zone, W.subzone, W.mapID = "西部荒野", "哨兵岗", 1436
mock.fire("ZONE_CHANGED_NEW_AREA")
mock.advance(1)
eq(lastRow("instance").ev, "leave", "instance leave")

-- Level up and /played.
W.level, W.xp, W.xpMax = 60, 100, 0
mock.fire("PLAYER_XP_UPDATE", "player")
mock.fire("PLAYER_LEVEL_UP", 60)
slash("played")
mock.advance(2)
eq(lastRow("level").level, 60, "level row")
eq(snap("played").d.total, 864000, "played total")
eq(snap("player").d.level, 60, "player level updated")

-- An unchanged reread does not move c or write a live line.
local titlesC = snap("titles").c
local before = #W.log
mock.advance(2)
mock.fire("KNOWN_TITLES_UPDATE")
mock.advance(2)
eq(snap("titles").c, titlesC, "unchanged titles keep c")
check(snap("titles").t > titlesC, "unchanged titles refresh t")
local titleLines = 0
for i = before + 1, #W.log do if W.log[i].line:find(" s.titles ", 1, true) then titleLines = titleLines + 1 end end
eq(titleLines, 0, "no live line for unchanged snapshot")

-- /fb save: reload so the client writes SavedVariables now.
slash("save")
mock.advance(2)
check(W.reloadRequested, "save requests a reload")
eq(lastRow("session").ev, "login", "reload writes no logout row")
flushLog(W)

local session1 = ns.Live.session
local seq1 = me.seq
local install1 = DB.install
local saved = svw.serialize({ { "ForeverBridgeDB", ForeverBridgeDB } })

---------------------------------------------------------------- session 2: the reloaded UI

local zoneRowsBefore = 0; for _ in pairs(rows("zone")) do zoneRowsBefore = zoneRowsBefore + 1 end
local reloadedDB = assert(loadstring(saved))
ForeverBridgeDB = nil
reloadedDB()
check(type(ForeverBridgeDB) == "table", "serialized SavedVariables load back")
local keep = W
W = mock.reset()
-- The world goes on: same character, same state.
for k, v in pairs(keep) do if k ~= "log" and k ~= "pending" and k ~= "chat" then W[k] = v end end
W.reloadRequested = nil
mock.install(G)
ns = loadAddon()
mock.fire("ADDON_LOADED", "ForeverBridge")
mock.fire("PLAYER_LOGIN")
mock.fire("PLAYER_ENTERING_WORLD", false, true)
mock.advance(8)
DB = ForeverBridgeDB
me = DB.chars[W.guid]
eq(DB.install, install1, "install stable across reload")
check(ns.Live.session ~= session1, "new live session after reload")
eq(lastRow("session").ev, "reload", "session reload row")
check(lastRow("session").seq > seq1, "seq continues after reload")
eq(snap("titles").c, titlesC, "unchanged snapshot keeps c across reload")
do local n = 0; for _ in pairs(rows("zone")) do n = n + 1 end; eq(n, zoneRowsBefore, "reload in the same place writes no zone row") end
check(W.log[1] and W.log[1].line:find(" hello 1/1 ", 1, true) ~= nil, "hello after reload: " .. tostring(W.log[1] and W.log[1].line:sub(1, 120)))

-- A large snapshot is split over several live lines.
for i = 1, 60 do
  W.quests[#W.quests + 1] = { id = 1000 + i, title = "长长的任务名称用来测试分段" .. i, level = 60, complete = false,
    objectives = { { text = "收集材料：0/10", type = "item", finished = false, numFulfilled = 0, numRequired = 10 } } }
end
mock.fire("QUEST_LOG_UPDATE")
mock.advance(2)
local multi = 0
for _, row in ipairs(W.log) do if row.line:match("^FBR1 %x+ %d+ s%.quests 2/%d+ ") then multi = multi + 1 end end
check(multi == 1, "quest snapshot split into several parts")

-- Position (live only).
W.x, W.y = 0.60, 0.50
mock.advance(11)
eq(snap("position").d.x, 60, "position x in map percent")

-- Two minutes idle: one heartbeat.
mock.advance(121)
local beats = 0
for _, row in ipairs(W.log) do if row.line:find(" beat 1/1 ", 1, true) then beats = beats + 1 end end
eq(beats, 1, "heartbeat after 120 s")
check(not snap("__errors"), "no collector errors: " .. (snap("__errors") and tostring(snap("__errors").d[1].err) or ""))

-- Logout.
mock.advance(1)
-- The real client answers GetMoney with 0 during logout; the row must keep the last known amount.
local realMoney, realGetMoney = W.money, G.GetMoney
G.GetMoney = function() return 0 end
mock.fire("PLAYER_LOGOUT")
G.GetMoney = realGetMoney
eq(lastRow("session").ev, "logout", "session logout row")
eq(lastRow("session").money, realMoney, "logout row keeps the last known money")
check(me.meta.lastLogout ~= nil, "lastLogout set")
check(W.log[#W.log].line:match("^FBRP0+$") ~= nil, "padding flushed at logout")
flushLog(W)

---------------------------------------------------------------- privacy checks over everything written

local final = svw.serialize({ { "ForeverBridgeDB", ForeverBridgeDB } })
local logText = table.concat(logLines, CRLF) .. CRLF
for _, name in ipairs({ "队友朱迪", "陌生人甲", "买家小王", "别人", "私信内容", "Player-4701-0F0F0F0F", "party1" }) do
  check(not final:find(name, 1, true), "SavedVariables never contain " .. name)
  check(not logText:find(name, 1, true), "live lines never contain " .. name)
end
for _, line in ipairs(logLines) do
  local body = line:match("%[Lua%] (.*)$")
  if body and body:match("^FBR1 ") then check(#body <= 1100, "live line length bounded") end
  if body and body:find("|", 1, true) then check(false, "no raw pipe in a live line") end
end

---------------------------------------------------------------- unit checks on helpers

local h = ns
eq(h.json({ b = 1, a = { 1, 2, 3 }, c = "x|y", d = 1 / 0, e = 2 ^ 40, f = 0.125 }),
  "{" .. string.char(34) .. "a" .. string.char(34) .. ":[1,2,3]," .. string.char(34) .. "b" .. string.char(34) .. ":1," ..
  string.char(34) .. "c" .. string.char(34) .. ":" .. string.char(34) .. "x" .. string.char(92) .. "u007cy" .. string.char(34) ..
  "," .. string.char(34) .. "d" .. string.char(34) .. ":null," .. string.char(34) .. "e" .. string.char(34) .. ":1099511627776," ..
  string.char(34) .. "f" .. string.char(34) .. ":0.125}", "deterministic JSON")
local parts = h.Live.chunks(string.rep("中", 400), 900)
eq(#parts, 2, "UTF-8 chunk count")
eq(#parts[1], 900, "chunk cut at a character boundary")
local a1, a2 = h.matchFormat("%2$s的%1$d个", "老兵的3个")
check(a1 == "3" and a2 == "老兵", "positional printf arguments")
eq(h.matchFormat("你获得了物品：%s。", "朱迪获得了物品：[x]。"), nil, "third-person loot not matched")
eq(h.itemString(mock.link(2589, "亚麻布", 1)), nil, "plain item has no item string")
-- A won item can be delivered several seconds after the roll result.
do
  local link = mock.link(10221, "噩梦束带", 2)
  local function win() chat("CHAT_MSG_LOOT", "你赢得了：" .. link, W.guid) end
  local function receive() chat("CHAT_MSG_LOOT", "你获得了物品：" .. link .. "。", W.guid) end
  win()
  local seq = lastRow("loot").seq
  eq(lastRow("loot").via, "roll", "delayed delivery starts with roll")
  mock.advance(10)
  chat("CHAT_MSG_LOOT", "你获得了物品：" .. mock.link(10221, "另一件束带", 2) .. "。", W.guid)
  check(lastRow("loot").seq > seq, "different link with same ID is not suppressed")
  seq = lastRow("loot").seq
  receive()
  eq(lastRow("loot").seq, seq, "ten-second receipt is not a second item")
  receive()
  check(lastRow("loot").seq > seq, "only one delayed receipt matches")
  win()
  seq = lastRow("loot").seq
  mock.advance(16)
  receive()
  check(lastRow("loot").seq > seq, "expired win does not hide loot")
end
-- Ring buffer wraps at capacity.
for i = 1, 75 do h.addHist("level", { level = i }) end
local lv = me.hist.level
eq(#lv.rows, 60, "ring buffer capacity")
local minSeq = math.huge
for _, r in ipairs(lv.rows) do minSeq = math.min(minSeq, r.seq) end
eq(lv.rows[lv.head == 1 and 60 or lv.head - 1].seq, me.seq, "head follows the newest row")
eq(me.seq - minSeq + 1, 60, "oldest rows overwritten")

---------------------------------------------------------------- write fixtures

local function writeFile(path, text)
  local f = assert(io.open(path, "wb"))
  f:write(text)
  f:close()
end
if OUT ~= "-" then
  writeFile(OUT .. "/ForeverBridge.lua", final)
  writeFile(OUT .. "/General.log", logText)
end

print(string.format("harness: %d checks, %d failed; %d log lines", checks, #failures, #logLines))
if #failures > 0 then os.exit(1) end
