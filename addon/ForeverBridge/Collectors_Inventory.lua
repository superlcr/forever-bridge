-- Containers the player owns or has open: equipment, bags, bank, mail, guild bank, own auctions and merchants.
-- Opened-storage collectors only run while their window is open; nothing here opens, selects or queries anything.
local _, ns = ...
ns = ns or ForeverBridge

local sort = table.sort

---------------------------------------------------------------- equipment

local function enchantText(slot)
  local data = ns.api("C_TooltipInfo.GetInventoryItem", "player", slot)
  local lines = ns.get(data, "lines")
  local enchantType = Enum and Enum.TooltipDataLineType and Enum.TooltipDataLineType.ItemEnchantmentPermanent
  if type(lines) ~= "table" or not enchantType then return end
  for _, line in ipairs(lines) do
    if ns.get(line, "type") == enchantType then return ns.text(ns.get(line, "leftText"), 120) end
  end
end

-- Fields 2 and 7 of an item string are the enchant and the random suffix.
local function linkField(link, index)
  local body = ns.str(link) and link:match("item:([%-%d:]*)")
  if not body then return end
  local i = 0
  for field in (body .. ":"):gmatch("([^:]*):") do
    i = i + 1
    if i == index then
      local n = tonumber(field)
      return n and n ~= 0 and n or nil
    end
  end
end

local function collectEquipment()
  local slots, any, mark = {}, false, ns.unread
  for slot = 0, 19 do
    local link = ns.str(ns.api("GetInventoryItemLink", "player", slot))
    local id = ns.itemID(link) or ns.int(ns.api("GetInventoryItemID", "player", slot))
    if id then
      any = true
      local info = ns.noteItem(link or id) or {}
      local cur, max = ns.api("GetInventoryItemDurability", slot)
      local level = ns.int(ns.api("C_Item.GetDetailedItemLevelInfo|GetDetailedItemLevelInfo", link or id)) or info.l
      local count = ns.int(ns.api("GetInventoryItemCount", "player", slot))
      slots[#slots + 1] = { slot = slot, id = id, s = ns.itemString(link), n = info.n, q = ns.int(ns.api("GetInventoryItemQuality", "player", slot)) or info.q,
        l = level, ench = linkField(link, 2), enchText = linkField(link, 2) and enchantText(slot) or nil, sfx = linkField(link, 7),
        dur = ns.int(max) and { cur = ns.int(cur), max = ns.int(max) } or nil, count = count and count > 1 and count or nil }
    end
  end
  if not any and ns.unread > mark then return nil, "retry" end
  local data = { slots = slots }
  if ns.open.merchant then
    local cost, canRepair = ns.api("GetRepairAllCost")
    cost = ns.int(cost)
    if cost then data.repairCost = cost; data.canRepair = ns.flag(canRepair) end
  else
    local old = ns.getSnap("equipment")
    data.repairCost, data.canRepair = old and old.repairCost, old and old.canRepair
  end
  return data
end

ns.collector({ kind = "equipment", fn = collectEquipment, sync = true,
  events = { PLAYER_EQUIPMENT_CHANGED = 0.5, UPDATE_INVENTORY_DURABILITY = 2, UNIT_INVENTORY_CHANGED = { delay = 1, unit = "player" },
    MERCHANT_SHOW = 0.3 } })

---------------------------------------------------------------- bags and bank

local function slotCount(bag)
  return ns.int(ns.api("C_Container.GetContainerNumSlots|GetContainerNumSlots", bag))
end

local function slotItem(bag, slot)
  if ns.has("C_Container.GetContainerItemInfo") then
    local info = ns.api("C_Container.GetContainerItemInfo", bag, slot)
    if type(info) ~= "table" then return end
    return ns.int(ns.get(info, "itemID")), ns.int(ns.get(info, "stackCount")), ns.str(ns.get(info, "hyperlink")),
      ns.int(ns.get(info, "quality")), ns.flag(ns.get(info, "isLocked")), ns.flag(ns.get(info, "isBound"))
  end
  local _, count, locked, quality, _, _, link, _, _, id, bound = ns.api("GetContainerItemInfo", bag, slot)
  return ns.int(id) or ns.itemID(link), ns.int(count), ns.str(link), ns.int(quality), ns.flag(locked), ns.flag(bound)
