-- Progress snapshots: reputation, currencies, skills, titles, PvP, collections and achievements.
local _, ns = ...
ns = ns or ForeverBridge

local sort = table.sort

---------------------------------------------------------------- reputation

-- Read as the reputation panel lists it; collapsed headers stay collapsed.
local function collectReputation()
  local modern = ns.has("C_Reputation.GetFactionDataByIndex")
  local n = ns.int(ns.api("C_Reputation.GetNumFactions|GetNumFactions"))
  if not n then return nil, "no reputation API" end
  local factions, header = {}, nil
  for i = 1, n do
    local name, standing, min, max, value, isHeader, hasRep, id, atWar, watched
    if modern then
      local f = ns.api("C_Reputation.GetFactionDataByIndex", i)
      if type(f) == "table" then
        name, standing, id = ns.str(ns.get(f, "name")), ns.int(ns.get(f, "reaction")), ns.int(ns.get(f, "factionID"))
        min, max, value = ns.int(ns.get(f, "currentReactionThreshold")), ns.int(ns.get(f, "nextReactionThreshold")), ns.int(ns.get(f, "currentStanding"))
        isHeader, hasRep = ns.get(f, "isHeader"), ns.get(f, "isHeaderWithRep")
        atWar, watched = ns.flag(ns.get(f, "atWarWith")), ns.flag(ns.get(f, "isWatched"))
      end
    else
      local _, s, lo, hi, v, w, _, h, _, hr, wa, _, fid
      name, _, s, lo, hi, v, w, _, h, _, hr, wa, _, fid = ns.api("GetFactionInfo", i)
      name, standing, min, max, value = ns.str(name), ns.int(s), ns.int(lo), ns.int(hi), ns.int(v)
      isHeader, hasRep, id, atWar, watched = h, hr, ns.int(fid), ns.flag(w), ns.flag(wa)
    end
    if name then
      if isHeader then header = name end
      if not isHeader or hasRep then
        local inactive = id and ns.api("C_Reputation.IsFactionActive", i)
        factions[#factions + 1] = { id = id, name = name, header = header ~= name and header or nil, standing = standing,
          min = min, max = max, value = value, atWar = atWar or nil, watched = watched or nil,
          inactive = inactive == false or nil }
      end
    end
  end
  return { factions = factions }
end

ns.collector({ kind = "reputation", fn = collectReputation, sync = true, combat = true,
  events = { UPDATE_FACTION = 1, CHAT_MSG_COMBAT_FACTION_CHANGE = 1 } })

---------------------------------------------------------------- currencies

