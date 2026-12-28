-- World snapshots: instance lockouts, travel (hearthstone and flight points) and map exploration.
local _, ns = ...
ns = ns or ForeverBridge

---------------------------------------------------------------- lockouts

local function collectLockouts()
  local n = ns.int(ns.api("GetNumSavedInstances"))
  if not n then return nil, "no lockout API" end
  local list, now = {}, time()
  for i = 1, n do
    local name, lockId, reset, diff, locked, extended, _, raid, maxPlayers, diffName, encounters = ns.api("GetSavedInstanceInfo", i)
    if ns.str(name) and (locked == true or extended == true) then
      local bosses = {}
      for j = 1, ns.int(encounters) or 0 do
        local boss, _, killed = ns.api("GetSavedInstanceEncounterInfo", i, j)
        bosses[#bosses + 1] = { n = ns.str(boss), killed = killed == true }
      end
      list[#list + 1] = { name = name, lockId = ns.int(lockId) or ns.str(lockId), resetAt = ns.int(reset) and now + ns.int(reset) or nil,
        diff = ns.int(diff), diffName = ns.str(diffName), raid = ns.flag(raid), maxPlayers = ns.int(maxPlayers),
        extended = ns.flag(extended) or nil, bosses = bosses }
    end
  end
  return { list = list }
end

-- resetAt is computed from a countdown and can differ by a second between reads.
local function lockoutNorm(d)
  local out = {}
  for i, row in ipairs(d.list) do
    out[i] = { row.name, row.lockId, row.resetAt and math.floor(row.resetAt / 300), row.diff, row.extended, row.bosses }
  end
  return out
end

-- GetNumSavedInstances is 0 until the server answered RequestRaidInfo, so this runs only on that answer.
ns.collector({ kind = "lockouts", fn = collectLockouts, norm = lockoutNorm, events = { UPDATE_INSTANCE_INFO = 1 } })

---------------------------------------------------------------- travel

local HEARTHSTONE = 6948

local function hearthCooldown()
  if (ns.int(ns.api("C_Item.GetItemCount|GetItemCount", HEARTHSTONE)) or 0) == 0 then return nil end
  local start, duration, enabled = ns.api("C_Container.GetItemCooldown|GetItemCooldown", HEARTHSTONE)
  start, duration = ns.num(start), ns.num(duration)
  local clock = ns.call(GetTime)
  if not (start and duration and clock) or enabled == 0 or enabled == false then return nil end
  -- The global cooldown is not the hearthstone's own timer.
  local left = duration > 2 and math.max(0, math.ceil(start + duration - clock)) or 0
  return { left = left, ready = left == 0 }
end

local function readTaxi()
  local map = ns.int(ns.api("GetTaxiMapID")) or ns.int(ns.api("C_Map.GetBestMapForUnit", "player"))
  local nodes = map and ns.api("C_TaxiMap.GetAllTaxiNodes", map)
  local out = {}
  if type(nodes) == "table" then
    local unreachable = Enum and Enum.FlightPathState and Enum.FlightPathState.Unreachable
    for _, node in ipairs(nodes) do
      local pos = ns.get(node, "position")
      local x, y = ns.num(ns.get(pos, "x")), ns.num(ns.get(pos, "y"))
      local state, known = ns.get(node, "state"), nil
      if state ~= nil and unreachable ~= nil then known = state ~= unreachable end
      out[#out + 1] = { name = ns.str(ns.get(node, "name")), x = x and ns.round(x * 100, 1), y = y and ns.round(y * 100, 1),
        known = known }
    end
    return out, map
  end
  for i = 1, ns.int(ns.api("NumTaxiNodes")) or 0 do
    local x, y = ns.api("TaxiNodePosition", i)
    local kind, known = ns.str(ns.api("TaxiNodeGetType", i)), nil
    if kind then known = kind ~= "NONE" and kind ~= "DISTANT" end
    out[#out + 1] = { name = ns.str(ns.api("TaxiNodeName", i)), x = ns.num(x) and ns.round(x * 100, 1), y = ns.num(y) and ns.round(y * 100, 1),
      known = known }
  end
  return out, map
end

local function collectTravel()
  local old = ns.getSnap("travel") or {}
  local data = { bind = ns.str(ns.api("GetBindLocation")), hearthCD = hearthCooldown(), taxi = old.taxi, taxiMap = old.taxiMap }
  if ns.open.taxi then
    local nodes, map = readTaxi()
    if #nodes > 0 then data.taxi, data.taxiMap = nodes, map end
  end
  return data
end

local function travelNorm(d)
  return { d.bind, d.hearthCD and d.hearthCD.ready, d.taxi, d.taxiMap }
end

ns.collector({ kind = "travel", fn = collectTravel, norm = travelNorm, sync = true,
  events = { HEARTHSTONE_BOUND = 1, BAG_UPDATE_COOLDOWN = 2, TAXIMAP_OPENED = 0.5 } })

---------------------------------------------------------------- exploration

local ZONE_TYPE = 3 -- Enum.UIMapType.Zone

-- Climbs from a cave or city sub-map to the zone map the world map shows exploration on.
local function zoneMap()
  local map = ns.int(ns.api("C_Map.GetBestMapForUnit", "player"))
  local zoneType = Enum and Enum.UIMapType and Enum.UIMapType.Zone or ZONE_TYPE
  for _ = 1, 5 do
    local info = map and ns.api("C_Map.GetMapInfo", map)
    if type(info) ~= "table" then return map end
    local kind, parent = ns.get(info, "mapType"), ns.int(ns.get(info, "parentMapID"))
    if kind == nil or kind <= zoneType or not parent or parent == 0 then return map, ns.str(ns.get(info, "name")) end
    map = parent
  end
  return map
end

local function collectExploration()
  if not ns.has("C_MapExplorationInfo.GetExploredMapTextures") then return nil, "no exploration API" end
  local map, name = zoneMap()
  if not map then return nil, "retry" end
  local overlays = ns.api("C_MapExplorationInfo.GetExploredMapTextures", map)
  if overlays ~= nil and type(overlays) ~= "table" then return nil, "retry" end
  local explored, seen = {}, {}
  for _, overlay in ipairs(overlays or {}) do
    for _, file in ipairs(ns.get(overlay, "fileDataIDs") or {}) do
      local id = ns.int(file)
      if id and not seen[id] then seen[id] = true; explored[#explored + 1] = id end
    end
  end
  table.sort(explored)
  local old = ns.getSnap("exploration")
  local maps = {}
  for id, row in pairs(old and old.maps or {}) do maps[id] = row end
  local prev = maps[map]
  local same = prev and #prev.explored == #explored
  if same then for i, id in ipairs(explored) do if prev.explored[i] ~= id then same = false end end end
  maps[map] = { name = name or (prev and prev.name), explored = explored, t = same and prev.t or time() }
  return { maps = maps }
end

ns.collector({ kind = "exploration", fn = collectExploration, sync = true,
  events = { ZONE_CHANGED_NEW_AREA = 2, MAP_EXPLORATION_UPDATED = 1 } })
