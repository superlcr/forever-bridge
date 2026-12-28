-- Snapshots about the character itself: player, played, group, pet and (live mode only) position.
local _, ns = ...
ns = ns or ForeverBridge

function ns.build()
  local version, build, _, interface = ns.api("GetBuildInfo")
  return { version = ns.str(version), build = ns.str(build), interface = ns.int(interface) }
end

local function instanceInfo()
  local inside, kind = ns.api("IsInInstance")
  if inside == nil and kind == nil then return nil end
  if not (inside == true or (kind and kind ~= "none")) then return { type = "none" } end
  local name, itype, diff, diffName, maxPlayers, _, _, instanceID = ns.api("GetInstanceInfo")
  return { name = ns.str(name), type = ns.str(itype) or ns.str(kind), difficultyID = ns.int(diff),
    difficultyName = ns.str(diffName), instanceID = ns.int(instanceID), maxPlayers = ns.int(maxPlayers),
    mapID = ns.int(ns.api("C_Map.GetBestMapForUnit", "player")) }
end

local function collectPlayer()
  local name, realm = ns.api("UnitFullName", "player")
  local className, class = ns.api("UnitClass", "player")
  local raceName, race = ns.api("UnitRace", "player")
  local guildName, rankName, rankIndex = ns.api("GetGuildInfo", "player")
  local rest = ns.int(ns.api("GetXPExhaustion"))
  local data = {
    name = ns.str(name) or ns.str(ns.api("UnitName", "player")), realm = ns.str(ns.api("GetRealmName")) or ns.str(realm),
    guid = ns.guid, class = ns.str(class), className = ns.str(className), race = ns.str(race), raceName = ns.str(raceName),
    sex = ns.int(ns.api("UnitSex", "player")), faction = ns.str((ns.api("UnitFactionGroup", "player"))),
    level = ns.int(ns.api("UnitLevel", "player")), xp = ns.int(ns.api("UnitXP", "player")),
    xpMax = ns.int(ns.api("UnitXPMax", "player")), rested = rest, resting = ns.flag(ns.api("IsResting")),
    money = ns.int(ns.api("GetMoney")), zone = ns.str(ns.api("GetRealZoneText")) or ns.str(ns.api("GetZoneText")),
    subzone = ns.str(ns.api("GetSubZoneText")), mapID = ns.int(ns.api("C_Map.GetBestMapForUnit", "player")),
    instance = instanceInfo(), region = ns.region, portal = ns.portal, locale = ns.locale, build = ns.build(),
    dead = ns.flag(ns.api("UnitIsDead", "player")), ghost = ns.flag(ns.api("UnitIsGhost", "player")),
  }
  -- The player's own guild only; guild members are never read.
  if ns.str(guildName) then
    data.guild = { name = guildName, rank = ns.str(rankName), rankIndex = ns.int(rankIndex) }
  elseif ns.api("IsInGuild") == false then
    data.guild = false
  end
  if not data.name or not data.level then return nil, "retry" end
  return data
end

ns.collector({ kind = "player", fn = collectPlayer, sync = true,
  after = function() ns.updateMeta() end,
  events = { PLAYER_LEVEL_UP = 0.5, PLAYER_XP_UPDATE = 1, PLAYER_MONEY = 1, ZONE_CHANGED_NEW_AREA = 1,
    ZONE_CHANGED = 1, ZONE_CHANGED_INDOORS = 1, PLAYER_GUILD_UPDATE = 1, PLAYER_UPDATE_RESTING = 1,
    UPDATE_EXHAUSTION = 2, PLAYER_DEAD = 0.5, PLAYER_ALIVE = 0.5, PLAYER_UNGHOST = 0.5 } })

-- /played answers arrive only when the player or another addon asked for them.
ns.on("TIME_PLAYED_MSG", function(_, total, level)
  total, level = ns.int(total), ns.int(level)
  if total then ns.setSnap("played", { total = total, level = level }) end
end)

---------------------------------------------------------------- group (no member data at all)

local function collectGroup()
  local inGroup = ns.flag(ns.api("IsInGroup"))
  if inGroup == nil then return nil, "no group API" end
  local role = ns.str(ns.api("UnitGroupRolesAssigned", "player"))
  return { inGroup = inGroup, raid = ns.flag(ns.api("IsInRaid")) or false,
    size = inGroup and ns.int(ns.api("GetNumGroupMembers")) or 1,
    role = role ~= "NONE" and role or nil, leader = inGroup and ns.flag(ns.api("UnitIsGroupLeader", "player")) or nil }
end

ns.collector({ kind = "group", fn = collectGroup, sync = true,
  events = { GROUP_ROSTER_UPDATE = 1, PARTY_LEADER_CHANGED = 1, PLAYER_ROLES_ASSIGNED = 1 } })

---------------------------------------------------------------- pet (hunters and warlocks)

local PET_CLASSES = { HUNTER = true, WARLOCK = true }

local function collectPet()
  local _, class = ns.api("UnitClass", "player")
  if not PET_CLASSES[class] then return nil, "class has no pet" end
  if ns.api("UnitExists", "pet") ~= true then return { present = false } end
  local happiness = ns.api("GetPetHappiness")
  local loyalty = ns.api("GetPetLoyalty")
  return { present = true, name = ns.str(ns.api("UnitName", "pet")), family = ns.str(ns.api("UnitCreatureFamily", "pet")),
    level = ns.int(ns.api("UnitLevel", "pet")), happiness = ns.int(happiness),
    loyalty = ns.str(loyalty) or ns.int(loyalty) }
end

ns.collector({ kind = "pet", fn = collectPet, sync = true,
  events = { UNIT_PET = { delay = 1, unit = "player" }, PET_UI_UPDATE = 1, UNIT_HAPPINESS = { delay = 1, unit = "pet" },
    PET_BAR_UPDATE = 2, UNIT_LEVEL = { delay = 1, unit = "pet" } } })

---------------------------------------------------------------- position (live mode only)

local lastPos

local function readPosition()
  local mapID = ns.int(ns.api("C_Map.GetBestMapForUnit", "player"))
  if not mapID then return end
  local pos = ns.api("C_Map.GetPlayerMapPosition", mapID, "player")
  local x, y
  if type(pos) == "table" and type(pos.GetXY) == "function" then
    local ok, px, py = pcall(pos.GetXY, pos)
    if ok then x, y = ns.num(px), ns.num(py) end
  end
  return { mapID = mapID, x = x and ns.round(x * 100, 1), y = y and ns.round(y * 100, 1),
    zone = ns.str(ns.api("GetRealZoneText")), subzone = ns.str(ns.api("GetSubZoneText")) }
end

-- Written on a map change or a move of at least 0.5 map percent, checked every 10 seconds.
local function updatePosition(force)
  if not (ns.Live and ns.Live.enabled()) then return end
  local pos = readPosition()
  if not pos then return end
  local moved = force or not lastPos or lastPos.mapID ~= pos.mapID
  if not moved and pos.x and pos.y and lastPos.x and lastPos.y then
    moved = math.abs(pos.x - lastPos.x) + math.abs(pos.y - lastPos.y) >= 0.5
  end
  if moved then
    lastPos = pos
    ns.setSnap("position", pos)
  end
end
ns.updatePosition = updatePosition
ns.every(10, function() updatePosition(false) end)
ns.on("ZONE_CHANGED_NEW_AREA", function() ns.after(0.6, function() updatePosition(false) end) end)
