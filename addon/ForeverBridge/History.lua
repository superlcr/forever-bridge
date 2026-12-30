-- History streams (design 4.3): ring buffers of the player's own events. Chat lines are matched only against the
-- client's first-person GlobalStrings ("You receive loot", "Your skill in"), so lines about other players never match.
local _, ns = ...
ns = ns or ForeverBridge

ns.STREAMS = { session = 200, money = 1500, loot = 2000, xp = 1000, level = 60, quest = 800, death = 200,
  instance = 500, encounter = 500, zone = 1000, skillup = 1000, rep = 1000, auction = 1000, craft = 1000 }

-- Appends row to hist[stream]: head is the next write position, the oldest row is overwritten when full.
function ns.addHist(stream, row, t)
  local rec, cap = ns.char, ns.STREAMS[stream]
  if not rec or not cap then return end
  local h = rec.hist[stream]
  if type(h) ~= "table" or type(h.rows) ~= "table" then
    h = { head = 1, n = cap, rows = {} }
    rec.hist[stream] = h
  end
  h.n = cap
  rec.seq = rec.seq + 1
  row.seq, row.t = rec.seq, t or time()
  local head = tonumber(h.head) or (#h.rows + 1)
  if head > cap or head < 1 then head = 1 end
  h.rows[head] = row
  h.head = head % cap + 1
  ns.publish("h." .. stream, row)
  return row
end

-- Where the player is, for tagging rows. instance is set only inside an instance.
function ns.where()
  local zone = ns.str(ns.api("GetRealZoneText")) or ns.str(ns.api("GetZoneText"))
  local inside, kind = ns.api("IsInInstance")
  local instance
  if inside == true or (kind and kind ~= "none") then instance = ns.str((ns.api("GetInstanceInfo"))) end
  return zone, instance
end

local function recent(mark, seconds)
  return mark ~= nil and ns.now() - mark <= seconds
end

---------------------------------------------------------------- money

local lastMoney
local hint = {} -- what probably caused the next money change, by GetTime()

local function moneyContext(delta)
  local open = ns.open
  -- One repair click explains one money change; a purchase right after must not inherit it.
  if recent(hint.repair, 2) and delta < 0 then hint.repair = nil; return "repair" end
  if recent(hint.lootMoney, 2) and delta > 0 then return "loot" end
  if recent(hint.quest, 2) then return "quest" end
  if recent(hint.mail, 2) or open.mail then return "mail" end
  if open.auction then return "auction" end -- posting deposits and purchases; the auction stream says which
  -- The money of a finished trade arrives after the trade window closed (seen 2026-12-27: four payments for
  -- enchants were left as other). The trade partner is never read.
  if open.trade or recent(hint.trade, 3) then return "trade" end
  -- The money of the last purchase can arrive just after the merchant window closed (seen 2026-12-27).
  if open.merchant or recent(hint.vendor, 2) then return "vendor" end
  if open.trainer then return "trainer" end
  if open.taxi or recent(hint.taxi, 3) then return "taxi" end
  return "other"
end

function ns.resetMoney()
  lastMoney = ns.int(ns.api("GetMoney"))
end

-- The coin chat line ("You loot 5 Silver") can arrive after PLAYER_MONEY on the Forever client, which left
-- dungeon coin loot as ctx=other (seen 2026-12-27). A gain therefore waits a moment for its explanation; the row
-- keeps the time of the change. An open loot window also counts as loot.
-- A raid kill can print several coin lines at once; the first one may arrive more than a second after the
-- money changed (seen 2026-12-30 in Mount Hyjal). Keep the row's time at the money change.
local MONEY_WAIT = 2.5
local lootOpen = false
ns.on("LOOT_OPENED", function() lootOpen = true end)
ns.on("LOOT_CLOSED", function() lootOpen = false; hint.lootClosed = ns.now() end)

ns.on("PLAYER_MONEY", function()
  local money = ns.int(ns.api("GetMoney"))
  if not money then return end
  if lastMoney and money ~= lastMoney then
    local delta = money - lastMoney
    local zone, instance = ns.where()
    -- The context is read now, while the window that caused it is still open.
    local ctx = moneyContext(delta)
    if ctx == "other" and delta > 0 and (lootOpen or recent(hint.lootClosed, 1)) then ctx = "loot" end
    local row = { delta = delta, total = money, ctx = ctx, zone = zone, instance = instance }
    if ctx == "other" and delta > 0 then
      -- Only an unexplained gain waits for a late coin line; it keeps the time of the change.
      local t = time()
      ns.after(MONEY_WAIT, function()
        if recent(hint.lootMoney, 3) then row.ctx = "loot" end
        ns.addHist("money", row, t)
      end)
    else
      ns.addHist("money", row)
    end
  end
  lastMoney = money
end)

-- Passive observation of the player's own clicks, to label the money change that follows.
local function hook(path, fn)
  local owner, name = path:match("^(.-)%.?([^%.]+)$")
  local target = owner == "" and _G or _G[owner]
  if type(hooksecurefunc) ~= "function" or type(target) ~= "table" or type(target[name]) ~= "function" then return end
  -- An error in a post-hook would surface in the player's own action, so none may escape.
  local function safe(...) pcall(fn, ...) end
  if owner == "" then pcall(hooksecurefunc, name, safe) else pcall(hooksecurefunc, target, name, safe) end
end
ns.hook = hook

hook("RepairAllItems", function() hint.repair = ns.now() end)
hook("TakeTaxiNode", function() hint.taxi = ns.now() end)
hook("TakeInboxMoney", function() hint.mail = ns.now() end)
hook("AutoLootMailItem", function() hint.mail = ns.now() end)
hook("TakeInboxItem", function() hint.mail = ns.now() end)
hook("BuyMerchantItem", function() hint.vendor = ns.now() end)
hook("BuybackItem", function() hint.vendor = ns.now() end)
ns.on("MERCHANT_CLOSED", function() hint.vendor = ns.now() end)
ns.on("TRADE_CLOSED", function() hint.trade = ns.now() end)

---------------------------------------------------------------- loot and crafting

local lootSource -- { npc = id } or { obj = id } of the corpse or object being looted
local lootClosedAt

local function readLootSource()
  local count = ns.int(ns.api("GetNumLootItems")) or 0
  for slot = 1, count do
    local guid = ns.api("GetLootSourceInfo", slot)
    local kind, id = ns.guidInfo(guid)
    if id and (kind == "Creature" or kind == "Vehicle") then return { npc = id } end
    if id and kind == "GameObject" then return { obj = id } end
  end
end
ns.on("LOOT_OPENED", function() lootSource, lootClosedAt = readLootSource(), nil end)
ns.on("LOOT_READY", function() lootSource = lootSource or readLootSource() end)
ns.on("LOOT_CLOSED", function() lootClosedAt = ns.now() end)

local function currentSource()
  if lootClosedAt and ns.now() - lootClosedAt > 3 then lootSource, lootClosedAt = nil, nil end
  return lootSource
end

-- First-person loot lines. The MULTIPLE variants come first: "%sx%d" also matches the single "%s" pattern.
local LOOT_FORMATS = {
  { "LOOT_ITEM_SELF_MULTIPLE", "self" }, { "LOOT_ITEM_SELF", "self" },
  { "LOOT_ITEM_PUSHED_SELF_MULTIPLE", "pushed" }, { "LOOT_ITEM_PUSHED_SELF", "pushed" },
  { "LOOT_ITEM_CREATED_SELF_MULTIPLE", "created" }, { "LOOT_ITEM_CREATED_SELF", "created" },
  { "LOOT_ROLL_YOU_WON", "roll" },
}

-- The item is the capture holding an item link. Roll lines on the Forever client start with a loot-history
-- number (seen 2026-12-27: a roll won was stored as item 102611459), so the first capture is not always it.
function ns.parseOwnLoot(msg)
  for _, row in ipairs(LOOT_FORMATS) do
    local caps = { ns.matchFormat(_G[row[1]], msg) }
    for i = 1, #caps do
      local link = caps[i]
      if type(link) == "string" and link:find("item:", 1, true) then
        local id = ns.itemID(link)
        local count = row[1]:find("_MULTIPLE$") and ns.int(tonumber(caps[i + 1])) or nil
        if id then return id, count or 1, link, row[2] end
      end
    end
  end
end

-- Item name for a history row: the cache, else the [name] of the link (item info can load after the line).
local function itemName(info, link)
  return (info and info.n) or (type(link) == "string" and link:match("|h%[(.-)%]|h")) or nil
end

local lastCast -- the player's last successful trade skill cast, for the craft stream
ns.on("UNIT_SPELLCAST_SUCCEEDED", function(_, unit, _, spellID)
  if unit ~= "player" or not (ns.open.tradeskill or ns.open.craft) then return end
  lastCast = { spell = ns.int(spellID), at = ns.now(), prof = ns.openProfession }
end)

-- Delivery may lag the roll by 10 s. Beyond the immediate window require
-- the exact item link, not just its normalized item ID and modifiers.
-- Match each win at most once; never merge two ordinary loot messages.
local ROLL_RECEIPT_WINDOW = 15
local pendingRolls = {}
ns.on("CHAT_MSG_LOOT", function(_, msg, _, _, _, _, _, _, _, _, _, _, guid)
  -- Newer clients pass the looter GUID; a line about anyone else is dropped before parsing.
  if ns.str(guid) and ns.guid and guid ~= ns.guid then return end
  local id, count, link, via = ns.parseOwnLoot(msg)
  if not id then return end
  if via == "roll" or via == "self" then
    local item = ns.itemString(link)
    for i = #pendingRolls, 1, -1 do
      local win = pendingRolls[i]
      if not recent(win.at, ROLL_RECEIPT_WINDOW) then
        table.remove(pendingRolls, i)
      elseif via == "self" and win.id == id and win.item == item and win.count == count
          and (recent(win.at, 1) or win.link == link) then
        table.remove(pendingRolls, i)
        ns.schedule("bags", 1)
        return
      end
    end
    if via == "roll" then
      pendingRolls[#pendingRolls + 1] = { at = ns.now(), id = id, item = item, count = count, link = link }
    end
  end
  -- Items taken from a letter arrive as a pushed item; they are mail, not loot.
  if via == "pushed" and (recent(hint.mail, 2) or ns.open.mail) then via = "mail" end
  -- Items bought from a merchant also arrive as pushed items; they are purchases, not loot.
  if via == "pushed" and (ns.open.merchant or recent(hint.vendor, 2)) then via = "vendor" end
  local info = ns.noteItem(link) or {}
  local zone, instance = ns.where()
  local n = itemName(info, link)
  -- n travels with the row: live readers have no item cache until the next save.
  ns.addHist("loot", { id = id, n = n, count = count, s = ns.itemString(link), q = info.q, zone = zone, instance = instance,
    src = via == "self" and currentSource() or nil, via = via })
  if via == "created" then
    local cast = lastCast and ns.now() - lastCast.at <= 5 and lastCast or nil
    ns.addHist("craft", { item = id, n = n, count = count, spell = cast and cast.spell, prof = cast and cast.prof or ns.openProfession })
  end
  ns.schedule("bags", 1)
end)

local function ownLootMoney(msg)
  for _, name in ipairs({ "YOU_LOOT_MONEY", "LOOT_MONEY_SPLIT", "YOU_LOOT_MONEY_GUILD" }) do
    -- Unanchored: the client can add text around the coins (punctuation, a guild share); seen 2026-12-28 as
    -- many Blackrock Spire coin gains left as other.
    if ns.matchFormat(_G[name], msg) or ns.matchFormat(_G[name], msg, false) then return true end
  end
end
ns.on("CHAT_MSG_MONEY", function(_, msg)
  if ownLootMoney(msg) then hint.lootMoney = ns.now() end
end)

---------------------------------------------------------------- experience and level

local xpState -- { xp, max, level, rest }
local xpPending -- delta summed until the chat line that explains it has arrived

local function readXp()
  return { xp = ns.int(ns.api("UnitXP", "player")), max = ns.int(ns.api("UnitXPMax", "player")),
    level = ns.int(ns.api("UnitLevel", "player")), rest = ns.int(ns.api("GetXPExhaustion")) }
end
function ns.resetXp() xpState = readXp() end

local function flushXp()
  local p = xpPending
  xpPending = nil
  if not p or p.delta <= 0 then return end
  local ctx = "other"
  if recent(hint.quest, 3) then ctx = "quest"
  elseif recent(hint.explore, 3) then ctx = "explore"
  elseif recent(hint.kill, 3) then ctx = "kill" end
  local zone = ns.where()
  ns.addHist("xp", { delta = p.delta, level = p.level, ctx = ctx, zone = zone,
    rested = p.rested and p.rested > 0 and p.rested or nil }, p.t)
end

ns.on("PLAYER_XP_UPDATE", function()
  local now = readXp()
  local old = xpState
  xpState = now
  if not (old and old.xp and now.xp and old.level and now.level) then return end
  local delta
  if now.level == old.level then delta = now.xp - old.xp
  elseif now.level == old.level + 1 and old.max then delta = old.max - old.xp + now.xp end
  if not delta or delta <= 0 then return end
  local rested
  if old.rest and now.rest and now.level == old.level then rested = old.rest - now.rest
  elseif old.rest and not now.rest then rested = math.min(old.rest, delta) end
  if not xpPending then
    xpPending = { delta = 0, rested = 0, t = time() }
    ns.after(0.6, flushXp)
  end
  xpPending.delta = xpPending.delta + delta
  xpPending.level = now.level
  if rested and rested > 0 then xpPending.rested = xpPending.rested + rested end
end)

ns.on("CHAT_MSG_COMBAT_XP_GAIN", function(_, msg)
  if ns.matchFormat(COMBATLOG_XPGAIN_FIRSTPERSON, msg, false) or ns.matchFormat(COMBATLOG_XPGAIN_EXHAUSTION1, msg, false) then
    hint.kill = ns.now()
  end
end)
ns.on("UI_INFO_MESSAGE", function(_, a, b)
  -- Modern clients pass (messageType, message), older ones only the message.
  local msg = type(b) == "string" and b or a
  if ns.matchFormat(ERR_ZONE_EXPLORED_XP, msg, false) or ns.matchFormat(ERR_ZONE_EXPLORED, msg, false) then
    hint.explore = ns.now()
    ns.schedule("exploration", 2)
  end
end)

ns.on("PLAYER_LEVEL_UP", function(_, level)
  local played = ns.getSnap("played")
  local entry = ns.char and ns.char.snap.played
  local total
  -- A /played answer from this session plus the time since is still exact enough to the second.
  if played and entry and ns.sessionStart and entry.t >= ns.sessionStart and played.total then
    total = played.total + (time() - entry.t)
  end
  ns.addHist("level", { level = ns.int(level) or ns.int(ns.api("UnitLevel", "player")), played = total })
  ns.schedule("player", 0.5)
end)

---------------------------------------------------------------- quests

local turnedIn, abandoning = {}, nil

local function questTitle(id)
  return ns.str(ns.api("C_QuestLog.GetTitleForQuestID", id)) or ns.questTitles and ns.questTitles[id]
end

ns.on("QUEST_ACCEPTED", function(_, a, b)
  -- Classic passes (logIndex, questID), modern clients only questID.
  local id = ns.int(b) or ns.int(a)
  if not id then return end
  ns.after(0.3, function()
    ns.addHist("quest", { ev = "accept", id = id, title = questTitle(id), level = ns.questLevels and ns.questLevels[id] })
  end)
  ns.schedule("quests", 0.5)
end)

ns.on("QUEST_TURNED_IN", function(_, id, xp, money)
  id = ns.int(id)
  if not id then return end
  hint.quest = ns.now()
  turnedIn[id] = true
  ns.addHist("quest", { ev = "turnin", id = id, title = questTitle(id), level = ns.questLevels and ns.questLevels[id],
    xp = ns.int(xp), money = ns.int(money) })
  ns.noteQuestDone(id)
  ns.schedule("quests", 0.5)
end)

local function noteAbandon()
  abandoning = ns.int(ns.api("C_QuestLog.GetAbandonQuest")) or true
end
hook("C_QuestLog.AbandonQuest", noteAbandon)
hook("AbandonQuest", noteAbandon)

ns.on("QUEST_REMOVED", function(_, id)
  id = ns.int(id)
  if not id then return end
  local title, level = questTitle(id), ns.questLevels and ns.questLevels[id]
  local wasAbandon = abandoning == id or abandoning == true
  ns.after(1, function()
    if turnedIn[id] then return end
    ns.addHist("quest", { ev = wasAbandon and "abandon" or "remove", id = id, title = title, level = level })
  end)
  if wasAbandon then abandoning = nil end
  ns.schedule("quests", 0.5)
end)

-- Called by the quest log collector when a quest became complete.
function ns.questCompleted(entry)
  ns.addHist("quest", { ev = "complete", id = entry.id, title = entry.title, level = entry.level })
end

---------------------------------------------------------------- deaths

-- The killer comes from the client's own death recap, which is hidden until combat ends. Only creature names are kept;
-- a player killer is recorded as player = true without a name.
local function readKiller(at)
  local events = ns.api("C_DeathRecap.GetRecapEvents")
  if type(events) ~= "table" then return end
  local best
  for _, e in ipairs(events) do
    local stamp = ns.num(ns.get(e, "timestamp"))
    if stamp and math.abs(stamp - at) <= 15 and (not best or stamp > best.stamp) then
      best = { stamp = stamp, guid = ns.str(ns.get(e, "sourceGUID")), name = ns.str(ns.get(e, "sourceName")) }
    end
  end
  if not best then return end
  local kind, id = ns.guidInfo(best.guid)
  if kind == "Player" then return { player = true } end
  if kind == "Creature" or kind == "Vehicle" then return { npc = id, name = ns.text(best.name, 64) } end
  return {}
end

ns.on("PLAYER_DEAD", function()
  local at, tries = time(), 0
  local zone, instance = ns.where()
  local function attempt()
    tries = tries + 1
    local killer = not ns.inCombat() and readKiller(at) or nil
    if killer or tries >= 10 then
      if killer and next(killer) == nil then killer = nil end
      ns.addHist("death", { zone = zone, instance = instance, killer = killer }, at)
    else
      ns.after(3, attempt)
    end
  end
  ns.after(1, attempt)
end)

---------------------------------------------------------------- instances, zones, encounters

local currentInstance -- { instanceID, name, type, diff, diffName, maxPlayers } or false outside
local lastZone
local lastMapID

local function readInstance()
  local inside, kind = ns.api("IsInInstance")
  if not (inside == true or (kind and kind ~= "none")) then return false end
  local name, itype, diff, diffName, maxPlayers, _, _, instanceID = ns.api("GetInstanceInfo")
  return { instanceID = ns.int(instanceID), name = ns.str(name), type = ns.str(itype) or ns.str(kind),
    diff = ns.int(diff), diffName = ns.str(diffName), maxPlayers = ns.int(maxPlayers) }
end

local function copy(t, extra)
  local out = {}
  for k, v in pairs(t) do out[k] = v end
  for k, v in pairs(extra or {}) do out[k] = v end
  return out
end

function ns.checkInstance()
  local now = readInstance()
  local old = currentInstance
  if old == nil then currentInstance = now; return end -- first read after load: no transition known
  local same = old and now and old.instanceID == now.instanceID and old.diff == now.diff
  if same or (old == false and now == false) then return end
  if old then ns.addHist("instance", copy(old, { ev = "leave" })) end
  if now then ns.addHist("instance", copy(now, { ev = "enter" })) end
  currentInstance = now
end

-- At load the instance is read without a transition; a login inside an instance still counts as entering it.
function ns.startInstance(initial)
  currentInstance = readInstance()
  if initial and currentInstance then ns.addHist("instance", copy(currentInstance, { ev = "enter" })) end
end

-- A zone or subzone change is written only once the player has stayed there this long. The client can
-- alternate the area and subzone names while standing still (seen 2026-12-27 in Darnassus and 2026-12-30
-- in Mount Hyjal: "海加尔峰" / "根源尖塔"). Only a map change is immediate. Rows keep the time of the
-- first change seen.
local ZONE_SETTLE = 5
local pendingZone

local function readZone()
  local zone = ns.str(ns.api("GetRealZoneText")) or ns.str(ns.api("GetZoneText"))
  local subzone = ns.str(ns.api("GetSubZoneText"))
  -- In a city the client alternates between subzone = city name and no subzone while standing still
  -- (seen 2026-12-27 in Darnassus, every few seconds). Both mean "the city itself".
  if subzone == zone then subzone = nil end
  return zone, subzone, zone and (zone .. "|" .. tostring(subzone))
end

-- After /reload the previous zone row is still the current place; seed from it so a reload writes no row
-- (seen 2026-12-27: every reload in Ironforge added "entered Ironforge").
local function seedLastZone()
  local h = ns.char and ns.char.hist and ns.char.hist.zone
  if type(h) ~= "table" or type(h.rows) ~= "table" then return end
  local best
  for _, row in pairs(h.rows) do
    if type(row) == "table" and type(row.seq) == "number" and (not best or row.seq > best.seq) then best = row end
  end
  if best and best.zone then
    local sub = best.subzone
    if sub == best.zone then sub = nil end
    lastZone = best.zone .. "|" .. tostring(sub)
    lastMapID = type(best.mapID) == "number" and best.mapID or nil
  end
end

function ns.checkZone()
  if lastZone == nil then seedLastZone() end
  local zone, subzone, key = readZone()
  if not zone then return end
  if key == lastZone then pendingZone = nil; return end
  local row = { mapID = ns.int(ns.api("C_Map.GetBestMapForUnit", "player")), zone = zone, subzone = subzone }
  local mapID = ns.int(ns.api("C_Map.GetBestMapForUnit", "player"))
  if lastZone == nil or (mapID ~= nil and lastMapID ~= nil and mapID ~= lastMapID) then
    pendingZone, lastZone = nil, key
    lastMapID = mapID
    ns.addHist("zone", row)
    return
  end
  if mapID ~= nil then lastMapID = mapID end
  local mine = { key = key, row = row, t = time() }
  pendingZone = mine
  ns.after(ZONE_SETTLE, function()
    if pendingZone ~= mine then return end
    pendingZone = nil
    local _, _, now = readZone()
    if now ~= mine.key then return end -- moved on; that move scheduled its own check
    lastZone = mine.key
    ns.addHist("zone", mine.row, mine.t)
  end)
end

for _, event in ipairs({ "ZONE_CHANGED_NEW_AREA", "ZONE_CHANGED", "ZONE_CHANGED_INDOORS" }) do
  ns.on(event, function()
    ns.after(0.3, function() ns.checkZone(); ns.checkInstance() end)
  end)
end

local encounter -- the running encounter

-- The damage meter is asked about the player alone, after combat, because it hides numbers while it lasts.
local function meterTotal(kind, guid)
  local types, sessions = Enum and Enum.DamageMeterType, Enum and Enum.DamageMeterSessionType
  if type(types) ~= "table" or type(sessions) ~= "table" or types[kind] == nil then return end
  local source = ns.api("C_DamageMeter.GetCombatSessionSourceFromType", sessions.Current, types[kind], guid)
  if type(source) ~= "table" then return end
  local owner = ns.get(source, "sourceGUID")
  if owner ~= nil and owner ~= guid then return end
  return ns.int(ns.get(source, "totalAmount"))
end

local function readMeter()
  if not ns.has("C_DamageMeter.GetCombatSessionSourceFromType") or not ns.guid then return end
  local available = ns.api("C_DamageMeter.IsDamageMeterAvailable")
  if available == false then return end
  local m = { dmg = meterTotal("DamageDone", ns.guid), heal = meterTotal("HealingDone", ns.guid),
    taken = meterTotal("DamageTaken", ns.guid), interrupts = meterTotal("Interrupts", ns.guid),
    dispels = meterTotal("Dispels", ns.guid) }
  local sessions = Enum and Enum.DamageMeterSessionType
  local secs = sessions and ns.num(ns.api("C_DamageMeter.GetSessionDurationSeconds", sessions.Current))
  -- An idle meter answers 0 everywhere; only a measured session makes zeros facts.
  if not ((secs and secs > 0) or (m.dmg or 0) > 0 or (m.heal or 0) > 0 or (m.taken or 0) > 0) then return end
  if secs and secs > 0 and m.dmg then m.dps = ns.round(m.dmg / secs, 1) end
  return m
end

ns.on("ENCOUNTER_START", function(_, id, name, diff, size)
  encounter = { id = ns.int(id), name = ns.str(name), diff = ns.int(diff), size = ns.int(size), at = ns.now() }
  ns.addHist("encounter", { ev = "start", id = encounter.id, name = encounter.name, diff = encounter.diff, size = encounter.size })
end)

ns.on("ENCOUNTER_END", function(_, id, name, diff, size, success)
  local started = encounter and encounter.id == ns.int(id) and encounter.at or nil
  local row = { ev = "end", id = ns.int(id), name = ns.str(name), diff = ns.int(diff), size = ns.int(size),
    ok = success == 1 or success == true, dur = started and ns.round(ns.now() - started, 0) or nil }
  local t, tries = time(), 0
  encounter = nil
  local function attempt()
    tries = tries + 1
    if ns.inCombat() and tries < 40 then ns.after(1.5, attempt); return end
    local meter = readMeter()
    if not meter and tries < 6 then ns.after(1.5, attempt); return end
    row.meter = meter
    ns.addHist("encounter", row, t)
  end
  ns.after(1, attempt)
  ns.schedule("lockouts", 2)
end)

---------------------------------------------------------------- skills and reputation

ns.on("CHAT_MSG_SKILL", function(_, msg)
  local skill, rank = ns.matchFormat(SKILL_RANK_UP, msg)
  rank = tonumber(rank)
  if not (skill and rank) then return end
  local from
  for _, line in ipairs((ns.getSnap("skills") or {}).lines or {}) do
    if line.name == skill then from = line.rank end
  end
  if not from or from >= rank then from = rank - 1 end
  ns.addHist("skillup", { skill = skill, from = from, to = rank })
  ns.schedule("skills", 1)
end)

local REP_FORMATS = { { "FACTION_STANDING_INCREASED", 1 }, { "FACTION_STANDING_INCREASED_BONUS", 1 },
  { "FACTION_STANDING_INCREASED_ACH_BONUS", 1 }, { "FACTION_STANDING_INCREASED_DOUBLE_BONUS", 1 },
  { "FACTION_STANDING_DECREASED", -1 } }

function ns.parseRep(msg)
  for _, row in ipairs(REP_FORMATS) do
    local name, amount = ns.matchFormat(_G[row[1]], msg)
    if name and tonumber(amount) then return name, tonumber(amount) * row[2] end
  end
end

ns.on("CHAT_MSG_COMBAT_FACTION_CHANGE", function(_, msg)
  local name, delta = ns.parseRep(msg)
  if not name then return end
  local id
  for _, f in ipairs((ns.getSnap("reputation") or {}).factions or {}) do
    if f.name == name then id = f.id end
  end
  local standing, value
  local data = id and ns.api("C_Reputation.GetFactionDataByID", id)
  if type(data) == "table" then
    standing, value = ns.int(ns.get(data, "reaction")), ns.int(ns.get(data, "currentStanding"))
  elseif id then
    local _, _, s, _, _, v = ns.api("GetFactionInfoByID", id)
    standing, value = ns.int(s), ns.int(v)
  end
  ns.addHist("rep", { id = id, name = name, delta = delta, standing = standing, value = value })
  ns.schedule("reputation", 1)
end)

---------------------------------------------------------------- auctions

-- Results arrive as system lines naming only the item. Buyers and sellers are never part of them.
local AUCTION_FORMATS = { { "ERR_AUCTION_SOLD_S", "sold" }, { "ERR_AUCTION_EXPIRED_S", "expired" },
  { "ERR_AUCTION_WON_S", "won" }, { "ERR_AUCTION_OUTBID_S", "outbid" }, { "ERR_AUCTION_REMOVED_S", "cancel" } }
local lastPost

local function auctionItem(name)
  local id = ns.itemID(name)
  if id then return id end
  local ids = ns.itemsNamed(name)
  if #ids == 1 then return ids[1] end
end

ns.on("CHAT_MSG_SYSTEM", function(_, msg)
  -- In combat the client passes some system lines as secret strings: comparing one raises an error
  -- (seen 2026-12-27). Hidden lines are skipped.
  if type(msg) ~= "string" or ns.secret(msg) then return end
  for _, row in ipairs(AUCTION_FORMATS) do
    local name = ns.matchFormat(_G[row[1]], msg)
    if name then
      ns.addHist("auction", { ev = row[2], id = auctionItem(name), name = ns.text(name, 100) })
      return
    end
  end
  if ERR_AUCTION_STARTED and msg == ERR_AUCTION_STARTED and not recent(lastPost, 3) then
    ns.addHist("auction", { ev = "post" })
  end
end)

local function itemAt(location)
  if type(location) ~= "table" then return end
  local link = ns.api("C_Item.GetItemLink", location)
  return ns.itemID(link) or ns.int(ns.api("C_Item.GetItemID", location))
end

local function posted(row)
  lastPost = ns.now()
  row.ev = "post"
  ns.addHist("auction", row)
  ns.schedule("auctions", 2)
end

hook("C_AuctionHouse.PostItem", function(location, _, quantity, _, buyout)
  posted({ id = itemAt(location), count = ns.int(quantity), price = ns.int(buyout) })
end)
hook("C_AuctionHouse.PostCommodity", function(location, _, quantity, unitPrice)
  local count = ns.int(quantity)
  posted({ id = itemAt(location), count = count, price = ns.int(unitPrice) and count and ns.int(unitPrice) * count })
end)
-- Purchases: post-hooks only record what the player clicked; the client already did the buying.
local pendingBuy -- { id, count } of the last StartCommoditiesPurchase, confirmed by ConfirmCommoditiesPurchase
hook("C_AuctionHouse.StartCommoditiesPurchase", function(itemID, quantity)
  pendingBuy = { id = ns.int(itemID), count = ns.int(quantity), at = ns.now() }
end)
hook("C_AuctionHouse.ConfirmCommoditiesPurchase", function(itemID, quantity)
  local id, count = ns.int(itemID), ns.int(quantity)
  if pendingBuy and (not id or pendingBuy.id == id) and ns.now() - pendingBuy.at < 120 then
    id, count = id or pendingBuy.id, count or pendingBuy.count
  end
  pendingBuy = nil
  ns.addHist("auction", { ev = "buy", id = id, count = count })
end)
hook("C_AuctionHouse.PlaceBid", function(auctionID, bidAmount)
  ns.addHist("auction", { ev = "bid", price = ns.int(bidAmount) })
end)
hook("PlaceAuctionBid", function(_, index, bid)
  local name, _, count = ns.api("GetAuctionItemInfo", "list", index)
  ns.addHist("auction", { ev = "bid", id = auctionItem(ns.str(name)), count = ns.int(count), price = ns.int(bid) })
end)

hook("PostAuction", function(_, buyout, _, stackSize, numStacks)
  local name, _, count = ns.api("GetAuctionSellItemInfo")
  local stacks = ns.int(numStacks) or 1
  posted({ id = auctionItem(ns.str(name)), count = (ns.int(stackSize) or ns.int(count) or 1) * stacks, price = ns.int(buyout) })
end)

---------------------------------------------------------------- session

function ns.sessionRow(ev)
  local played = ns.getSnap("played")
  local zone = ns.where()
  -- During PLAYER_LOGOUT the Forever client answers GetMoney with 0 (seen 2026-12-27); keep the last real amount.
  local money = ns.int(ns.api("GetMoney"))
  if ev == "logout" and (money == nil or money == 0) and lastMoney and lastMoney > 0 then money = lastMoney end
  ns.addHist("session", { ev = ev, money = money, xp = ns.int(ns.api("UnitXP", "player")),
    level = ns.int(ns.api("UnitLevel", "player")), zone = zone, played = played and played.total or nil })
end
