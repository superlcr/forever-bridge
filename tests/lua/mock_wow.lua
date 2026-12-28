-- A small World of Warcraft: Forever client for the addon harness. It implements the read APIs the addon uses with
-- one deterministic character, an event bus, frames with OnUpdate, a clock, combat state and hidden (secret) values.
local M = {}

local SECRET = setmetatable({}, { __tostring = function() return "<secret>" end })
M.SECRET = SECRET

-- 2026-12-27 15:40:00 +08:00
M.EPOCH0 = 1798357200
M.TZ = 8 * 3600

local W -- world state, rebuilt by M.reset()
local frames

local function link(id, name, quality, extra)
  local colors = { [0] = "ff9d9d9d", [1] = "ffffffff", [2] = "ff1eff00", [3] = "ff0070dd", [4] = "ffa335ee" }
  return "|c" .. colors[quality or 1] .. "|Hitem:" .. id .. (extra or ":0:0:0:0:0:0:0:60:0:0:0") .. "|h[" .. name .. "]|h|r"
end
M.link = link

-- id = { name, quality, itemLevel, reqLevel, type, subType, stack, equipLoc, sellPrice, bind }
local ITEMS = {
  [6948] = { "炉石", 1, 1, 0, "杂项", "垃圾", 1, "", 0, 1 },
  [2589] = { "亚麻布", 1, 5, 0, "商品", "布料", 20, "", 13, 0 },
  [2770] = { "铜矿石", 1, 5, 0, "商品", "金属和矿石", 20, "", 5, 0 },
  [2840] = { "铜锭", 1, 5, 0, "商品", "金属和矿石", 20, "", 10, 0 },
  [858] = { "次级治疗药水", 1, 13, 3, "消耗品", "药水", 5, "", 5, 0 },
  [159] = { "清凉的泉水", 1, 5, 1, "消耗品", "食物和饮料", 20, "", 1, 0 },
  [16693] = { "虔诚之冠", 3, 59, 54, "护甲", "布甲", 1, "INVTYPE_HEAD", 6000, 1 },
  [16690] = { "虔诚长袍", 3, 63, 58, "护甲", "布甲", 1, "INVTYPE_ROBE", 8000, 1 },
  [16692] = { "虔诚手套", 3, 52, 47, "护甲", "布甲", 1, "INVTYPE_HAND", 4000, 1 },
  [15942] = { "魔法之锤", 2, 30, 25, "武器", "单手锤", 1, "INVTYPE_WEAPONMAINHAND", 3000, 2 },
  [5240] = { "火焰魔杖", 2, 23, 18, "武器", "魔杖", 1, "INVTYPE_RANGEDRIGHT", 900, 2 },
  [4245] = { "小号丝质背包", 1, 25, 0, "容器", "背包", 1, "INVTYPE_BAG", 500, 0 },
  [7076] = { "大地精华", 2, 55, 0, "商品", "元素", 10, "", 1000, 0 },
  [2581] = { "厚亚麻绷带", 1, 13, 0, "消耗品", "绷带", 20, "", 20, 0 },
  [2580] = { "亚麻绷带", 1, 5, 0, "消耗品", "绷带", 20, "", 5, 0 },
}
M.ITEMS = ITEMS

local function deepcopy(t)
  if type(t) ~= "table" then return t end
  local o = {}
  for k, v in pairs(t) do o[k] = deepcopy(v) end
  return o
end

