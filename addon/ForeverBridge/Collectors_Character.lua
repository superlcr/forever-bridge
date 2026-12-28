-- Character sheet snapshots: stats, talents, legacy trees, spellbook, action bars and auras.
-- All of them are deferred while in combat and run again on PLAYER_REGEN_ENABLED.
local _, ns = ...
ns = ns or ForeverBridge

local sort = table.sort

---------------------------------------------------------------- stats

local ATTRS = { "str", "agi", "sta", "int", "spi" }
local SCHOOLS = { "holy", "fire", "nature", "frost", "shadow", "arcane" }

local function ap(fn)
  local base, pos, neg = ns.api(fn, "player")
  base = ns.num(base)
  if not base then return end
  return ns.int(base + (ns.num(pos) or 0) + (ns.num(neg) or 0))
end

local function collectStats()
  local mark = ns.unread
  local attrs = {}
  for i, key in ipairs(ATTRS) do
    local base, eff = ns.api("UnitStat", "player", i)
    if ns.num(eff) then attrs[key] = { base = ns.int(base), eff = ns.int(eff) } end
  end
  -- More than one hidden or failed read in the attribute block: the sheet is hidden, keep the last one.
  if next(attrs) == nil and ns.unread - mark > 1 then return nil, "hidden" end
  local resist = {}
  for i, key in ipairs(SCHOOLS) do
    local base, total = ns.api("UnitResistance", "player", i)
    resist[key] = ns.int(total) or ns.int(base)
  end
  local _, armor = ns.api("UnitArmor", "player")
  local mainSpeed, offSpeed = ns.api("UnitAttackSpeed", "player")
  local spell = { crit = {}, dmg = {}, heal = ns.int(ns.api("GetSpellBonusHealing")), hit = ns.round(ns.api("GetSpellHitModifier"), 2) }
  for i, key in ipairs(SCHOOLS) do
    -- Spell schools are numbered from 2 (holy); 1 is physical.
    spell.crit[key] = ns.round(ns.api("GetSpellCritChance", i + 1), 2)
    spell.dmg[key] = ns.int(ns.api("GetSpellBonusDamage", i + 1))
  end
  local regenBase, regenCasting = ns.api("GetManaRegen")
  local defBase, defMod = ns.api("UnitDefense", "player")
  local data = {
    attrs = attrs, hp = ns.int(ns.api("UnitHealthMax", "player")), mp = ns.int(ns.api("UnitPowerMax", "player", 0)),
    armor = ns.int(armor), resist = resist,
    melee = { ap = ap("UnitAttackPower"), crit = ns.round(ns.api("GetCritChance"), 2), hit = ns.round(ns.api("GetHitModifier"), 2),
      speed = mainSpeed and { main = ns.round(mainSpeed, 2), off = ns.round(offSpeed, 2) } or nil },
    ranged = { ap = ap("UnitRangedAttackPower"), crit = ns.round(ns.api("GetRangedCritChance"), 2),
      hit = ns.round(ns.api("GetRangedHitModifier"), 2) },
    spell = spell,
    regen = { base = ns.round(regenBase, 2), casting = ns.round(regenCasting, 2) },
    def = { defense = ns.num(defBase) and ns.int(defBase + (ns.num(defMod) or 0)) or nil,
      dodge = ns.round(ns.api("GetDodgeChance"), 2), parry = ns.round(ns.api("GetParryChance"), 2),
      block = ns.round(ns.api("GetBlockChance"), 2) },
  }
  if next(attrs) == nil and not data.hp then return nil, "no stat reads" end
  return data
end

ns.collector({ kind = "stats", fn = collectStats, sync = true, combat = true,
  events = { UNIT_STATS = { delay = 1, unit = "player" }, UNIT_AURA = { delay = 1.5, unit = "player" },
    PLAYER_EQUIPMENT_CHANGED = 1, UNIT_RESISTANCES = { delay = 1, unit = "player" }, UNIT_MAXHEALTH = { delay = 1, unit = "player" },
    PLAYER_DAMAGE_DONE_MODS = 1, COMBAT_RATING_UPDATE = 1 } })

---------------------------------------------------------------- talents

