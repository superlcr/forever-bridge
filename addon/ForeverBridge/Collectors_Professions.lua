-- The open profession window, stored as prof.<name>. Only the player's own window is read: linked, guild and NPC
-- crafting views belong to someone else and are skipped. Filters and selections are never touched.
local _, ns = ...
ns = ns or ForeverBridge

local DIFFICULTY = { optimal = "optimal", medium = "medium", easy = "easy", trivial = "trivial", header = "header",
  subheader = "header", difficult = "optimal" }

local function difficulty(value)
  if type(value) == "string" then return DIFFICULTY[value:lower()] end
  local names = Enum and (Enum.TradeskillRelativeDifficulty or Enum.TradeSkillRelativeDifficulty)
  if type(value) ~= "number" or type(names) ~= "table" then return end
  for key, v in pairs(names) do
    if v == value then return DIFFICULTY[key:lower()] end
  end
end

local function foreignWindow()
  for _, path in ipairs({ "C_TradeSkillUI.IsTradeSkillLinked", "C_TradeSkillUI.IsTradeSkillGuild",
    "C_TradeSkillUI.IsNPCCrafting", "IsTradeSkillLinked", "IsTradeSkillGuild" }) do
    if ns.api(path) == true then return true end
  end
  return false
end

local function reagentRow(id, count, link)
  id = id or ns.itemID(link)
  local info = id and ns.noteItem(link or id) or {}
  return { id = id, count = ns.int(count), n = info.n }
end

local function cooldown(seconds)
  seconds = ns.num(seconds)
  if seconds and seconds > 0 then return math.ceil(seconds) end
end