function M.reset()
  W = {
    clock = 1000, combat = false, hidden = {}, log = {}, chat = {}, dbgclock = 0,
    guid = "Player-4701-0A1B2C3D", name = "莱恩", realm = "无尽之海",
    level = 59, xp = 50000, xpMax = 209800, rest = 3000, money = 1234567, resting = false,
    zone = "西部荒野", subzone = "哨兵岗", mapID = 1436, x = 0.5612, y = 0.4733,
    instance = nil, guild = { "测试公会", "会员", 3 },
    unloadedItems = { [7076] = true },
    equipment = {
      [1] = { 16693, link(16693, "虔诚之冠", 3, ":2588:0:0:0:0:0:0:59:0:0:0"), 45, 60 },
      [5] = { 16690, link(16690, "虔诚长袍", 3), 80, 100 },
      [10] = { 16692, link(16692, "虔诚手套", 3), 30, 35 },
      [16] = { 15942, link(15942, "魔法之锤", 2, ":0:0:0:0:0:1199:0:59:0:0:0"), 70, 75 },
      [18] = { 5240, link(5240, "火焰魔杖", 2), 40, 40 },
    },
    repairCost = 2345,
    bags = {
      [0] = { size = 16, items = { [1] = { 6948, 1 }, [2] = { 2589, 20 }, [3] = { 2589, 7 }, [5] = { 858, 5 }, [6] = { 159, 20 } } },
      [1] = { size = 14, items = { [1] = { 2770, 12 } } },
      [2] = { size = 14, items = {} },
      [3] = { size = 0, items = {} },
      [4] = { size = 0, items = {} },
      [5] = { size = 0, items = {} },
      [6] = { size = 98, bank = true, items = { [1] = { 2840, 20 }, [4] = { 7076, 3 } } },
      [7] = { size = 98, bank = true, items = { [10] = { 4245, 1 } } },
    },
    quests = {
      { header = "西部荒野" },
      { id = 9, title = "清除平原", level = 14, complete = false,
        objectives = { { text = "哀号狗头人：7/10", type = "monster", finished = false, numFulfilled = 7, numRequired = 10 } } },
      { id = 22, title = "终于安全了", level = 15, complete = true, objectives = {} },
      { id = 151, title = "护送尼古拉", level = 16, complete = false,
        objectives = { { text = "|Hplayer:别人|h[别人]|h 护送完成", type = "player", finished = false, numFulfilled = 0, numRequired = 1 } } },
    },
    completed = { 1, 2, 5, 7, 783 },
    abandon = nil,
    skills = {
      { "专业技能", true }, { "裁缝", false, 225, 300, 0 }, { "采矿", false, 150, 225, 0 },
      { "辅助技能", true }, { "急救", false, 270, 300, 0 }, { "骑术", false, 75, 75, 0 },
      { "武器技能", true }, { "锤", false, 290, 295, 5 },
      { "语言", true }, { "通用语", false, 300, 300, 0 },
    },
    factions = {
      { name = "联盟", isHeader = true, factionID = 469, isHeaderWithRep = false },
      { name = "暴风城", factionID = 72, reaction = 6, currentReactionThreshold = 9000, nextReactionThreshold = 21000, currentStanding = 12000 },
      { name = "铁炉堡", factionID = 47, reaction = 5, currentReactionThreshold = 3000, nextReactionThreshold = 9000, currentStanding = 4500, isWatched = true },
      { name = "其他", isHeader = true, factionID = 1169, isHeaderWithRep = false },
      { name = "卡奈利恩小组", factionID = 1111, reaction = 1, currentReactionThreshold = -42000, nextReactionThreshold = -6000, currentStanding = -30000, atWarWith = true },
    },
    currencies = { { name = "传承", currencyID = 4225, quantity = 3, maxQuantity = 0 }, { name = "PvP", isHeader = true },
      { name = "荣誉点数", currencyID = 1901, quantity = 1500, maxQuantity = 75000 } },
    auras = { { name = "真言术：韧", spellId = 10938, applications = 0, duration = 1800, expirationTime = 2700, sourceUnit = "player" },
      { name = "奇特的术法", spellId = 23028, applications = 0, duration = 3600, expirationTime = 4000, sourceUnit = "party1" } },
    debuffs = { { name = "虚弱灵魂", spellId = 6788, duration = 15, expirationTime = 1010, sourceUnit = "player" } },
    titles = { [5] = "上士 ", [42] = "大学士" },
    currentTitle = 42,
    lockouts = {},
    mail = {},
    taxi = { { name = "哨兵岗，西部荒野", position = { x = 0.56, y = 0.52 }, state = 0 },
      { name = "暗夜港，暗影宫堡", position = { x = 0.4, y = 0.1 }, state = 2 } },
    explored = { [1436] = { { fileDataIDs = { 270553, 270554 } }, { fileDataIDs = { 270560 } } } },
    auctions = {},
    merchant = { { 159, 25, 5, -1 }, { 2581, 120, 1, -1 }, { 4245, 2000, 1, 3 } },
    guildbank = { [1] = { "材料", { [2] = { 2589, 20 }, [7] = { 2770, 5 } } }, [2] = { "装备", {} } },
    guildbankTab = 1,
    tradeskill = nil,
    pet = nil,
    group = nil,
    meter = nil,
    recap = {},
    lootSource = nil,
    pending = {},
  }
  frames = {}
  return W
end

function M.world() return W end

---------------------------------------------------------------- frames, events, clock

local Frame = {}
Frame.__index = Frame
function Frame:RegisterEvent(e) self.events[e] = true end
function Frame:UnregisterEvent(e) self.events[e] = nil end
function Frame:RegisterUnitEvent(e) self.events[e] = true end
function Frame:UnregisterAllEvents() self.events = {} end
function Frame:SetScript(kind, fn) self.scripts[kind] = fn end
function Frame:GetScript(kind) return self.scripts[kind] end
function Frame:Show() self.shown = true end
function Frame:Hide() self.shown = false end
function Frame:IsShown() return self.shown end