local function legacyTalentGroup(group)
  local trees = {}
  for tab = 1, ns.int(ns.api("GetNumTalentTabs", false, false)) or 0 do
    local a, b = ns.api("GetTalentTabInfo", tab, false, false, group)
    -- Older clients return the name first, newer ones an ID and then the name.
    local tree = { name = type(a) == "string" and a or ns.str(b), spent = 0, nodes = {} }
    for i = 1, ns.int(ns.api("GetNumTalents", tab, false, false)) or 0 do
      local name, _, tier, col, rank, max = ns.api("GetTalentInfo", tab, i, false, false, group)
      rank = ns.int(rank) or 0
      tree.spent = tree.spent + rank
      if ns.str(name) then
        tree.nodes[#tree.nodes + 1] = { id = tab * 100 + i, name = name, rank = rank, max = ns.int(max), tier = ns.int(tier), col = ns.int(col) }
      end
    end
    trees[#trees + 1] = tree
  end
  return trees
end

-- One node of a C_Traits tree with its spell name.
local function traitNode(config, nodeID)
  local info = ns.api("C_Traits.GetNodeInfo", config, nodeID)
  if type(info) ~= "table" or ns.get(info, "ID") == 0 then return end
  local entry = type(info.activeEntry) == "table" and ns.int(info.activeEntry.entryID)
  if not entry and type(info.entryIDs) == "table" then entry = ns.int(info.entryIDs[1]) end
  local name, spell
  local e = entry and ns.api("C_Traits.GetEntryInfo", config, entry)
  local def = ns.int(ns.get(e, "definitionID"))
  local d = def and ns.api("C_Traits.GetDefinitionInfo", def)
  if type(d) == "table" then
    spell = ns.int(ns.get(d, "spellID"))
    name = ns.str(ns.get(d, "overrideName"))
    local s = spell and ns.noteSpell(spell)
    name = name or (s and s.n)
  end
  return { id = nodeID, name = name, spell = spell, rank = ns.int(ns.get(info, "ranksPurchased")) or 0,
    max = ns.int(ns.get(info, "maxRanks")), x = ns.num(ns.get(info, "posX")) or 0, y = ns.num(ns.get(info, "posY")) or 0 }
end

-- Forever keeps the three class trees in one C_Traits tree, laid out side by side. Columns are grouped into trees
-- where the horizontal distance to the next column is largest.
local function splitColumns(nodes, count)
  local xs, seen = {}, {}
  for _, n in ipairs(nodes) do if not seen[n.x] then seen[n.x] = true; xs[#xs + 1] = n.x end end
  sort(xs)
  local gaps = {}
  for i = 2, #xs do gaps[#gaps + 1] = { at = xs[i], width = xs[i] - xs[i - 1] } end
  sort(gaps, function(a, b) if a.width ~= b.width then return a.width > b.width end return a.at < b.at end)
  local bounds = {}
  for i = 1, math.min(count - 1, #gaps) do bounds[#bounds + 1] = gaps[i].at end
  sort(bounds)
  for _, n in ipairs(nodes) do
    n.tree = 1
    for _, b in ipairs(bounds) do if n.x >= b then n.tree = n.tree + 1 end end
  end
  return #bounds + 1
end

local function rankIndex(values)
  local list, seen, index = {}, {}, {}
  for _, v in ipairs(values) do if not seen[v] then seen[v] = true; list[#list + 1] = v end end
  sort(list)
  for i, v in ipairs(list) do index[v] = i end
  return index
end

local function traitTrees(config)
  local info = ns.api("C_Traits.GetConfigInfo", config)
  local treeID = type(info) == "table" and type(info.treeIDs) == "table" and ns.int(info.treeIDs[1])
  if not treeID then return end
  local nodes = {}
  for _, id in ipairs(ns.api("C_Traits.GetTreeNodes", treeID) or {}) do
    local node = traitNode(config, id)
    if node then nodes[#nodes + 1] = node end
  end
  if #nodes == 0 then return end
  local count = splitColumns(nodes, 3)
  local trees = {}
  for t = 1, count do
    local members, xs, ys = {}, {}, {}
    for _, n in ipairs(nodes) do
      if n.tree == t then members[#members + 1] = n; xs[#xs + 1] = n.x; ys[#ys + 1] = n.y end
    end
    local col, tier = rankIndex(xs), rankIndex(ys)
    local tree = { spent = 0, nodes = {} }
    for _, n in ipairs(members) do
      tree.spent = tree.spent + n.rank
      tree.nodes[#tree.nodes + 1] = { id = n.id, name = n.name, spell = n.spell, rank = n.rank, max = n.max, tier = tier[n.y], col = col[n.x] }
    end
    sort(tree.nodes, function(a, b) if a.tier ~= b.tier then return a.tier < b.tier end return a.col < b.col end)
    trees[t] = tree
  end
  -- Tree titles come from the talent window's group display names, when the client offers them.
  -- orderIndex is 0-based on the Forever 1.60.1 client (seen 2026-12-27: 0 奥术, 1 火焰, 2 冰霜), so the
  -- lowest index the client reports maps to the leftmost tree.
  local rows, base = {}, nil
  for _, row in ipairs(ns.api("C_Traits.GetGroupDisplayInfoByTreeID", treeID) or {}) do
    local index = ns.int(ns.get(row, "orderIndex"))
    local name = ns.str(ns.get(row, "displayName"))
    if index and name then
      rows[#rows + 1] = { index = index, name = name }
      if not base or index < base then base = index end
    end
  end
  for _, row in ipairs(rows) do
    local tree = trees[row.index - base + 1]
    if tree then tree.name = row.name end
  end
  local currency = ns.api("C_Traits.GetTreeCurrencyInfo", config, treeID, false)
  local unspent = type(currency) == "table" and ns.int(ns.get(currency[1], "quantity")) or nil
  return trees, unspent
end

local function collectTalents()
  local active = ns.int(ns.api("C_SpecializationInfo.GetActiveSpecGroup|GetActiveTalentGroup|GetActiveSpecGroup")) or 1
  local numGroups = ns.int(ns.api("GetNumSpecGroups|GetNumTalentGroups")) or 1
  local data = { activeGroup = active, numGroups = numGroups, groups = {} }
  if (ns.int(ns.api("GetNumTalentTabs", false, false)) or 0) > 0 then
    for g = 1, numGroups do data.groups[#data.groups + 1] = { group = g, trees = legacyTalentGroup(g) } end
    data.unspent = ns.int(ns.api("UnitCharacterPoints", "player")) or ns.int(ns.api("GetUnspentTalentPoints", false, false, active))
    return data
  end
  local config = ns.int(ns.api("C_ClassTalents.GetActiveConfigID"))
  if not config then return nil, ns.has("C_ClassTalents.GetActiveConfigID") and "retry" or "no talent API" end
  local trees, unspent = traitTrees(config)
  if not trees then return nil, "retry" end
  data.groups[1] = { group = active, trees = trees }
  data.unspent = unspent
  return data
end

ns.collector({ kind = "talents", fn = collectTalents, sync = true, combat = true, retry = 5,
  events = { CHARACTER_POINTS_CHANGED = 1, PLAYER_TALENT_UPDATE = 1, ACTIVE_TALENT_GROUP_CHANGED = 1,
    TRAIT_CONFIG_UPDATED = 1, TRAIT_TREE_CHANGED = 1, PLAYER_SPECIALIZATION_CHANGED = 1 } })

---------------------------------------------------------------- legacy (Forever's account progression trees)

-- TraitTree and TraitCurrency IDs of the Forever 1.60.1 client; names as the client shows them.
local LEGACY_TREES = { { 1187, "专业" }, { 1188, "冒险" }, { 1189, "充裕" } }
local LEGACY_CURRENCY = 4225
local LEGACY_CONFIG_TYPE = 3

local function collectLegacy()
  if not ns.has("C_Traits.GetConfigsByType") then return nil, "no legacy tree API" end
  local configs = ns.api("C_Traits.GetConfigsByType", LEGACY_CONFIG_TYPE)
  local config = type(configs) == "table" and ns.int(configs[1])
  if not config then return nil, "retry" end
  local info = ns.api("C_Traits.GetConfigInfo", config)
  local configured = {}
  for _, id in ipairs(type(info) == "table" and type(info.treeIDs) == "table" and info.treeIDs or {}) do configured[id] = true end
  local trees, points = {}, nil
  for _, row in ipairs(LEGACY_TREES) do
    local treeID, label = row[1], row[2]
    local nodeIDs = configured[treeID] and ns.api("C_Traits.GetTreeNodes", treeID)
    if type(nodeIDs) == "table" and #nodeIDs > 0 then
      local tree = { id = treeID, name = label, spent = 0, nodes = {} }
      for _, id in ipairs(nodeIDs) do
        local node = traitNode(config, id)
        if node then
          tree.spent = tree.spent + node.rank
          tree.nodes[#tree.nodes + 1] = { id = node.id, name = node.name, spell = node.spell, rank = node.rank, max = node.max }
        end
      end
      sort(tree.nodes, function(a, b) return a.id < b.id end)
      if #tree.nodes > 0 then trees[#trees + 1] = tree end
      -- The currency is shared by all three trees: read it once.
      if not points then
        for _, c in ipairs(ns.api("C_Traits.GetTreeCurrencyInfo", config, treeID, false) or {}) do
          if ns.get(c, "traitCurrencyID") == LEGACY_CURRENCY then
            points = { available = ns.int(ns.get(c, "quantity")), spent = ns.int(ns.get(c, "spent")), cap = ns.int(ns.get(c, "maxQuantity")) }
          end
        end
      end
    end
  end
  if #trees == 0 then return nil, "retry" end
  return { trees = trees, points = points }
end

ns.collector({ kind = "legacy", fn = collectLegacy, sync = true, combat = true, retry = 5,
  events = { TRAIT_CONFIG_UPDATED = 1, TRAIT_NODE_CHANGED = 1, TRAIT_TREE_CURRENCY_INFO_UPDATED = 1 } })

---------------------------------------------------------------- spellbook

local function modernSpellbook()
  local n = ns.int(ns.api("C_SpellBook.GetNumSpellBookSkillLines"))
  local bank = Enum and Enum.SpellBookSpellBank and Enum.SpellBookSpellBank.Player
  if not n or bank == nil then return end
  local tabs = {}
  for line = 1, n do
    local info = ns.api("C_SpellBook.GetSpellBookSkillLineInfo", line)
    local offset, count = ns.int(ns.get(info, "itemIndexOffset")), ns.int(ns.get(info, "numSpellBookItems"))
    if offset and count then
      local tab = { name = ns.str(ns.get(info, "name")), spells = {} }
      for i = offset + 1, offset + count do
        local item = ns.api("C_SpellBook.GetSpellBookItemInfo", i, bank)
        local id = ns.int(ns.get(item, "spellID")) or ns.int(ns.get(item, "actionID"))
        if id and ns.get(item, "isOffSpec") ~= true then
          local name, rank = ns.str(ns.get(item, "name")), ns.str(ns.get(item, "subName"))
          ns.noteSpell(id, name, rank)
          tab.spells[#tab.spells + 1] = { id = id, n = name, rank = rank, passive = ns.flag(ns.get(item, "isPassive")) or nil }
        end
      end
      tabs[#tabs + 1] = tab
    end
  end
  return tabs
end

local function legacySpellbook()
  local n = ns.int(ns.api("GetNumSpellTabs"))
  if not n then return end
  local tabs = {}
  for t = 1, n do
    local name, _, offset, count = ns.api("GetSpellTabInfo", t)
    offset, count = ns.int(offset), ns.int(count)
    if offset and count then
      local tab = { name = ns.str(name), spells = {} }
      for i = offset + 1, offset + count do
        local kind, id = ns.api("GetSpellBookItemInfo", i, "spell")
        local spellName, rank = ns.api("GetSpellBookItemName", i, "spell")
        id = ns.int(id)
        if id and kind ~= "FUTURESPELL" then
          ns.noteSpell(id, spellName, rank)
          tab.spells[#tab.spells + 1] = { id = id, n = ns.str(spellName), rank = ns.str(rank),
            passive = ns.flag(ns.api("IsPassiveSpell", i, "spell")) or nil }
        end
      end
      tabs[#tabs + 1] = tab
    end
  end
  return tabs
end

local function collectSpellbook()
  local tabs = modernSpellbook() or legacySpellbook()
  if not tabs then return nil, "no spellbook API" end
  if #tabs == 0 then return nil, "retry" end
  return { tabs = tabs }
end

ns.collector({ kind = "spellbook", fn = collectSpellbook, sync = true, combat = true,
  events = { SPELLS_CHANGED = 1, LEARNED_SPELL_IN_TAB = 1 } })

---------------------------------------------------------------- action bars, key bindings and macros

local MAX_ACTION_SLOT = 180
local MAX_BINDINGS = 400

local function collectActionbars()
  local slots, mark = {}, ns.unread
  for slot = 1, MAX_ACTION_SLOT do
    if ns.api("HasAction", slot) == true then
      local kind, id, sub = ns.api("GetActionInfo", slot)
      slots[#slots + 1] = { slot = slot, type = ns.str(kind), id = ns.int(id) or ns.str(id), sub = ns.str(sub) }
    end
  end
  local bindings = {}
  for i = 1, ns.int(ns.api("GetNumBindings")) or 0 do
    local command, _, key1, key2 = ns.api("GetBinding", i)
    for _, key in ipairs({ key1, key2 }) do
      if ns.str(key) and ns.str(command) and #bindings < MAX_BINDINGS then bindings[#bindings + 1] = { key = key, cmd = command } end
    end
  end
  local macros = {}
  local global, perChar = ns.api("GetNumMacros")
  local accountMax = MAX_ACCOUNT_MACROS or 120
  local function addMacro(index, isGlobal)
    local name, icon, body = ns.api("GetMacroInfo", index)
    if not ns.str(name) then return end
    macros[#macros + 1] = { id = index, n = name, icon = ns.int(icon) or ns.str(icon), global = isGlobal,
      body = ns.db.settings.macroBodies and ns.text(body, 1024) or nil }
  end
  for i = 1, ns.int(global) or 0 do addMacro(i, true) end
  for i = 1, ns.int(perChar) or 0 do addMacro(accountMax + i, false) end
  if #slots == 0 and #bindings == 0 and ns.unread > mark then return nil, "retry" end
  return { slots = slots, bindings = bindings, macros = macros }
end

ns.collector({ kind = "actionbars", fn = collectActionbars, sync = true, combat = true,
  events = { ACTIONBAR_SLOT_CHANGED = 1, UPDATE_BINDINGS = 1, UPDATE_MACROS = 1, UPDATE_SHAPESHIFT_FORMS = 2 } })

---------------------------------------------------------------- auras

local function readAura(i, filter, clock)
  local name, id, count, duration, expires, source
  if ns.has("C_UnitAuras.GetAuraDataByIndex") then
    local ok, aura = pcall(C_UnitAuras.GetAuraDataByIndex, "player", i, filter)
    if not ok or ns.secret(aura) then return nil, true end
    if type(aura) ~= "table" then return nil end
    name, id, count = ns.get(aura, "name"), ns.get(aura, "spellId"), ns.get(aura, "applications")
    duration, expires, source = ns.get(aura, "duration"), ns.get(aura, "expirationTime"), ns.get(aura, "sourceUnit")
  else
    local ok, a, _, c, _, d, e, s, _, _, sid = pcall(UnitAura or function() end, "player", i, filter)
    if not ok then return nil, true end
    name, count, duration, expires, source, id = a, c, d, e, s, sid
  end
  if name == nil then return nil end
  if ns.secret(name) then return nil, true end
  expires, duration = ns.num(expires), ns.num(duration)
  local left = expires and expires > 0 and clock and math.max(0, math.ceil(expires - clock)) or nil
  -- The caster is recorded only as the player (or their pet) or someone else, never by name.
  local self = source == "player" or source == "pet" or source == "vehicle"
  return { id = ns.int(id), n = ns.str(name), count = (ns.int(count) or 0) > 1 and ns.int(count) or nil,
    dur = duration and duration > 0 and ns.round(duration, 0) or nil, left = left, self = self }
end

local function readAuras(filter)
  local list, clock = {}, ns.call(GetTime)
  for i = 1, 64 do
    local aura, hidden = readAura(i, filter, clock)
    if hidden then return nil end
    if not aura then break end
    if aura.id then ns.noteSpell(aura.id, aura.n) end
    list[#list + 1] = aura
  end
  return list
end

local function collectAuras()
  if not ns.has("C_UnitAuras.GetAuraDataByIndex|UnitAura") then return nil, "no aura API" end
  local buffs, debuffs = readAuras("HELPFUL"), readAuras("HARMFUL")
  if not (buffs and debuffs) then return nil, "hidden" end
  return { buffs = buffs, debuffs = debuffs }
end

-- Remaining time ticks down every second; it does not count as a change.
local function auraNorm(d)
  local out = {}
  for _, key in ipairs({ "buffs", "debuffs" }) do
    local rows = {}
    for i, a in ipairs(d[key]) do rows[i] = { a.id, a.n, a.count, a.dur, a.self } end
    out[key] = rows
  end
  return out
end

ns.collector({ kind = "auras", fn = collectAuras, norm = auraNorm, sync = true, combat = true,
  events = { UNIT_AURA = { delay = 1, unit = "player" } } })