end

-- One container: nil when its size cannot be read.
local function readBag(bag)
  local size = slotCount(bag)
  if not size then return end
  local free, family = ns.api("C_Container.GetContainerNumFreeSlots|GetContainerNumFreeSlots", bag)
  local row = { bag = bag, size = size, free = ns.int(free), family = ns.int(family), items = {} }
  for slot = 1, size do
    local id, count, link, quality, locked, bound = slotItem(bag, slot)
    if id then
      local info = ns.noteItem(link or id) or {}
      row.items[#row.items + 1] = { slot = slot, id = id, count = count or 1, s = ns.itemString(link),
        q = quality or info.q, locked = locked or nil, bound = bound or nil }
    end
  end
  return row
end

local function bagIndex() return type(Enum) == "table" and type(Enum.BagIndex) == "table" and Enum.BagIndex or {} end

-- Forever (interface 16001) has a reagent bag after the four bags and keeps the bank in numbered character bank tabs.
function ns.isForeverBuild()
  local b = ns.build()
  return b.interface == 16001
end

function ns.bagIDs()
  local index, list = bagIndex(), {}
  list[1] = index.Backpack or BACKPACK_CONTAINER or 0
  for i = 1, NUM_BAG_SLOTS or 4 do list[#list + 1] = index["Bag_" .. i] or i end
  if index.ReagentBag or index.CharacterBankTab_1 or ns.isForeverBuild() then list[#list + 1] = index.ReagentBag or 5 end
  return list
end

function ns.bankIDs()
  local index, list = bagIndex(), {}
  if index.CharacterBankTab_1 then
    for key, id in pairs(index) do
      if type(key) == "string" and key:match("^CharacterBankTab_%d+$") then list[#list + 1] = id end
    end
    sort(list)
  elseif ns.isForeverBuild() and not index.Bank then
    for id = 6, 14 do list[#list + 1] = id end
  else
    list[1] = index.Bank or BANK_CONTAINER or -1
    local first = (NUM_BAG_SLOTS or 4) + 1
    for id = first, first + (NUM_BANKBAGSLOTS or 7) - 1 do list[#list + 1] = id end
  end
  return list
end

local function readBags(ids)
  local bags, mark = {}, ns.unread
  for _, bag in ipairs(ids) do
    local row = readBag(bag)
    if row and row.size > 0 then bags[#bags + 1] = row end
  end
  return bags, ns.unread > mark
end

local function collectBags()
  local bags, failed = readBags(ns.bagIDs())
  if #bags == 0 then return nil, failed and "retry" or "no bags read" end
  local data = { bags = bags, money = ns.int(ns.api("GetMoney")) }
  local keyring = KEYRING_CONTAINER and slotCount(KEYRING_CONTAINER)
  if keyring and keyring > 0 then data.keyring = readBag(KEYRING_CONTAINER) end
  return data
end

ns.collector({ kind = "bags", fn = collectBags, sync = true, combat = true,
  events = { BAG_UPDATE_DELAYED = 0.5, PLAYER_MONEY = 1, BAG_SLOT_FLAGS_UPDATED = 1 } })

local bankOpenedAt
ns.on("BANKFRAME_OPENED", function() bankOpenedAt = time() end)

local function purchasedSlots()
  local character = Enum and Enum.BankType and Enum.BankType.Character
  if character ~= nil then
    local n = ns.int(ns.api("C_Bank.FetchNumPurchasedBankTabs", character))
    if n then return n end
  end
  return ns.int(ns.api("GetNumBankSlots"))
end

local function collectBank()
  local bags, failed = readBags(ns.bankIDs())
  -- An unreadable bank never replaces a good one.
  if #bags == 0 or failed then return nil, "retry" end
  return { bags = bags, purchasedSlots = purchasedSlots(), openedAt = bankOpenedAt }
end

ns.collector({ kind = "bank", fn = collectBank, gate = function() return ns.open.bank end, retry = 1,
  events = { BANKFRAME_OPENED = 0.2, PLAYERBANKSLOTS_CHANGED = 0.5, PLAYERBANKBAGSLOTS_CHANGED = 0.5,
    BANK_TABS_CHANGED = 0.5, BAG_UPDATE_DELAYED = 0.5, PLAYER_INTERACTION_MANAGER_FRAME_SHOW = 0.3 } })

---------------------------------------------------------------- mail

-- Subjects the client gives auction house letters, as patterns.
local AUCTION_SUBJECTS = { "AUCTION_SOLD_MAIL_SUBJECT", "AUCTION_EXPIRED_MAIL_SUBJECT", "AUCTION_REMOVED_MAIL_SUBJECT",
  "AUCTION_OUTBID_MAIL_SUBJECT", "AUCTION_WON_MAIL_SUBJECT" }

local function auctionSubject(subject)
  for _, name in ipairs(AUCTION_SUBJECTS) do
    if ns.matchFormat(_G[name], subject) then return name:match("^AUCTION_(%a+)_MAIL"):lower() end
  end
end

-- Letter kind. Auction letters cannot be replied to, so a player cannot fake one with a subject. Senders are kept only
-- for the player's own characters (ownAlt); letter text is never read.
local function mailKind(index, sender, subject, canReply, isGM)
  local invoice = ns.str(ns.api("GetInboxInvoiceInfo", index))
  if not canReply and not isGM then
    local result = auctionSubject(subject)
    if invoice or result then return "auction", nil, result end
  end
  local own = ns.str(sender) and ns.ownCharacters(ns.char.meta.realm)[sender:match("^[^%-]+")]
  if own then return "own", sender:match("^[^%-]+") end
  if isGM or not canReply then return "npc" end
  return "player"
end

local function auctionResult(index, result)
  local invoiceType, itemName, _, bid, buyout, deposit, consignment = ns.api("GetInboxInvoiceInfo", index)
  if not (ns.str(invoiceType) or result) then return end
  -- The third return is the other party's name and is deliberately skipped.
  return { type = ns.str(invoiceType) or result, item = ns.text(itemName, 100), bid = ns.int(bid), buyout = ns.int(buyout),
    deposit = ns.int(deposit), fee = ns.int(consignment) }
end

local function collectMail()
  local shown, total = ns.api("GetInboxNumItems")
  shown = ns.int(shown)
  if not shown then return nil, "retry" end
  local slots = tonumber(ATTACHMENTS_MAX_RECEIVE) or 16
  local mails = {}
  for i = 1, shown do
    local _, _, sender, subject, money, cod, days, hasItem, _, returned, _, canReply, isGM = ns.api("GetInboxHeaderInfo", i)
    local kind, ownAlt, result = mailKind(i, sender, subject, canReply == true, isGM == true)
    local items = {}
    if hasItem then
      for a = 1, slots do
        local _, itemID, _, count = ns.api("GetInboxItem", i, a)
        local link = ns.str(ns.api("GetInboxItemLink", i, a))
        local id = ns.int(itemID) or ns.itemID(link)
        if id then
          ns.noteItem(link or id)
          items[#items + 1] = { id = id, count = ns.int(count) or 1, s = ns.itemString(link) }
        end
      end
    end
    local row = { idx = i, kind = kind, ownAlt = ownAlt, money = (ns.int(money) or 0) > 0 and ns.int(money) or nil,
      cod = (ns.int(cod) or 0) > 0 and ns.int(cod) or nil, days = ns.round(days, 2), returned = ns.flag(returned) or nil,
      items = #items > 0 and items or nil }
    if kind == "auction" then
      row.title = ns.text(subject, 120)
      row.auctionResult = auctionResult(i, result)
    end
    mails[#mails + 1] = row
  end
  return { mails = mails, shown = shown, total = math.max(ns.int(total) or shown, shown) }
end

ns.collector({ kind = "mail", fn = collectMail, gate = function() return ns.open.mail end,
  events = { MAIL_INBOX_UPDATE = 1, MAIL_SHOW = 1 } })

---------------------------------------------------------------- guild bank (only the tab the client loaded)

local function collectGuildBank()
  local guild = ns.str((ns.api("GetGuildInfo", "player")))
  local tab = ns.int(ns.api("GetCurrentGuildBankTab"))
  if not guild or not tab then return nil, "retry" end
  local name, _, canView = ns.api("GetGuildBankTabInfo", tab)
  if canView == false then return nil, "tab not viewable" end
  local items = {}
  for slot = 1, MAX_GUILDBANK_SLOTS_PER_TAB or 98 do
    local link = ns.str(ns.api("GetGuildBankItemLink", tab, slot))
    local id = ns.itemID(link)
    if id then
      local _, count = ns.api("GetGuildBankItemInfo", tab, slot)
      ns.noteItem(link)
      items[#items + 1] = { slot = slot, id = id, count = ns.int(count) or 1, s = ns.itemString(link) }
    end
  end
  -- Tabs read earlier in the same guild are kept; the current one replaces its old copy.
  local old, tabs = ns.getSnap("guildbank"), {}
  if old and old.guild == guild then
    for _, row in ipairs(old.tabs or {}) do if row.index ~= tab then tabs[#tabs + 1] = row end end
  end
  tabs[#tabs + 1] = { index = tab, name = ns.text(name, 64), items = items, t = time() }
  sort(tabs, function(a, b) return a.index < b.index end)
  return { guild = guild, tabs = tabs }
end

ns.collector({ kind = "guildbank", fn = collectGuildBank, gate = function() return ns.open.guildbank end,
  norm = function(d)
    local out = { guild = d.guild, tabs = {} }
    for i, row in ipairs(d.tabs) do out.tabs[i] = { index = row.index, name = row.name, items = row.items } end
    return out
  end,
  events = { GUILDBANKFRAME_OPENED = 1, GUILDBANKBAGSLOTS_CHANGED = 0.5, GUILDBANK_UPDATE_TABS = 1 } })

---------------------------------------------------------------- own auctions

-- Gadgetzan, Booty Bay and Everlook host the neutral auction houses (classic and modern map IDs).
local NEUTRAL_MAPS = { [1446] = true, [1434] = true, [1452] = true, [71] = true, [210] = true, [224] = true, [83] = true }

function ns.auctionHouse()
  local map = ns.int(ns.api("C_Map.GetBestMapForUnit", "player"))
  if not map then return nil end
  return NEUTRAL_MAPS[map] and "neutral" or "faction"
end

local function modernAuctions()
  local n = ns.int(ns.api("C_AuctionHouse.GetNumOwnedAuctions"))
  if not n then return end
  local list = {}
  for i = 1, n do
    local info = ns.api("C_AuctionHouse.GetOwnedAuctionInfo", i)
    if type(info) == "table" then
      local key = ns.get(info, "itemKey")
      local link = ns.str(ns.get(info, "itemLink"))
      local id = ns.itemID(link) or ns.int(ns.get(key, "itemID"))
      if link then ns.noteItem(link) elseif id then ns.noteItem(id) end
      list[#list + 1] = { id = id, count = ns.int(ns.get(info, "quantity")), buyout = ns.int(ns.get(info, "buyoutAmount")),
        bid = ns.int(ns.get(info, "bidAmount")), timeLeft = ns.int(ns.get(info, "timeLeft")),
        sold = ns.get(info, "status") == 1 or nil }
    end
  end
  return list
end

local function legacyAuctions()
  local n = ns.int(ns.api("GetNumAuctionItems", "owner"))
  if not n then return end
  local list = {}
  for i = 1, n do
    -- Bidder and owner names (returns 12-15) are never read.
    local _, _, count, _, _, _, _, minBid, _, buyout, bidAmount, _, _, _, _, saleStatus, itemID = ns.api("GetAuctionItemInfo", "owner", i)
    local link = ns.str(ns.api("GetAuctionItemLink", "owner", i))
    local id = ns.int(itemID) or ns.itemID(link)
    if id then
      ns.noteItem(link or id)
      list[#list + 1] = { id = id, count = ns.int(count), buyout = ns.int(buyout),
        bid = (ns.int(bidAmount) or 0) > 0 and ns.int(bidAmount) or ns.int(minBid),
        timeLeft = ns.int(ns.api("GetAuctionItemTimeLeft", "owner", i)), sold = saleStatus == 1 or nil }
    end
  end
  return list
end

local function collectAuctions()
  local list = modernAuctions() or legacyAuctions()
  if not list then return nil, "no owned auction API" end
  return { listings = list, house = ns.auctionHouse() }
end

-- The list is read only after the auction house UI itself asked the server for it.
ns.collector({ kind = "auctions", fn = collectAuctions, gate = function() return ns.open.auction end,
  events = { OWNED_AUCTIONS_UPDATED = 0.5, AUCTION_OWNED_LIST_UPDATE = 0.5 } })

---------------------------------------------------------------- merchants

local MERCHANT_CAP = 80

local function merchantCosts(i)
  local n = ns.int(ns.api("GetMerchantItemCostInfo", i))
  if not n or n == 0 then return end
  local out = {}
  for j = 1, n do
    local _, value, link, currencyName = ns.api("GetMerchantItemCostItem", i, j)
    out[#out + 1] = { id = ns.itemID(link), currency = ns.itemID(link) == nil and ns.str(currencyName) or nil, count = ns.int(value) }
  end
  return out
end

local function collectMerchant()
  local kind, npc = ns.guidInfo(ns.api("UnitGUID", "npc"))
  if kind ~= "Creature" or not npc then return nil, "no merchant NPC" end
  local n = ns.int(ns.api("GetMerchantNumItems"))
  if not n then return nil, "retry" end
  local items = {}
  for i = 1, n do
    local id = ns.int(ns.api("GetMerchantItemID", i)) or ns.itemID(ns.api("GetMerchantItemLink", i))
    local price, count, stock, extended
    local info = ns.api("C_MerchantFrame.GetItemInfo", i)
    if type(info) == "table" then
      price, count, stock, extended = ns.get(info, "price"), ns.get(info, "stackCount"), ns.get(info, "numAvailable"), ns.get(info, "hasExtendedCost")
    else
      local _, _, p, c, s, _, _, e = ns.api("GetMerchantItemInfo", i)
      price, count, stock, extended = p, c, s, e
    end
    if id then
      ns.noteItem(id)
      stock = ns.int(stock)
      items[#items + 1] = { id = id, price = ns.int(price), count = ns.int(count),
        stock = stock and stock >= 0 and stock or nil, extCost = extended and merchantCosts(i) or nil }
    end
  end
  if #items == 0 then return nil, "retry" end
  local npcs = {}
  local old = ns.getSnap("merchants")
  for id, row in pairs(old and old.npcs or {}) do npcs[id] = row end
  npcs[npc] = { name = ns.text(ns.api("UnitName", "npc"), 64), t = time(), items = items }
  local ids = {}
  for id in pairs(npcs) do ids[#ids + 1] = id end
  if #ids > MERCHANT_CAP then
    sort(ids, function(a, b) return (npcs[a].t or 0) < (npcs[b].t or 0) end)
    for k = 1, #ids - MERCHANT_CAP do npcs[ids[k]] = nil end
  end
  return { npcs = npcs }
end

ns.collector({ kind = "merchants", fn = collectMerchant, gate = function() return ns.open.merchant end, retry = 1,
  norm = function(d)
    local out = {}
    for id, row in pairs(d.npcs) do out[id] = { name = row.name, items = row.items } end
    return out
  end,
  events = { MERCHANT_SHOW = 0.5, MERCHANT_UPDATE = 1 } })

-- New item data can complete rows read before it loaded.
ns.on("GET_ITEM_INFO_RECEIVED", function()
  ns.schedule("equipment", 2)
  ns.schedule("bags", 2)
  if ns.open.bank then ns.schedule("bank", 2) end
end)