function M.CreateFrame()
  local f = setmetatable({ events = {}, scripts = {}, shown = true }, Frame)
  frames[#frames + 1] = f
  return f
end

function M.fire(event, ...)
  for _, f in ipairs(frames) do
    if f.events[event] and f.scripts.OnEvent then f.scripts.OnEvent(f, event, ...) end
  end
end

-- Events the client sends later, after a server round trip.
function M.later(delay, event, ...)
  W.pending[#W.pending + 1] = { at = W.clock + delay, event = event, args = { n = select("#", ...), ... } }
end

local STEP = 0.05
function M.advance(seconds)
  local stop = W.clock + seconds
  while W.clock < stop - 1e-9 do
    W.clock = W.clock + STEP
    local due, keep = {}, {}
    for _, p in ipairs(W.pending) do if p.at <= W.clock then due[#due + 1] = p else keep[#keep + 1] = p end end
    W.pending = keep
    for _, p in ipairs(due) do
      if p.fn then p.fn() else M.fire(p.event, unpack(p.args, 1, p.args.n)) end
    end
    for _, f in ipairs(frames) do
      if f.scripts.OnUpdate then f.scripts.OnUpdate(f, STEP) end
    end
  end
end

function M.now() return M.EPOCH0 + math.floor(W.clock - 1000) end

function M.setCombat(on)
  W.combat = on
  M.fire(on and "PLAYER_REGEN_DISABLED" or "PLAYER_REGEN_ENABLED")
end

---------------------------------------------------------------- API surface

local function hidden(kind, value)
  if W.hidden[kind] then return SECRET end
  return value
end

local function itemInfo(item)
  local id = type(item) == "number" and item or tonumber(tostring(item):match("item:(%d+)") or item)
  local row = id and ITEMS[id]
  if not row or W.unloadedItems[id] then return nil end
  return row[1], link(id, row[1], row[2]), row[2], row[3], row[4], row[5], row[6], row[7], row[8], 134400, row[9], 0, 0, row[10]
end

local function containerItem(bag, slot)
  local b = W.bags[bag]
  local it = b and b.items[slot]
  if not it then return nil end
  local row = ITEMS[it[1]]
  return { itemID = it[1], stackCount = it[2], hyperlink = link(it[1], row[1], row[2]), quality = row[2], isLocked = false,
    isBound = row[10] == 1, iconFileID = 134400 }
end

local function talentNodes()
  -- Three class trees side by side, as Forever lays them out in one C_Traits tree.
  local nodes = {}
  local id = 9000
  local xs = { { 1000, 1600, 2200 }, { 4000, 4600, 5200 }, { 7000, 7600, 8200 } }
  local ranks = { { 5, 3, 0 }, { 2, 0, 0 }, { 5, 5, 1 } }
  for t = 1, 3 do
    for c = 1, 3 do
      id = id + 1
      nodes[id] = { ID = id, posX = xs[t][c], posY = 1000 + (c - 1) * 600, ranksPurchased = ranks[t][c], maxRanks = 5,
        activeEntry = { entryID = id + 100 }, entryIDs = { id + 100 }, groupIDs = { t } }
    end
  end
  return nodes
end

local LEGACY = { [1187] = { 20001, 20002 }, [1188] = { 20011 }, [1189] = { 20021, 20022 } }
local LEGACY_RANKS = { [20001] = 2, [20002] = 0, [20011] = 1, [20021] = 3, [20022] = 0 }

function M.install(G)
  G = G or _G
  local talent = talentNodes()
  G.CreateFrame = M.CreateFrame
  G.GetTime = function() return W.clock end
  G.time = function(t) if t then return os.time(t) end return M.now() end
  G.debugprofilestop = function() W.dbgclock = W.dbgclock + 0.25; return W.dbgclock end
  -- W.secretStrings: string values the client would hand out as secret (a real secret string still has type string).
G.issecretvalue = function(v) return v == SECRET or (type(v) == "string" and W.secretStrings ~= nil and W.secretStrings[v] == true) end
  G.InCombatLockdown = function() return W.combat end
  G.hooksecurefunc = function(a, b, c)
    local t, name, fn = G, a, b
    if type(a) == "table" then t, name, fn = a, b, c end
    local orig = t[name]
    t[name] = function(...)
      local r = { n = select("#", ...), orig(...) }
      fn(...)
      return unpack(r, 1, r.n)
    end
  end
  G.DEFAULT_CHAT_FRAME = { AddMessage = function(_, msg) W.chat[#W.chat + 1] = msg end }
  G.SlashCmdList = {}
  G.C_Timer = { After = function(d, fn) W.pending[#W.pending + 1] = { at = W.clock + d, fn = fn } end }
  G.C_Log = { LogMessage = function(line) W.log[#W.log + 1] = { t = W.clock, line = line } end }
  -- The client tears the UI down after the current script returns.
  G.C_UI = { Reload = function() W.reloadRequested = true; M.later(0.05, "PLAYER_LOGOUT") end }
  G.ReloadUI = function() G.C_UI.Reload() end
  G.RequestTimePlayed = function() M.later(0.5, "TIME_PLAYED_MSG", W.played or 864000, W.playedLevel or 3600) end

  -- identity and build
  G.GetBuildInfo = function() return "1.60.1", "65432", "Dec 1 2026", 16001 end
  G.GetCurrentRegion = function() return 5 end
  G.GetLocale = function() return "zhCN" end
  G.C_CVar = { GetCVar = function(k) if k == "portal" then return "CN" end end }
  G.UnitGUID = function(u)
    if u == "player" then return W.guid end
    if u == "npc" and W.npc then return W.npc.guid end
  end
  G.UnitName = function(u)
    if u == "player" then return W.name end
    if u == "npc" and W.npc then return W.npc.name end
    if u == "pet" and W.pet then return W.pet.name end
  end
  G.UnitFullName = function(u) if u == "player" then return W.name, W.realm end end
  G.GetRealmName = function() return W.realm end
  G.UnitClass = function() return "牧师", "PRIEST", 5 end
  G.UnitRace = function() return "人类", "Human", 1 end
  G.UnitSex = function() return 3 end
  G.UnitFactionGroup = function() return "Alliance", "联盟" end
  G.UnitLevel = function(u) if u == "player" then return W.level end if u == "pet" and W.pet then return W.pet.level end end
  G.UnitXP = function() return W.xp end
  G.UnitXPMax = function() return W.xpMax end
  G.GetXPExhaustion = function() return W.rest end
  G.IsResting = function() return W.resting end
  G.GetMoney = function() return W.money end
  G.UnitIsDead = function() return W.dead == true end
  G.UnitIsGhost = function() return false end
  G.UnitExists = function(u) return u == "player" or (u == "pet" and W.pet ~= nil) end
  G.GetGuildInfo = function() if W.guild then return W.guild[1], W.guild[2], W.guild[3] end end
  G.IsInGuild = function() return W.guild ~= nil end

  -- world
  G.GetRealZoneText = function() return W.zone end
  G.GetZoneText = function() return W.zone end
  G.GetSubZoneText = function() return W.subzone end
  G.IsInInstance = function() if W.instance then return true, W.instance.type end return false, "none" end
  G.GetInstanceInfo = function()
    local i = W.instance
    if not i then return W.zone, "none", 0, "", 5, 0, false, 0 end
    return i.name, i.type, i.diff, i.diffName, i.maxPlayers, 0, false, i.id
  end
  G.C_Map = {
    GetBestMapForUnit = function() return W.mapID end,
    GetMapInfo = function(id) return { mapID = id, name = W.zone, mapType = 3, parentMapID = 1415 } end,
    GetPlayerMapPosition = function() return { GetXY = function() return W.x, W.y end } end,
  }
  G.C_MapExplorationInfo = { GetExploredMapTextures = function(id) return W.explored[id] end }
  G.GetBindLocation = function() return "暗夜港" end
  G.GetTaxiMapID = function() return W.mapID end
  G.C_TaxiMap = { GetAllTaxiNodes = function() return W.taxi end }
  G.Enum = {
    BagIndex = { Backpack = 0, Bag_1 = 1, Bag_2 = 2, Bag_3 = 3, Bag_4 = 4, ReagentBag = 5,
      CharacterBankTab_1 = 6, CharacterBankTab_2 = 7 },
    BankType = { Character = 0, Guild = 1, Account = 2 },
    FlightPathState = { Current = 0, Reachable = 1, Unreachable = 2 },
    SpellBookSpellBank = { Player = 0, Pet = 1 },
    QuestFrequency = { Default = 0, Daily = 1, Weekly = 2 },
    UIMapType = { Cosmic = 0, World = 1, Continent = 2, Zone = 3, Dungeon = 4 },
    TradeskillRelativeDifficulty = { Optimal = 0, Medium = 1, Easy = 2, Trivial = 3 },
    DamageMeterType = { DamageDone = 0, HealingDone = 2, DamageTaken = 7, Interrupts = 5, Dispels = 6 },
    DamageMeterSessionType = { Overall = 0, Current = 1 },
    PlayerInteractionType = { Merchant = 5, Banker = 8, MailInfo = 17, Auctioneer = 21, GuildBanker = 10, TaxiNode = 6, Trainer = 7 },
  }
  G.Constants = { CurrencyConsts = { CLASSIC_HONOR_CURRENCY_ID = 1901 } }

  -- items and containers
  G.C_Item = {
    GetItemInfo = itemInfo,
    GetDetailedItemLevelInfo = function(item) local _, _, _, level = itemInfo(item); return level end,
    RequestLoadItemDataByID = function(id)
      if W.unloadedItems[id] then
        W.unloadedItems[id] = nil
        M.later(0.5, "GET_ITEM_INFO_RECEIVED", id, true)
      end
    end,
    GetItemCount = function(id)
      local n = 0
      for _, b in pairs(W.bags) do for _, it in pairs(b.items) do if it[1] == id and not b.bank then n = n + it[2] end end end
      return n
    end,
  }
  G.C_Container = {
    GetContainerNumSlots = function(bag) local b = W.bags[bag]; return b and b.size or 0 end,
    GetContainerNumFreeSlots = function(bag)
      local b = W.bags[bag]
      if not b then return 0, 0 end
      local used = 0
      for _ in pairs(b.items) do used = used + 1 end
      return b.size - used, bag == 5 and 1024 or 0
    end,
    GetContainerItemInfo = function(bag, slot) return containerItem(bag, slot) end,
    GetItemCooldown = function(id) if id == 6948 then return W.hearthStart or 0, W.hearthStart and 3600 or 0, 1 end return 0, 0, 1 end,
  }
  G.C_Bank = { FetchNumPurchasedBankTabs = function() return 2 end }
  G.GetInventoryItemLink = function(_, slot) local e = W.equipment[slot]; return e and e[2] end
  G.GetInventoryItemID = function(_, slot) local e = W.equipment[slot]; return e and e[1] end
  G.GetInventoryItemDurability = function(slot) local e = W.equipment[slot]; if e then return e[3], e[4] end end
  G.GetInventoryItemQuality = function(_, slot) local e = W.equipment[slot]; return e and ITEMS[e[1]][2] end
  G.GetInventoryItemCount = function(_, slot) return W.equipment[slot] and 1 or 0 end
  G.GetRepairAllCost = function() return W.repairCost, W.repairCost > 0 end
  G.RepairAllItems = function()
    W.money = W.money - W.repairCost
    W.repairCost = 0
    M.later(0.2, "PLAYER_MONEY")
  end

  -- merchant
  G.GetMerchantNumItems = function() return #W.merchant end
-- Like the client: the item arrives as a pushed loot line; the money change can come a moment later.
G.BuyMerchantItem = function(i, qty)
  local m = W.merchant[i]
  if not m then return end
  W.pendingBuy = (W.pendingBuy or 0) + m[2] * (qty or 1)
end
  G.GetMerchantItemID = function(i) return W.merchant[i] and W.merchant[i][1] end
  G.C_MerchantFrame = { GetItemInfo = function(i)
    local m = W.merchant[i]
    if not m then return nil end
    return { name = ITEMS[m[1]][1], price = m[2], stackCount = m[3], numAvailable = m[4], hasExtendedCost = false }
  end }
  G.GetMerchantItemCostInfo = function() return 0 end

  -- mail: header info as GetInboxHeaderInfo returns it
  G.GetInboxNumItems = function() return #W.mail, #W.mail end
  G.GetInboxHeaderInfo = function(i)
    local m = W.mail[i]
    if not m then return end
    return nil, nil, m.sender, m.subject, m.money or 0, m.cod or 0, m.days, m.items and #m.items > 0, false, m.returned, false, m.canReply, m.isGM
  end
  G.GetInboxItem = function(i, a)
    local it = W.mail[i] and W.mail[i].items and W.mail[i].items[a]
    if it then return ITEMS[it[1]][1], it[1], 134400, it[2], 1, true end
  end
  G.GetInboxItemLink = function(i, a)
    local it = W.mail[i] and W.mail[i].items and W.mail[i].items[a]
    if it then return link(it[1], ITEMS[it[1]][1], ITEMS[it[1]][2]) end
  end
  G.GetInboxInvoiceInfo = function(i)
    local inv = W.mail[i] and W.mail[i].invoice
    if inv then return inv.type, inv.item, inv.player, inv.bid, inv.buyout, inv.deposit, inv.fee end
  end
  G.ATTACHMENTS_MAX_RECEIVE = 16
  G.TakeInboxMoney = function(i)
    local m = W.mail[i]
    if m and m.money then W.money = W.money + m.money; m.money = nil; M.later(0.2, "PLAYER_MONEY") end
  end

  -- guild bank
  G.GetCurrentGuildBankTab = function() return W.guildbankTab end
  G.GetNumGuildBankTabs = function() return #W.guildbank end
  G.GetGuildBankTabInfo = function(tab) local t = W.guildbank[tab]; if t then return t[1], 134400, true end end
  G.GetGuildBankItemLink = function(tab, slot)
    local it = W.guildbank[tab] and W.guildbank[tab][2][slot]
    if it then return link(it[1], ITEMS[it[1]][1], ITEMS[it[1]][2]) end
  end
  G.GetGuildBankItemInfo = function(tab, slot)
    local it = W.guildbank[tab] and W.guildbank[tab][2][slot]
    if it then return 134400, it[2], false end
  end

  -- auction house
  G.C_AuctionHouse = {
    GetNumOwnedAuctions = function() return #W.auctions end,
    GetOwnedAuctionInfo = function(i)
      local a = W.auctions[i]
      if a then return { itemKey = { itemID = a.id }, quantity = a.count, buyoutAmount = a.buyout, timeLeft = 2, status = 0, auctionID = i } end
    end,
    StartCommoditiesPurchase = function(itemID, quantity) W.buyStarted = { itemID, quantity } end,
    ConfirmCommoditiesPurchase = function(itemID, quantity) W.money = W.money - 100 * (quantity or 1); M.later(0.2, "PLAYER_MONEY") end,
    PostCommodity = function(location, duration, quantity, unitPrice)
      W.auctions[#W.auctions + 1] = { id = location.id, count = quantity, buyout = unitPrice * quantity }
      M.later(0.5, "OWNED_AUCTIONS_UPDATED")
    end,
  }
  G.C_Item.GetItemLink = function(location) local row = ITEMS[location.id]; return link(location.id, row[1], row[2]) end
  G.C_Item.GetItemID = function(location) return location.id end

  -- quests
  local function questByIndex(i) return W.quests[i] end
  local function questByID(id) for _, q in ipairs(W.quests) do if q.id == id then return q end end end
  G.C_QuestLog = {
    GetNumQuestLogEntries = function() return #W.quests end,
    GetInfo = function(i)
      local q = questByIndex(i)
      if not q then return nil end
      if q.header then return { title = q.header, isHeader = true } end
      return { title = q.title, questID = q.id, level = q.level, isHeader = false, isHidden = false, frequency = 0, suggestedGroup = 0 }
    end,
    IsComplete = function(id) local q = questByID(id); return q and q.complete or false end,
    IsFailed = function() return false end,
    GetQuestObjectives = function(id) local q = questByID(id); return q and q.objectives end,
    GetTitleForQuestID = function(id) local q = questByID(id); return q and q.title end,
    GetAllCompletedQuestIDs = function() return W.completed end,
    SetAbandonQuest = function(id) W.abandon = id end,
    GetAbandonQuest = function() return W.abandon or 0 end,
    AbandonQuest = function()
      local id = W.abandon
      for i, q in ipairs(W.quests) do if q.id == id then table.remove(W.quests, i) break end end
      M.later(0.2, "QUEST_REMOVED", id)
      M.later(0.3, "QUEST_LOG_UPDATE")
    end,
  }

  -- skills (classic API)
  G.GetNumSkillLines = function() return #W.skills end
  G.GetSkillLineInfo = function(i)
    local s = W.skills[i]
    if not s then return end
    if s[2] then return s[1], true, true, 0, 0, 0, 0 end
    return s[1], false, false, s[3], 0, s[5], s[4]
  end

  -- professions (modern API)
  local RECIPES = {
    [3275] = { name = "亚麻绷带", item = 2580, reagents = { { 2589, 1 } }, difficulty = 3, categoryID = 1 },
    [3276] = { name = "厚亚麻绷带", item = 2581, reagents = { { 2589, 2 } }, difficulty = 3, categoryID = 1 },
    [3278] = { name = "特效治疗药水", item = 858, reagents = { { 2589, 3 }, { 7076, 1 } }, difficulty = 0, categoryID = 2, learned = false },
  }
  G.C_TradeSkillUI = {
    GetBaseProfessionInfo = function() if W.tradeskill then return { professionName = W.tradeskill, skillLevel = 270, maxSkillLevel = 300, professionID = 129 } end end,
    GetAllRecipeIDs = function() if W.tradeskill then return { 3275, 3276, 3278 } end end,
    IsDataSourceChanging = function() return false end,
    GetRecipeInfo = function(id)
      local r = RECIPES[id]
      if r then return { name = r.name, learned = r.learned ~= false, relativeDifficulty = r.difficulty, categoryID = r.categoryID, numAvailable = 3 } end
    end,
    GetRecipeSchematic = function(id)
      local r = RECIPES[id]
      if not r then return end
      local slots = {}
      for i, g in ipairs(r.reagents) do slots[i] = { reagents = { { itemID = g[1] } }, quantityRequired = g[2], optional = false } end
      return { outputItemID = r.item, reagentSlotSchematics = slots }
    end,
    GetRecipeCooldown = function() return nil end,
  }

  -- reputation
  G.C_Reputation = {
    GetNumFactions = function() return #W.factions end,
    GetFactionDataByIndex = function(i) return W.factions[i] end,
    GetFactionDataByID = function(id) for _, f in ipairs(W.factions) do if f.factionID == id then return f end end end,
    IsFactionActive = function() return true end,
  }

  -- talents (Forever: one C_Traits tree) and legacy trees
  G.GetNumTalentTabs = function() return 0 end
  G.GetNumSpecGroups = function() return 1 end
  G.C_SpecializationInfo = { GetActiveSpecGroup = function() return 1 end }
  G.C_ClassTalents = { GetActiveConfigID = function() return 100 end }
  G.C_Traits = {
    GetConfigInfo = function(id)
      if id == 100 then return { ID = 100, treeIDs = { 500 } } end
      if id == 200 then return { ID = 200, treeIDs = { 1187, 1188, 1189 } } end
    end,
    GetConfigsByType = function(kind) if kind == 3 then return { 200 } end return {} end,
    GetTreeNodes = function(tree)
      if tree == 500 then local ids = {} for id in pairs(talent) do ids[#ids + 1] = id end table.sort(ids) return ids end
      return LEGACY[tree]
    end,
    GetNodeInfo = function(config, node)
      if config == 100 then return talent[node] or { ID = 0 } end
      if LEGACY_RANKS[node] then
        return { ID = node, ranksPurchased = hidden("legacy", LEGACY_RANKS[node]), maxRanks = 3, posX = 0, posY = 0,
          activeEntry = { entryID = node + 100 }, entryIDs = { node + 100 } }
      end
      return { ID = 0 }
    end,
    GetEntryInfo = function(_, entry) return { definitionID = entry + 1000 } end,
    GetDefinitionInfo = function(def) return { spellID = def } end,
    GetTreeCurrencyInfo = function(config)
      if config == 100 then return { { traitCurrencyID = 1, quantity = 0, spent = 21 } } end
      return { { traitCurrencyID = 4225, quantity = 3, spent = 6, maxQuantity = 30 } }
    end,
    GetGroupDisplayInfoByTreeID = function() return { { groupID = 1, displayName = "戒律", orderIndex = 0 },
      { groupID = 2, displayName = "神圣", orderIndex = 1 }, { groupID = 3, displayName = "暗影", orderIndex = 2 } } end, -- 0-based like the real client
  }

  -- spells and spellbook
  G.C_Spell = {
    GetSpellInfo = function(id) return { name = "法术" .. id, spellID = id } end,
    GetSpellSubtext = function(id) if id == 10938 then return "等级 6" end end,
  }
  local BOOK = { { name = "通用", spells = { { 6603, "攻击" }, { 2479, "荣誉点数", true } } },
    { name = "暗影魔法", spells = { { 10894, "暗言术：痛", false, "等级 8" }, { 15473, "暗影形态" } } } }
  G.C_SpellBook = {
    GetNumSpellBookSkillLines = function() return #BOOK end,
    GetSpellBookSkillLineInfo = function(i)
      local offset = 0
      for k = 1, i - 1 do offset = offset + #BOOK[k].spells end
      return { name = BOOK[i].name, itemIndexOffset = offset, numSpellBookItems = #BOOK[i].spells }
    end,
    GetSpellBookItemInfo = function(index)
      for _, tab in ipairs(BOOK) do
        if index <= #tab.spells then
          local s = tab.spells[index]
          return { spellID = s[1], name = s[2], isPassive = s[3] or false, subName = s[4] }
        end
        index = index - #tab.spells
      end
    end,
  }

  -- action bars, bindings, macros
  G.HasAction = function(slot) return slot == 1 or slot == 2 or slot == 13 end
  G.GetActionInfo = function(slot)
    if slot == 1 then return "spell", 10894, "spell" end
    if slot == 2 then return "macro", 121 end
    if slot == 13 then return "item", 858 end
  end
  G.GetNumBindings = function() return 3 end
  G.GetBinding = function(i)
    if i == 1 then return "ACTIONBUTTON1", "ACTIONBAR", "1" end
    if i == 2 then return "ACTIONBUTTON2", "ACTIONBAR", "2", "SHIFT-2" end
    return "TOGGLEBACKPACK", "INTERFACE"
  end
  G.GetNumMacros = function() return 1, 1 end
  G.MAX_ACCOUNT_MACROS = 120
  G.GetMacroInfo = function(i)
    if i == 1 then return "喊话", 136243, "/s hello" end
    if i == 121 then return "治疗", 135913, "/cast [@mouseover] 快速治疗" end
  end

  -- auras: hidden in combat by raising, like the Forever client does
  G.C_UnitAuras = { GetAuraDataByIndex = function(_, i, filter)
    if W.hidden.auras then error("aura data is secret") end
    return (filter == "HARMFUL" and W.debuffs or W.auras)[i]
  end }

  -- stats
  G.UnitStat = function(_, i) local base = 40 + i * 5; return hidden("stats", base), hidden("stats", base + 30), 30, 0 end
  G.UnitResistance = function(_, i) return 0, i * 5, i * 5, 0 end
  G.UnitArmor = function() return 800, hidden("stats", 1250) end
  G.UnitAttackSpeed = function() return 2.6, nil end
  G.UnitAttackPower = function() return 120, 10, 0 end
  G.UnitRangedAttackPower = function() return 30, 0, 0 end
  G.GetCritChance = function() return 5.25 end
  G.GetRangedCritChance = function() return 5.25 end
  G.GetHitModifier = function() return 0 end
  G.GetRangedHitModifier = function() return 0 end
  G.GetSpellCritChance = function(school) return 6 + school * 0.1 end
  G.GetSpellBonusDamage = function(school) return school == 6 and 420 or 300 end
  G.GetSpellBonusHealing = function() return 650 end
  G.GetSpellHitModifier = function() return 3 end
  G.GetManaRegen = function() return 12.5, 3.75 end
  G.UnitDefense = function() return 300, 0 end
  G.GetDodgeChance = function() return 3.1 end
  G.GetParryChance = function() return 0 end
  G.GetBlockChance = function() return 0 end
  G.UnitHealthMax = function() return 3500 end
  G.UnitPowerMax = function() return 5200 end

  -- currencies, titles, pvp, collections, achievements
  G.C_CurrencyInfo = {
    GetCurrencyListSize = function() return #W.currencies end,
    GetCurrencyListInfo = function(i) return W.currencies[i] end,
    GetCurrencyInfo = function(id) if id == 1901 then return { name = "荣誉点数", quantity = 1500, maxQuantity = 75000 } end end,
  }
  G.GetNumTitles = function() return 50 end
  G.IsTitleKnown = function(i) return W.titles[i] ~= nil end
  G.GetTitleName = function(i) return W.titles[i] end
  G.GetCurrentTitle = function() return W.currentTitle end
  G.GetPVPSessionStats = function() return 2, 0 end
  G.GetPVPYesterdayStats = function() return 5, 0, 100 end
  G.GetPVPThisWeekStats = function() return 12, 300 end
  G.GetPVPLifetimeStats = function() return 340, 3, 6 end
  G.UnitPVPRank = function() return 7 end
  G.GetPVPRankInfo = function(rank) if rank == 7 then return "上士", 2 end end
  G.GetPVPRankProgress = function() return 0.4567 end
  G.C_MountJournal = {
    GetMountIDs = function() return { 6, 11, 14 } end,
    GetMountInfoByID = function(id)
      local names = { [6] = "棕色马", [11] = "白色战马", [14] = "暗夜刃齿豹" }
      return names[id], id * 100, 132261, false, true, 0, false, false, nil, false, id ~= 14, id
    end,
  }
  G.C_PetJournal = { GetNumPets = function() return 40, 7 end }
  G.GetCategoryList = function() return { 15201, 15202 } end
  G.GetCategoryInfo = function(cat) return cat == 15201 and "传承挑战" or "冒险", -1, 0 end
  G.GetCategoryNumAchievements = function(cat) return cat == 15201 and 2 or 1 end
  G.GetAchievementInfo = function(cat, i)
    if cat == 15201 and i == 1 then return 40001, "初入传承", 10, true, 12, 20, 26 end
    if cat == 15201 and i == 2 then return 40002, "传承大师", 25, false end
    if cat == 15202 then return 40100, "旅行者", 5, true, 11, 3, 26 end
  end
  G.GetTotalAchievementPoints = function() return 15 end

  -- lockouts
  G.RequestRaidInfo = function() M.later(1, "UPDATE_INSTANCE_INFO") end
  G.GetNumSavedInstances = function() return #W.lockouts end
  G.GetSavedInstanceInfo = function(i)
    local l = W.lockouts[i]
    if l then return l.name, l.id, l.reset, l.diff, true, false, 0, l.raid, l.max, l.diffName, #l.bosses, 0 end
  end
  G.GetSavedInstanceEncounterInfo = function(i, j) local b = W.lockouts[i].bosses[j]; return b[1], 0, b[2] end

  -- group and pet
  G.IsInGroup = function() return W.group ~= nil end
  G.IsInRaid = function() return W.group ~= nil and W.group.raid or false end
  G.GetNumGroupMembers = function() return W.group and W.group.size or 0 end
  G.UnitGroupRolesAssigned = function() return W.group and W.group.role or "NONE" end
  G.UnitIsGroupLeader = function() return W.group and W.group.leader or false end

  -- loot, death recap, damage meter
  G.GetNumLootItems = function() return W.lootSource and 1 or 0 end
  G.GetLootSourceInfo = function() return W.lootSource end
  G.C_DeathRecap = { GetRecapEvents = function() if not W.combat then return W.recap end end }
  G.C_DamageMeter = {
    IsDamageMeterAvailable = function() return true end,
    GetCombatSessionSourceFromType = function(_, kind, guid)
      if guid ~= W.guid or not W.meter then return nil end
      local value = W.meter[kind]
      if W.combat then value = SECRET end
      return { sourceGUID = guid, isLocalPlayer = true, totalAmount = value }
    end,
    GetSessionDurationSeconds = function() return W.meter and W.meter.secs or 0 end,
  }

  M.installStrings(G)
end

-- zhCN GlobalStrings the parser depends on (first-person lines and their third-person look-alikes).
function M.installStrings(G)
  G.LOOT_ITEM = "%s获得了物品：%s。"
  G.LOOT_ITEM_MULTIPLE = "%s获得了物品：%sx%d。"
  G.LOOT_ITEM_SELF = "你获得了物品：%s。"
  G.LOOT_ITEM_SELF_MULTIPLE = "你获得了物品：%sx%d。"
  G.LOOT_ITEM_PUSHED_SELF = "你得到了物品：%s。"
  G.LOOT_ITEM_PUSHED_SELF_MULTIPLE = "你得到了物品：%sx%d。"
  G.LOOT_ITEM_CREATED_SELF = "你制造了：%s。"
  G.LOOT_ITEM_CREATED_SELF_MULTIPLE = "你制造了：%sx%d。"
  G.LOOT_ROLL_YOU_WON = "你赢得了：%s"
  G.YOU_LOOT_MONEY = "你拾取了%s"
  G.LOOT_MONEY_SPLIT = "你分到了%s。"
  G.COMBATLOG_XPGAIN_FIRSTPERSON = "%s死亡，你获得了%d点经验值。"
  G.COMBATLOG_XPGAIN_EXHAUSTION1 = "%s死亡，你获得了%d点经验值。（%s经验值%s奖励）"
  G.SKILL_RANK_UP = "你的%s技能提高到了%d。"
  G.FACTION_STANDING_INCREASED = "你在%s中的声望值提高了%d点。"
  G.FACTION_STANDING_DECREASED = "你在%s中的声望值降低了%d点。"
  G.ERR_AUCTION_SOLD_S = "你拍卖的%s已经售出。"
  G.ERR_AUCTION_EXPIRED_S = "你拍卖的%s已经过期。"
  G.ERR_AUCTION_STARTED = "拍卖已创建。"
  G.ERR_ZONE_EXPLORED = "发现%s"
  G.ERR_ZONE_EXPLORED_XP = "发现%s：获得%d点经验值"
  G.AUCTION_SOLD_MAIL_SUBJECT = "拍卖成功：%s"
  G.AUCTION_EXPIRED_MAIL_SUBJECT = "拍卖已到期：%s"
end

return M