local function modernRecipes()
  local base = ns.api("C_TradeSkillUI.GetBaseProfessionInfo")
  local ids = ns.api("C_TradeSkillUI.GetAllRecipeIDs")
  if type(base) ~= "table" or type(ids) ~= "table" then return end
  if ns.api("C_TradeSkillUI.IsDataSourceChanging") == true then return nil, "retry" end
  local recipes = {}
  for _, rid in ipairs(ids) do
    local info = ns.api("C_TradeSkillUI.GetRecipeInfo", rid)
    if type(info) == "table" and ns.get(info, "learned") then
      local row = { name = ns.str(ns.get(info, "name")), spell = ns.int(rid), cat = ns.int(ns.get(info, "categoryID")),
        type = difficulty(ns.get(info, "relativeDifficulty")) or difficulty(ns.get(info, "skillType")),
        avail = ns.int(ns.get(info, "numAvailable")), reagents = {} }
      ns.noteSpell(rid, row.name)
      local schematic = ns.api("C_TradeSkillUI.GetRecipeSchematic", rid, false)
      if type(schematic) == "table" then
        row.item = ns.int(ns.get(schematic, "outputItemID"))
        for _, slot in ipairs(ns.get(schematic, "reagentSlotSchematics") or {}) do
          local first = type(slot) == "table" and type(slot.reagents) == "table" and slot.reagents[1]
          if first and not ns.get(slot, "optional") and ns.int(ns.get(first, "itemID")) then
            row.reagents[#row.reagents + 1] = reagentRow(ns.int(first.itemID), ns.get(slot, "quantityRequired"))
          end
        end
      end
      if row.item then ns.noteItem(row.item) end
      row.cd = cooldown((ns.api("C_TradeSkillUI.GetRecipeCooldown", rid)))
      recipes[#recipes + 1] = row
    end
  end
  return { name = ns.str(ns.get(base, "professionName")), rank = ns.int(ns.get(base, "skillLevel")),
    max = ns.int(ns.get(base, "maxSkillLevel")), recipes = recipes }
end

local function legacyRecipes()
  local n = ns.int(ns.api("GetNumTradeSkills"))
  if not n then return end
  local name, rank, max = ns.api("GetTradeSkillLine")
  local recipes = {}
  for i = 1, n do
    local title, kind, available = ns.api("GetTradeSkillInfo", i)
    local row = { name = ns.str(title), type = difficulty(kind), avail = ns.int(available) }
    if row.type ~= "header" then
      local recipeLink = ns.str(ns.api("GetTradeSkillRecipeLink", i))
      row.spell = recipeLink and tonumber(recipeLink:match("enchant:(%d+)")) or nil
      local itemLink = ns.str(ns.api("GetTradeSkillItemLink", i))
      row.item = ns.itemID(itemLink)
      if itemLink then ns.noteItem(itemLink) end
      if row.spell then ns.noteSpell(row.spell, row.name) end
      row.cd = cooldown((ns.api("GetTradeSkillCooldown", i)))
      row.reagents = {}
      for r = 1, ns.int(ns.api("GetTradeSkillNumReagents", i)) or 0 do
        local _, _, count = ns.api("GetTradeSkillReagentInfo", i, r)
        row.reagents[#row.reagents + 1] = reagentRow(nil, count, ns.str(ns.api("GetTradeSkillReagentItemLink", i, r)))
      end
    end
    recipes[#recipes + 1] = row
  end
  return { name = ns.str(name), rank = ns.int(rank), max = ns.int(max), recipes = recipes }
end

-- Enchanting and Beast Training use the separate Craft window on classic-style clients.
local function craftRecipes()
  local n = ns.int(ns.api("GetNumCrafts"))
  if not n then return end
  local name, rank, max = ns.api("GetCraftDisplaySkillLine")
  local recipes = {}
  for i = 1, n do
    local title, _, kind, available = ns.api("GetCraftInfo", i)
    local row = { name = ns.str(title), type = difficulty(kind), avail = ns.int(available) }
    if row.type ~= "header" then
      local link = ns.str(ns.api("GetCraftRecipeLink", i)) or ns.str(ns.api("GetCraftItemLink", i))
      row.spell = link and tonumber(link:match("enchant:(%d+)")) or nil
      row.item = ns.itemID(link)
      row.reagents = {}
      for r = 1, ns.int(ns.api("GetCraftNumReagents", i)) or 0 do
        local _, _, count = ns.api("GetCraftReagentInfo", i, r)
        row.reagents[#row.reagents + 1] = reagentRow(nil, count, ns.str(ns.api("GetCraftReagentItemLink", i, r)))
      end
    end
    recipes[#recipes + 1] = row
  end
  return { name = ns.str(name), rank = ns.int(rank), max = ns.int(max), recipes = recipes }
end

local function collectProfession()
  if foreignWindow() then return nil, "not the player's own profession window" end
  local data, reason
  if ns.open.craft and not ns.open.tradeskill then data = craftRecipes()
  else
    data, reason = modernRecipes()
    if not data and reason ~= "retry" then data = legacyRecipes() end
  end
  if not data then return nil, reason or "retry" end
  if not data.name then return nil, "retry" end
  -- A window can open before its list has loaded.
  if #data.recipes == 0 then return nil, "retry" end
  ns.openProfession = data.name
  return data, nil, "prof." .. data.name
end

ns.collector({ kind = "profession", fn = collectProfession, retry = 1,
  gate = function() return ns.open.tradeskill or ns.open.craft end,
  -- Cooldowns tick down; comparing without them keeps an unchanged list from counting as a change.
  norm = function(d)
    local out = { name = d.name, rank = d.rank, max = d.max, recipes = {} }
    for i, r in ipairs(d.recipes) do
      out.recipes[i] = { r.name, r.spell, r.item, r.type, r.avail, r.cd and true or false, r.reagents }
    end
    return out
  end,
  events = { TRADE_SKILL_SHOW = 0.3, TRADE_SKILL_LIST_UPDATE = 0.5, TRADE_SKILL_UPDATE = 0.5,
    TRADE_SKILL_DATA_SOURCE_CHANGED = 0.5, NEW_RECIPE_LEARNED = 1, CRAFT_SHOW = 0.3, CRAFT_UPDATE = 0.5 } })

ns.on("TRADE_SKILL_CLOSE", function() ns.openProfession = nil end)
ns.on("CRAFT_CLOSE", function() ns.openProfession = nil end)
