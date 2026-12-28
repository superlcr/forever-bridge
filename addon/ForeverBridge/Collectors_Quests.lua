-- Quest log and completed quests. Headers are read as they are; nothing expands or collapses the log.
local _, ns = ...
ns = ns or ForeverBridge

ns.questTitles, ns.questLevels = {}, {}

-- Objective text that links a player (escort or duel quests) is left out.
local function objectiveText(text)
  text = ns.str(text)
  if text and not text:lower():find("|hplayer:", 1, true) then return ns.text(text, 200) end
end

local function objectives(id, logIndex)
  local list = ns.api("C_QuestLog.GetQuestObjectives", id)
  local out = {}
  if type(list) == "table" then
    for _, o in ipairs(list) do
      local kind = ns.str(ns.get(o, "type"))
      out[#out + 1] = { text = kind ~= "player" and objectiveText(ns.get(o, "text")) or nil, type = kind,
        done = ns.flag(ns.get(o, "finished")), have = ns.int(ns.get(o, "numFulfilled")), need = ns.int(ns.get(o, "numRequired")) }
    end
    return out
  end
  local n = logIndex and ns.int(ns.api("GetNumQuestLeaderBoards", logIndex))
  if not n then return nil end
  for i = 1, n do
    local text, kind, finished = ns.api("GetQuestLogLeaderBoard", i, logIndex)
    local have, need = (ns.str(text) or ""):match("(%d+)%s*/%s*(%d+)")
    out[#out + 1] = { text = kind ~= "player" and objectiveText(text) or nil, type = ns.str(kind), done = ns.flag(finished),
      have = tonumber(have), need = tonumber(need) }
  end
  return out
end

local function isDaily(frequency)
  local daily = Enum and Enum.QuestFrequency and Enum.QuestFrequency.Daily or 1
  return frequency == daily or nil
end

local function modernLog()
  local n = ns.int(ns.api("C_QuestLog.GetNumQuestLogEntries"))
  if not n then return end
  local entries, header = {}, nil
  for i = 1, n do
    local info = ns.api("C_QuestLog.GetInfo", i)
    if type(info) == "table" then
      local id, title = ns.int(ns.get(info, "questID")), ns.str(ns.get(info, "title"))
      if ns.get(info, "isHeader") then header = title
      elseif id and id > 0 and not ns.get(info, "isHidden") then
        local complete = ns.api("C_QuestLog.IsComplete", id)
        local failed = ns.api("C_QuestLog.IsFailed", id)
        entries[#entries + 1] = { id = id, title = title, level = ns.int(ns.get(info, "level")),
          group = ns.int(ns.get(info, "suggestedGroup")), header = header, complete = ns.flag(complete),
          failed = ns.flag(failed), daily = isDaily(ns.get(info, "frequency")), objectives = objectives(id, i) }
      end
    end
  end
  return entries
end

local function legacyLog()
  local n = ns.int(ns.api("GetNumQuestLogEntries"))
  if not n then return end
  local entries, header = {}, nil
  for i = 1, n do
    local title, level, group, isHeader, _, isComplete, frequency, id = ns.api("GetQuestLogTitle", i)
    if isHeader then header = ns.str(title)
    elseif ns.int(id) then
      entries[#entries + 1] = { id = ns.int(id), title = ns.str(title), level = ns.int(level), group = ns.int(group),
        header = header, complete = isComplete == 1 or nil, failed = isComplete == -1 or nil, daily = isDaily(frequency),
        objectives = objectives(ns.int(id), i) }
    end
  end
  return entries
end

local function collectQuests()
  local entries = modernLog() or legacyLog()
  if not entries then return nil, "no quest log API" end
  for _, e in ipairs(entries) do
    if e.title then ns.questTitles[e.id] = e.title end
    if e.level then ns.questLevels[e.id] = e.level end
  end
  -- The client reorders the log while objectives update (seen 2026-12-27: two quests swapped places every few
  -- seconds), which made the snapshot look changed each time. Header, then quest ID, keeps it stable.
  table.sort(entries, function(a, b)
    local ha, hb = a.header or "", b.header or ""
    if ha ~= hb then return ha < hb end
    return a.id < b.id
  end)
  return { entries = entries }
end

local wasComplete -- quest IDs complete at the previous read; nil until the first read of this session

local function afterQuests(data)
  local now = {}
  for _, e in ipairs(data.entries) do
    if e.complete then
      now[e.id] = true
      if wasComplete and not wasComplete[e.id] then ns.questCompleted(e) end
    end
  end
  wasComplete = now
end

ns.collector({ kind = "quests", fn = collectQuests, after = afterQuests, sync = true,
  events = { QUEST_LOG_UPDATE = 1, UNIT_QUEST_LOG_CHANGED = { delay = 1, unit = "player" }, QUEST_WATCH_UPDATE = 1 } })

---------------------------------------------------------------- completed quests

local doneThisSession = {}

function ns.noteQuestDone(id)
  doneThisSession[id] = true
  ns.schedule("questsDone", 2)
end

local function collectQuestsDone()
  local set = {}
  local list = ns.api("C_QuestLog.GetAllCompletedQuestIDs")
  if type(list) == "table" then
    for _, id in ipairs(list) do if ns.int(id) then set[ns.int(id)] = true end end
  else
    local map = ns.api("GetQuestsCompleted")
    if type(map) ~= "table" then return nil, "no completed quest API" end
    for id, done in pairs(map) do if done and ns.int(id) then set[ns.int(id)] = true end end
  end
  -- The client can lag behind a turn-in by a moment; quests turned in this session count as done.
  for id in pairs(doneThisSession) do set[id] = true end
  local ids = {}
  for id in pairs(set) do ids[#ids + 1] = id end
  table.sort(ids)
  if #ids == 0 then return nil, "retry" end
  return { ids = ids }
end

ns.collector({ kind = "questsDone", fn = collectQuestsDone, retry = 10 })