local function collectCurrencies()
  local n = ns.int(ns.api("C_CurrencyInfo.GetCurrencyListSize|GetCurrencyListSize"))
  if not n then return nil, "no currency API" end
  local list = {}
  for i = 1, math.min(n, 200) do
    local row = ns.api("C_CurrencyInfo.GetCurrencyListInfo", i)
    if type(row) == "table" then
      if not ns.get(row, "isHeader") and ns.str(ns.get(row, "name")) then
        local id = ns.int(ns.get(row, "currencyID"))
        if not id then
          local link = ns.str(ns.api("C_CurrencyInfo.GetCurrencyListLink", i))
          id = link and tonumber(link:match("currency:(%d+)")) or nil
        end
        -- The client writes 0 for "no cap".
        local max, weeklyMax = ns.int(ns.get(row, "maxQuantity")), ns.int(ns.get(row, "maxWeeklyQuantity"))
        list[#list + 1] = { id = id, name = ns.str(ns.get(row, "name")), qty = ns.int(ns.get(row, "quantity")),
          max = max and max > 0 and max or nil, weekly = weeklyMax and weeklyMax > 0 and ns.int(ns.get(row, "quantityEarnedThisWeek")) or nil,
          weeklyMax = weeklyMax and weeklyMax > 0 and weeklyMax or nil }
      end
    else
      local name, isHeader, _, _, _, count = ns.api("GetCurrencyListInfo", i)
      if ns.str(name) and not isHeader then list[#list + 1] = { name = name, qty = ns.int(count) } end
    end
  end
  return { list = list }
end

ns.collector({ kind = "currencies", fn = collectCurrencies, sync = true,
  events = { CURRENCY_DISPLAY_UPDATE = 1 } })

---------------------------------------------------------------- skills

local PROFESSION_LINES = { [164] = true, [165] = true, [171] = true, [182] = true, [186] = true, [197] = true, [202] = true,
  [333] = true, [393] = true, [755] = true, [773] = true }
local SECONDARY_LINES = { [129] = true, [185] = true, [356] = true }
-- Skills panel headers in the client languages this addon expects, for clients that give no skill line IDs.
local HEADER_KIND = {
  ["Professions"] = "profession", ["专业技能"] = "profession", ["专业"] = "profession",
  ["Secondary Skills"] = "secondary", ["辅助技能"] = "secondary",
  ["Weapon Skills"] = "weapon", ["武器技能"] = "weapon",
  ["Armor Proficiencies"] = "armor", ["护甲精通"] = "armor", ["护甲技能"] = "armor",
  ["Languages"] = "language", ["语言"] = "language",
}
local RIDING_NAMES = { ["Riding"] = true, ["骑术"] = true }

local function skillKind(id, header, name)
  if id == 762 or RIDING_NAMES[name] then return "riding" end
  if id and PROFESSION_LINES[id] then return "profession" end
  if id and SECONDARY_LINES[id] then return "secondary" end
  return HEADER_KIND[header] or "other"
end

local function collectSkills()
  local modern = ns.has("C_SkillInfo.GetSkillLineInfo")
  local n = ns.int(ns.api("C_SkillInfo.GetNumSkillLines|GetNumSkillLines"))
  if not n then return nil, "no skill API" end
  local lines, header = {}, nil
  for i = 1, math.min(n, 200) do
    local name, isHeader, rank, max, mod, id
    if modern then
      local row = ns.api("C_SkillInfo.GetSkillLineInfo", i)
      if type(row) == "table" then
        name, isHeader, rank, max = ns.str(ns.get(row, "name")), ns.get(row, "isHeader"), ns.int(ns.get(row, "rank")), ns.int(ns.get(row, "maxRank"))
        mod, id = ns.int(ns.get(row, "modifier")), ns.int(ns.get(row, "skillID"))
      end
    else
      local temp, m, _
      name, isHeader, _, rank, temp, m, max = ns.api("GetSkillLineInfo", i)
      name, rank, max = ns.str(name), ns.int(rank), ns.int(max)
      if ns.int(temp) or ns.int(m) then mod = (ns.int(temp) or 0) + (ns.int(m) or 0) end
    end
    if name then
      if isHeader then
        header = name
        lines[#lines + 1] = { name = name, header = true }
      else
        lines[#lines + 1] = { name = name, rank = rank, max = max, mod = mod and mod ~= 0 and mod or nil, id = id,
          kind = skillKind(id, header, name) }
      end
    end
  end
  -- Right after login the panel can still be empty.
  if #lines == 0 then return nil, "retry" end
  return { lines = lines }
end

ns.collector({ kind = "skills", fn = collectSkills, sync = true, combat = true, retry = 15,
  events = { SKILL_LINES_CHANGED = 1, CHAT_MSG_SKILL = 1 } })

---------------------------------------------------------------- titles

local function collectTitles()
  local n = ns.int(ns.api("GetNumTitles"))
  if not n then return nil, "no title API" end
  local known = {}
  for i = 1, n do
    if ns.api("IsTitleKnown", i) == true then
      local name = ns.str(ns.api("GetTitleName", i))
      known[#known + 1] = { id = i, name = name and name:gsub("^%s+", ""):gsub("%s+$", "") or nil }
    end
  end
  local current = ns.int(ns.api("GetCurrentTitle"))
  return { current = current and current > 0 and current or nil, known = known }
end

ns.collector({ kind = "titles", fn = collectTitles, sync = true, events = { KNOWN_TITLES_UPDATE = 1, NEW_TITLE_EARNED = 1 } })

---------------------------------------------------------------- PvP

local function honorCurrency()
  local consts = Constants and Constants.CurrencyConsts
  local id = type(consts) == "table" and (consts.CLASSIC_HONOR_CURRENCY_ID or consts.HONOR_CURRENCY_ID) or nil
  local info = id and ns.api("C_CurrencyInfo.GetCurrencyInfo", id)
  if type(info) == "table" then
    local max = ns.int(ns.get(info, "maxQuantity"))
    return ns.int(ns.get(info, "quantity")), max and max > 0 and max or nil
  end
end

local function collectPvp()
  if not ns.has("GetPVPLifetimeStats|GetPVPSessionStats|UnitHonor|GetHonorCurrency") then return nil, "no PvP API" end
  local honor, honorMax = honorCurrency()
  honor = honor or ns.int(ns.api("GetHonorCurrency")) or ns.int(ns.api("UnitHonor", "player"))
  honorMax = honorMax or ns.int(ns.api("UnitHonorMax", "player"))
  local today = ns.api("GetPVPSessionStats")
  local yesterday = ns.api("GetPVPYesterdayStats")
  local week = ns.api("GetPVPThisWeekStats")
  local lifetime = ns.api("GetPVPLifetimeStats")
  local rank = ns.int(ns.api("UnitPVPRank", "player"))
  local rankName = rank and rank > 0 and ns.str((ns.api("GetPVPRankInfo", rank))) or nil
  return { honor = honor, honorMax = honorMax,
    kills = { today = ns.int(today), yesterday = ns.int(yesterday), week = ns.int(week), lifetime = ns.int(lifetime) },
    rank = rank, rankName = rankName, rankProgress = ns.round(ns.api("GetPVPRankProgress"), 3) }
end

ns.collector({ kind = "pvp", fn = collectPvp, sync = true,
  events = { PLAYER_PVP_KILLS_CHANGED = 1, PLAYER_PVP_RANK_CHANGED = 1, HONOR_CURRENCY_UPDATE = 1,
    CHAT_MSG_COMBAT_HONOR_GAIN = 2, UPDATE_BATTLEFIELD_SCORE = 5 } })

---------------------------------------------------------------- collections

local loginClock
ns.on("PLAYER_LOGIN", function() loginClock = ns.now() end)

local function collectCollections()
  local data, any = { counts = {} }, false
  local ids = ns.api("C_MountJournal.GetMountIDs")
  if type(ids) == "table" then
    any = true
    data.mounts = {}
    for _, id in ipairs(ids) do
      local name, spell, _, _, _, _, _, _, _, _, collected = ns.api("C_MountJournal.GetMountInfoByID", id)
      if collected == true then data.mounts[#data.mounts + 1] = { id = ns.int(id), spell = ns.int(spell), n = ns.str(name) } end
    end
    data.counts.mounts = #data.mounts
  elseif ns.has("GetNumCompanions") then
    any = true
    data.mounts = {}
    for i = 1, ns.int(ns.api("GetNumCompanions", "MOUNT")) or 0 do
      local _, name, spell = ns.api("GetCompanionInfo", "MOUNT", i)
      data.mounts[#data.mounts + 1] = { spell = ns.int(spell), n = ns.str(name) }
    end
    data.counts.mounts = #data.mounts
  end
  if ns.has("C_PetJournal.GetNumPets") then
    any = true
    local total, owned = ns.api("C_PetJournal.GetNumPets")
    data.counts.pets, data.counts.petsTotal = ns.int(owned), ns.int(total)
  elseif ns.has("GetNumCompanions") then
    data.pets = {}
    for i = 1, ns.int(ns.api("GetNumCompanions", "CRITTER")) or 0 do
      local _, name, spell = ns.api("GetCompanionInfo", "CRITTER", i)
      data.pets[#data.pets + 1] = { spell = ns.int(spell), n = ns.str(name) }
    end
    data.counts.pets = #data.pets
  end
  if ns.has("C_ToyBox.GetNumLearnedDisplayedToys|C_ToyBox.GetNumToys") then
    any = true
    data.counts.toys = ns.int(ns.api("C_ToyBox.GetNumLearnedDisplayedToys"))
    data.counts.toysTotal = ns.int(ns.api("C_ToyBox.GetNumTotalDisplayedToys|C_ToyBox.GetNumToys"))
  end
  if not any then return nil, "no collection API" end
  -- Journals answer 0 until they have loaded; a zero is believed only a minute after login.
  local empty = (data.counts.mounts or 0) == 0 and (data.counts.pets or 0) == 0 and (data.counts.toys or 0) == 0
  if empty and loginClock and ns.now() - loginClock < 60 then return nil, "retry" end
  return data
end

ns.collector({ kind = "collections", fn = collectCollections, sync = true, retry = 25,
  events = { NEW_MOUNT_ADDED = 2, NEW_PET_ADDED = 2, NEW_TOY_ADDED = 2, COMPANION_LEARNED = 2, PET_JOURNAL_LIST_UPDATE = 5 } })

---------------------------------------------------------------- achievements (Forever uses them for legacy challenges)

local function achievementDate(month, day, year)
  month, day, year = ns.int(month), ns.int(day), ns.int(year)
  if not (month and day and year) then return end
  if year < 100 then year = year + 2000 end
  return string.format("%04d-%02d-%02d", year, month, day)
end

local function collectAchievements()
  local categories = ns.api("GetCategoryList")
  if type(categories) ~= "table" or not ns.has("GetAchievementInfo") then return nil, "no achievement API" end
  local earned, cats, total, done = {}, {}, 0, 0
  for _, cat in ipairs(categories) do
    local name = ns.str((ns.api("GetCategoryInfo", cat)))
    local n = ns.int(ns.api("GetCategoryNumAchievements", cat, true)) or 0
    local row = { name = name, total = n, done = 0 }
    for i = 1, n do
      local id, title, points, completed, month, day, year = ns.api("GetAchievementInfo", cat, i)
      id = ns.int(id)
      if id and completed == true then
        earned[id] = { date = achievementDate(month, day, year), n = ns.str(title), pts = ns.int(points) }
        row.done = row.done + 1
      end
    end
    total, done = total + n, done + row.done
    cats[cat] = row
  end
  if total == 0 then return nil, "retry" end
  return { earned = earned, categories = cats, total = total, done = done, points = ns.int(ns.api("GetTotalAchievementPoints")) }
end

ns.collector({ kind = "achievements", fn = collectAchievements, combat = true, retry = 20,
  events = { ACHIEVEMENT_EARNED = 5 } })
