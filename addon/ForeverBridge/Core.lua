-- Forever Bridge core: SavedVariables layout, safe API access, JSON, snapshots, caches and the collector scheduler.
-- Any game API may be missing or behave differently on Forever, so nothing here calls one unguarded.
local ADDON_NAME, ns = ...
ns = ns or {}
ForeverBridge = ns

ns.NAME = ADDON_NAME or "ForeverBridge"
ns.VERSION = "1.0.0"
ns.SCHEMA = 1
ns.ITEM_CAP, ns.ITEM_KEEP = 6000, 5400
ns.SPELL_CAP, ns.SPELL_KEEP = 4000, 3600
ns.ERROR_CAP = 20

local floor, huge, char = math.floor, math.huge, string.char
local unpack = unpack or table.unpack
local format, sort, concat = string.format, table.sort, table.concat
local QUOTE, BACKSLASH = char(34), char(92)
-- Matches the first byte of each UTF-8 character.
local UTF8_START = "()[%z" .. char(1) .. "-" .. char(127) .. char(194) .. "-" .. char(244) .. "]"
ns.UTF8_START = UTF8_START

---------------------------------------------------------------- safe API access

-- Failed or hidden reads since load. A collector compares marks to tell "empty" from "could not read".
ns.unread = 0

-- The game hides some values (issecretvalue) in combat, boss fights and PvP. They are treated as unknown.
function ns.secret(value)
  if value == nil or type(issecretvalue) ~= "function" then return false end
  local ok, hidden = pcall(issecretvalue, value)
  return not ok or hidden == true
end

local function scrub(ok, ...)
  if not ok then ns.unread = ns.unread + 1; return end
  local n = select("#", ...)
  if n == 0 then return end
  local out, hidden = { ... }, false
  for i = 1, n do
    if out[i] ~= nil and ns.secret(out[i]) then out[i], hidden = nil, true end
  end
  if hidden then ns.unread = ns.unread + 1 end
  return unpack(out, 1, n)
end

-- Calls fn protected; hidden results become nil, an error returns nothing.
function ns.call(fn, ...)
  if type(fn) ~= "function" then return end
  return scrub(pcall(fn, ...))
end

function ns.fn(path)
  local value = _G
  for part in path:gmatch("[^%.]+") do
    if type(value) ~= "table" then return end
    value = value[part]
  end
  if type(value) == "function" then return value end
end

-- ns.api("C_Item.GetItemInfo|GetItemInfo", id) calls the first function that exists. C_ names come first: on modern
-- clients the plain globals exist only while deprecation fallbacks are loaded.
function ns.api(paths, ...)
  for path in paths:gmatch("[^|]+") do
    local fn = ns.fn(path)
    if fn then return ns.call(fn, ...) end
  end
end

function ns.has(paths)
  for path in paths:gmatch("[^|]+") do if ns.fn(path) then return true end end
  return false
end

function ns.num(v)
  if type(v) == "number" and v == v and v ~= huge and v ~= -huge and not ns.secret(v) then return v end
end
function ns.int(v)
  v = ns.num(v)
  if v then return floor(v + 0.5) end
end
function ns.round(v, digits)
  v = ns.num(v)
  if not v then return end
  local m = 10 ^ (digits or 0)
  return floor(v * m + 0.5) / m
end
function ns.str(v)
  if type(v) == "string" and v ~= "" and not ns.secret(v) then return v end
end
function ns.flag(v)
  if ns.secret(v) then return nil end
  if v == true or v == 1 then return true end
  if v == false or v == 0 then return false end
end
-- A field of an API result table, unless the table or the value is hidden.
function ns.get(t, key)
  if type(t) ~= "table" or ns.secret(t) then return end
  local v = t[key]
  if not ns.secret(v) then return v end
end
-- Text bounded to max UTF-8 characters.
function ns.text(v, max)
  v = ns.str(v)
  if not v or not max then return v end
  local count = 0
  for at in v:gmatch(UTF8_START) do
    if count == max then return v:sub(1, at - 1) end
    count = count + 1
  end
  return v
end

-- "Creature-0-1-2-3-<id>-<spawn>" -> "Creature", id. Only the GUID type and the creature or object ID are used.
function ns.guidInfo(guid)
  guid = ns.str(guid)
  if not guid then return end
  local kind = guid:match("^(%a+)%-")
  local id = guid:match("^%a+%-%d+%-%d+%-%d+%-%d+%-(%d+)%-")
  return kind, tonumber(id)
end

function ns.inCombat()
  return ns.call(InCombatLockdown) == true
end

function ns.print(msg)
  local chat = DEFAULT_CHAT_FRAME
  if type(chat) == "table" and type(chat.AddMessage) == "function" then
    pcall(chat.AddMessage, chat, "|cff66ccffForever Bridge|r: " .. tostring(msg))
  end
end
function ns.debug(msg)
  if ns.db and ns.db.settings.debug then ns.print(msg) end
end

---------------------------------------------------------------- global string patterns

local MAGIC = "[%^%$%(%)%%%.%[%]%*%+%-%?]"
local patterns = {}

-- Turns a client format string such as "You receive loot: %sx%d." or "%2$s ... %1$d" into a Lua pattern.
-- Returns the pattern and, per capture, the printf argument position it fills.
function ns.globalPattern(fmt, anchored)
  if type(fmt) ~= "string" or fmt == "" then return end
  local key = (anchored == false and "u" or "a") .. fmt
  local cached = patterns[key]
  if cached then return cached[1], cached[2] end
  local out, order, nextArg, i, n = {}, {}, 0, 1, #fmt
  while i <= n do
    local at = fmt:find("%", i, true)
    if not at then out[#out + 1] = (fmt:sub(i):gsub(MAGIC, "%%%0")); break end
    out[#out + 1] = (fmt:sub(i, at - 1):gsub(MAGIC, "%%%0"))
    local digits, dollar, conv, stop = fmt:match("^(%d*)(%$?)[%-%.%d]*([%a%%])()", at + 1)
    if not conv then out[#out + 1] = "%%"; i = at + 1
    elseif conv == "%" then out[#out + 1] = "%%"; i = stop
    else
      local position = dollar == "$" and tonumber(digits) or nil
      if not position then nextArg = nextArg + 1; position = nextArg end
      order[#order + 1] = position
      if conv == "d" or conv == "i" then out[#out + 1] = "(%-?%d+)"
      elseif conv == "f" or conv == "g" then out[#out + 1] = "(%-?[%d%.]+)"
      elseif stop > n then out[#out + 1] = "(.+)"
      else out[#out + 1] = "(.-)" end
      i = stop
    end
  end
  local pattern = concat(out)
  if anchored ~= false then pattern = "^" .. pattern .. "$" end
  patterns[key] = { pattern, order }
  return pattern, order
end

-- Matches msg against a client format string; returns the printf arguments in their original order.
function ns.matchFormat(fmt, msg, anchored)
  if type(msg) ~= "string" or ns.secret(msg) then return end
  local pattern, order = ns.globalPattern(fmt, anchored)
  if not pattern or #order == 0 then return end
  local caps = { msg:match(pattern) }
  if caps[1] == nil then return end
  local args, max = {}, 0
  for k, position in ipairs(order) do
    args[position] = caps[k]
    if position > max then max = position end
  end
  return unpack(args, 1, max)
end

---------------------------------------------------------------- JSON (deterministic: sorted keys)

local function keyRank(k)
  local t = type(k)
  return t == "number" and 1 or t == "string" and 2 or 3
end
function ns.keyLess(a, b)
  local ra, rb = keyRank(a), keyRank(b)
  if ra ~= rb then return ra < rb end
  if ra == 1 then return a < b end
  return tostring(a) < tostring(b)
end
function ns.sortedKeys(t)
  local keys = {}
  for k in pairs(t) do keys[#keys + 1] = k end
  sort(keys, ns.keyLess)
  return keys
end

-- "|" starts UI escape codes in the client, so it is escaped like control characters.
local JSON_UNSAFE = "[%c" .. QUOTE .. "%" .. BACKSLASH .. "|" .. char(127) .. "]"
local function escapeChar(c)
  if c == QUOTE or c == BACKSLASH then return BACKSLASH .. c end
  return format(BACKSLASH .. "u%04x", c:byte())
end
local function jsonString(s)
  return QUOTE .. s:gsub(JSON_UNSAFE, escapeChar) .. QUOTE
end
local function jsonNumber(v)
  if v ~= v or v == huge or v == -huge then return "null" end
  if v == 0 then return "0" end
  -- %.0f, not %d: %d can stop at 2^31 on some builds.
  if v == floor(v) and v > -2 ^ 53 and v < 2 ^ 53 then return format("%.0f", v) end
  local s = format("%.4f", v):gsub("0+$", ""):gsub("%.$", "")
  if s == "-0" then s = "0" end
  return s
end
ns.jsonString = jsonString

local function isArray(t)
  local n, count = #t, 0
  for _ in pairs(t) do count = count + 1 end
  if count ~= n then return false end
  for i = 1, n do if t[i] == nil then return false end end
  return true
end

local function encode(v, out, depth)
  local t = type(v)
  if t == "string" then out[#out + 1] = jsonString(v)
  elseif t == "number" then out[#out + 1] = jsonNumber(v)
  elseif t == "boolean" then out[#out + 1] = v and "true" or "false"
  elseif t == "table" and depth < 32 then
    if isArray(v) then
      out[#out + 1] = "["
      for i = 1, #v do
        if i > 1 then out[#out + 1] = "," end
        encode(v[i], out, depth + 1)
      end
      out[#out + 1] = "]"
    else
      out[#out + 1] = "{"
      for i, k in ipairs(ns.sortedKeys(v)) do
        if i > 1 then out[#out + 1] = "," end
        out[#out + 1] = jsonString(type(k) == "number" and jsonNumber(k) or tostring(k))
        out[#out + 1] = ":"
        encode(v[k], out, depth + 1)
      end
      out[#out + 1] = "}"
    end
  else
    out[#out + 1] = "null"
  end
end

function ns.json(v)
  local out = {}
  encode(v, out, 0)
  return concat(out)
end

---------------------------------------------------------------- SavedVariables

local DEFAULT_SETTINGS = { live = false, pad = 25, debug = false, macroBodies = false }

local function randomHex(digits)
  local out = {}
  for i = 1, digits do out[i] = format("%x", math.random(0, 15)) end
  return concat(out)
end
ns.randomHex = randomHex

local function tableField(t, key)
  if type(t[key]) ~= "table" then t[key] = {} end
  return t[key]
end

function ns.initDB()
  if ns.db then return ns.db end
  local db = type(ForeverBridgeDB) == "table" and ForeverBridgeDB or {}
  ForeverBridgeDB = db
  db.schema = ns.SCHEMA
  db.addon = ns.VERSION
  if type(db.install) ~= "string" or not db.install:match("^%x+$") then db.install = randomHex(12) end
  local settings = tableField(db, "settings")
  for key, value in pairs(DEFAULT_SETTINGS) do
    if type(settings[key]) ~= type(value) then settings[key] = value end
  end
  settings.pad = math.max(0, math.min(100, floor(settings.pad)))
  tableField(db, "items")
  tableField(db, "spells")
  tableField(db, "chars")
  ns.db = db
  return db
end

-- Region 5 or portal CN is a China realm. The zhCN locale counts only when neither can be read,
-- because players elsewhere also use the zhCN client.
function ns.readRegion()
  local region = ns.int(ns.api("GetCurrentRegion"))
  if region and region <= 0 then region = nil end
  local portal = ns.str(ns.api("C_CVar.GetCVar|GetCVar", "portal"))
  portal = portal and portal:upper() or nil
  local locale = ns.str(ns.api("GetLocale"))
  ns.region, ns.portal, ns.locale = region, portal, locale
  ns.china = region == 5 or portal == "CN" or (not region and not portal and locale == "zhCN")
end

function ns.updateMeta()
  local rec = ns.char
  if not rec then return end
  local meta = rec.meta
  local name, realm = ns.api("UnitFullName", "player")
  meta.name = ns.str(name) or ns.str(ns.api("UnitName", "player")) or meta.name
  meta.realm = ns.str(ns.api("GetRealmName")) or ns.str(realm) or meta.realm
  local _, class = ns.api("UnitClass", "player")
  local _, race = ns.api("UnitRace", "player")
  meta.class = ns.str(class) or meta.class
  meta.race = ns.str(race) or meta.race
  meta.faction = ns.str((ns.api("UnitFactionGroup", "player"))) or meta.faction
  meta.level = ns.int(ns.api("UnitLevel", "player")) or meta.level
  meta.region, meta.portal, meta.locale = ns.region, ns.portal, ns.locale
  meta.lastSeen = time()
end

-- The character record is keyed by the player GUID, which is known from PLAYER_LOGIN on.
function ns.initChar()
  if ns.char then return ns.char end
  local db = ns.initDB()
  local guid = ns.str(ns.api("UnitGUID", "player"))
  if not guid then return end
  ns.readRegion()
  local rec = tableField(db.chars, guid)
  local meta = tableField(rec, "meta")
  meta.firstSeen = meta.firstSeen or time()
  rec.seq = tonumber(rec.seq) or 0
  tableField(rec, "snap")
  tableField(rec, "hist")
  ns.guid, ns.char = guid, rec
  ns.updateMeta()
  for _, row in ipairs(ns.earlyErrors or {}) do ns.noteError(row[1], row[2]) end
  ns.earlyErrors = nil
  return rec
end

-- Names of the own characters this account has logged in with, for telling own-alt mail from other players.
function ns.ownCharacters(realm)
  local names = {}
  for _, rec in pairs(ns.db and ns.db.chars or {}) do
    local meta = type(rec) == "table" and rec.meta
    if type(meta) == "table" and meta.name and (not realm or meta.realm == realm) then names[meta.name] = true end
  end
  return names
end

---------------------------------------------------------------- snapshots

local lastBody = {} -- kind -> comparison string of the stored data, rebuilt from SavedVariables when first needed

-- Stores data as snap[kind]. Unchanged data (by its deterministic encoding, after norm) only refreshes t and d;
-- c and the live line move only on a real change. Returns true when the data changed.
function ns.setSnap(kind, data, norm)
  local rec = ns.char
  if not rec or type(data) ~= "table" then return false end
  local stamp = time()
  local entry = rec.snap[kind]
  local body = ns.json(norm and norm(data) or data)
  if lastBody[kind] == nil and type(entry) == "table" and entry.d ~= nil then
    local ok, old = pcall(ns.json, norm and norm(entry.d) or entry.d)
    lastBody[kind] = ok and old or false
  end
  if type(entry) == "table" and lastBody[kind] == body then
    entry.t, entry.d, entry.hidden = stamp, data, nil
    return false
  end
  entry = { t = stamp, c = stamp, d = data }
  rec.snap[kind] = entry
  lastBody[kind] = body
  if ns.publish then ns.publish("s." .. kind, entry) end
  return true
end

function ns.getSnap(kind)
  local entry = ns.char and ns.char.snap[kind]
  return type(entry) == "table" and entry.d or nil
end

-- The game hid the values: keep the last snapshot and say so.
function ns.markHidden(kind)
  local entry = ns.char and ns.char.snap[kind]
  if type(entry) == "table" then entry.hidden = true end
end

function ns.noteError(kind, err)
  if not ns.char then
    ns.earlyErrors = ns.earlyErrors or {}
    if #ns.earlyErrors < ns.ERROR_CAP then ns.earlyErrors[#ns.earlyErrors + 1] = { kind, err } end
    return
  end
  local list = { { t = time(), kind = tostring(kind), err = ns.text(tostring(err), 300), combat = ns.inCombat() or nil } }
  for _, row in ipairs(ns.getSnap("__errors") or {}) do
    if #list >= ns.ERROR_CAP then break end
    list[#list + 1] = row
  end
  ns.setSnap("__errors", list)
  ns.debug("error in " .. tostring(kind) .. ": " .. tostring(err))
end

---------------------------------------------------------------- item and spell caches

function ns.itemID(value)
  if type(value) == "number" then return ns.int(value) end
  value = ns.str(value)
  if not value then return end
  return tonumber(value:match("item:(%-?%d+)") or value:match("^%d+$"))
end

-- The item string of a link without the |H wrapper, up to the unique-id field (enchant, gems, suffix and its factor).
-- Plain items return nil so that only the ID is stored.
function ns.itemString(link)
  link = ns.str(link)
  local body = link and link:match("item:([%-%d:]*)")
  if not body then return end
  local fields = {}
  for field in (body .. ":"):gmatch("([^:]*):") do fields[#fields + 1] = field end
  local keep = false
  for i = 2, 7 do
    if fields[i] and fields[i] ~= "" and fields[i] ~= "0" then keep = true end
  end
  if not keep then return end
  local last = math.min(8, #fields)
  while last > 1 and (fields[last] == "" or fields[last] == "0") do last = last - 1 end
  return "item:" .. concat(fields, ":", 1, last)
end

local function cacheSize(cache)
  local n = 0
  for _ in pairs(cache) do n = n + 1 end
  return n
end

-- Drops the entries seen longest ago until keep remain.
local function prune(cache, keep)
  local rows = {}
  for id, row in pairs(cache) do rows[#rows + 1] = { id, type(row) == "table" and tonumber(row.seen) or 0 } end
  sort(rows, function(a, b) if a[2] ~= b[2] then return a[2] < b[2] end return a[1] < b[1] end)
  for i = 1, #rows - keep do cache[rows[i][1]] = nil end
  return math.min(#rows, keep)
end

local itemCount, spellCount
local notedItems, notedSpells = {}, {}

-- Caches static item info (ForeverBridgeDB.items) for an ID or link the collectors saw. Returns the cached row.
function ns.noteItem(value)
  local db = ns.db
  local id = ns.itemID(value)
  if not db or not id or id <= 0 then return end
  local row = db.items[id]
  if notedItems[id] and row then return row end
  local name, _, quality, level, reqLevel, class, subclass, stack, equipLoc, _, price, _, _, bind =
    ns.api("C_Item.GetItemInfo|GetItemInfo", id)
  if not ns.str(name) then
    -- Item data loads asynchronously; GET_ITEM_INFO_RECEIVED brings it back here.
    ns.api("C_Item.RequestLoadItemDataByID", id)
    return row
  end
  itemCount = itemCount or cacheSize(db.items)
  if not row then itemCount = itemCount + 1 end
  row = { n = name, q = ns.int(quality), l = ns.int(level), r = ns.int(reqLevel), t = ns.str(class), s = ns.str(subclass),
    e = ns.str(equipLoc), p = ns.int(price), k = ns.int(stack), b = ns.int(bind), seen = time() }
  db.items[id] = row
  notedItems[id] = true
  if itemCount > ns.ITEM_CAP then itemCount = prune(db.items, ns.ITEM_KEEP) end
  return row
end

-- Item IDs whose cached name is exactly name (for chat lines that carry only a name).
function ns.itemsNamed(name)
  local ids = {}
  if not ns.db or not name then return ids end
  for id, row in pairs(ns.db.items) do
    if type(row) == "table" and row.n == name then ids[#ids + 1] = id end
  end
  sort(ids)
  return ids
end

function ns.noteSpell(id, name, rank)
  local db = ns.db
  id = ns.int(id)
  if not db or not id or id <= 0 then return end
  local row = db.spells[id]
  if notedSpells[id] and row then return row end
  name, rank = ns.str(name), ns.str(rank)
  if not name then
    local info = ns.api("C_Spell.GetSpellInfo", id)
    if type(info) == "table" then
      name = ns.str(ns.get(info, "name"))
    else
      local n, r = ns.api("GetSpellInfo", id)
      name, rank = ns.str(n), rank or (type(r) == "string" and ns.str(r) or nil)
    end
  end
  if not name then return row end
  rank = rank or ns.str(ns.api("C_Spell.GetSpellSubtext|GetSpellSubtext", id))
  spellCount = spellCount or cacheSize(db.spells)
  if not row then spellCount = spellCount + 1 end
  row = { n = name, r = rank, seen = time() }
  db.spells[id] = row
  notedSpells[id] = true
  if spellCount > ns.SPELL_CAP then spellCount = prune(db.spells, ns.SPELL_KEEP) end
  return row
end

---------------------------------------------------------------- events, timers, scheduler

local frame = CreateFrame("Frame")
ns.frame = frame
local handlers = {}

-- Handlers get (event, ...). Events this client does not know are skipped: RegisterEvent throws on them.
function ns.on(event, fn)
  local list = handlers[event]
  if not list then
    list = {}
    handlers[event] = list
    pcall(frame.RegisterEvent, frame, event)
  end
  list[#list + 1] = fn
end

frame:SetScript("OnEvent", function(_, event, ...)
  local list = handlers[event]
  if not list then return end
  for i = 1, #list do
    local ok, err = pcall(list[i], event, ...)
    if not ok then ns.noteError("event:" .. event, err) end
  end
end)

local function now() return ns.call(GetTime) or 0 end
ns.now = now

local timers, tickers, perFrame = {}, {}, {}

function ns.after(delay, fn)
  timers[#timers + 1] = { at = now() + (delay or 0), fn = fn }
end
function ns.every(interval, fn)
  tickers[#tickers + 1] = { interval = interval, at = now() + interval, fn = fn }
end
function ns.eachFrame(fn)
  perFrame[#perFrame + 1] = fn
end

-- Collector registry. spec = { kind, fn, events = { EVENT = delay | true | { delay, unit } }, combat = defer in
-- combat, sync = part of the full sync, gate = run only when it returns true, norm = comparison view, retry = seconds }.
-- fn returns data, or nil and a reason: "hidden" keeps the last snapshot with hidden=true, "retry" tries again
-- (at most 3 times), anything else writes nothing. A third return value names the snapshot kind (prof.<name>).
ns.collectors = {}
ns.perf = {}
local due, pending, retries = {}, {}, {}

function ns.schedule(kind, delay)
  if not ns.collectors[kind] then return end
  local at = now() + (delay or 0.5)
  if not due[kind] or due[kind] > at then due[kind] = at end
end

function ns.collector(spec)
  ns.collectors[spec.kind] = spec
  local events = {}
  for event in pairs(spec.events or {}) do events[#events + 1] = event end
  sort(events)
  for _, event in ipairs(events) do
    local opt, delay, unit = spec.events[event], nil, nil
    if type(opt) == "table" then delay, unit = opt.delay, opt.unit elseif type(opt) == "number" then delay = opt end
    ns.on(event, function(_, arg1)
      if unit and arg1 ~= unit then return end
      ns.schedule(spec.kind, delay)
    end)
  end
end

local function measure(kind, started)
  local stop = ns.call(debugprofilestop)
  if not (started and stop) then return end
  local row = ns.perf[kind] or { n = 0, ms = 0, max = 0 }
  local ms = stop - started
  row.n, row.ms, row.max = row.n + 1, row.ms + ms, math.max(row.max, ms)
  ns.perf[kind] = row
end

function ns.run(kind)
  local spec = ns.collectors[kind]
  if not spec or not ns.char then return end
  if spec.combat and ns.inCombat() then pending[kind] = true; return end
  if spec.gate and not spec.gate() then return end
  local started = ns.call(debugprofilestop)
  local ok, data, reason, target = pcall(spec.fn)
  measure(kind, started)
  if not ok then
    ns.noteError(kind, data)
    if ns.inCombat() then pending[kind] = true end
    return
  end
  target = target or kind
  if type(data) == "table" then
    retries[kind] = nil
    ns.setSnap(target, data, spec.norm)
    if spec.after then spec.after(data, target) end
  elseif reason == "hidden" then
    ns.markHidden(target)
  elseif reason == "retry" and (retries[kind] or 0) < 3 then
    retries[kind] = (retries[kind] or 0) + 1
    ns.schedule(kind, spec.retry or 2)
  end
end

function ns.syncAll()
  for kind, spec in pairs(ns.collectors) do
    if spec.sync then ns.schedule(kind, 0) end
  end
end

function ns.isDue(kind) return due[kind] ~= nil or pending[kind] ~= nil end

ns.on("PLAYER_REGEN_ENABLED", function()
  local kinds = {}
  for kind in pairs(pending) do kinds[#kinds + 1] = kind end
  sort(kinds)
  for _, kind in ipairs(kinds) do pending[kind] = nil; ns.schedule(kind, 0.2) end
end)

-- Runs the earliest due collector; at most one per frame keeps every frame cheap.
local function runDue(clock)
  local pick, at
  for kind, when in pairs(due) do
    if when <= clock and (not at or when < at or (when == at and kind < pick)) then pick, at = kind, when end
  end
  if pick then
    due[pick] = nil
    ns.run(pick)
  end
end

frame:SetScript("OnUpdate", function()
  local clock = now()
  if #timers > 0 then
    local ready, keep = {}, {}
    for _, timer in ipairs(timers) do
      if timer.at <= clock then ready[#ready + 1] = timer else keep[#keep + 1] = timer end
    end
    timers = keep
    for _, timer in ipairs(ready) do
      local ok, err = pcall(timer.fn)
      if not ok then ns.noteError("timer", err) end
    end
  end
  for _, ticker in ipairs(tickers) do
    if ticker.at <= clock then
      ticker.at = clock + ticker.interval
      local ok, err = pcall(ticker.fn)
      if not ok then ns.noteError("ticker", err) end
    end
  end
  for _, fn in ipairs(perFrame) do
    local ok, err = pcall(fn, clock)
    if not ok then ns.noteError("frame", err) end
  end
  if ns.char then runDue(clock) end
end)

---------------------------------------------------------------- which interaction windows are open

ns.open = {}
local OPEN_EVENTS = {
  MERCHANT_SHOW = { "merchant", true }, MERCHANT_CLOSED = { "merchant", false },
  BANKFRAME_OPENED = { "bank", true }, BANKFRAME_CLOSED = { "bank", false },
  MAIL_SHOW = { "mail", true }, MAIL_CLOSED = { "mail", false },
  AUCTION_HOUSE_SHOW = { "auction", true }, AUCTION_HOUSE_CLOSED = { "auction", false },
  GUILDBANKFRAME_OPENED = { "guildbank", true }, GUILDBANKFRAME_CLOSED = { "guildbank", false },
  TRAINER_SHOW = { "trainer", true }, TRAINER_CLOSED = { "trainer", false },
  TAXIMAP_OPENED = { "taxi", true }, TAXIMAP_CLOSED = { "taxi", false },
  TRADE_SKILL_SHOW = { "tradeskill", true }, TRADE_SKILL_CLOSE = { "tradeskill", false },
  CRAFT_SHOW = { "craft", true }, CRAFT_CLOSE = { "craft", false },
  TRADE_SHOW = { "trade", true }, TRADE_CLOSED = { "trade", false },
}
-- Modern clients announce the same windows through the interaction manager.
local INTERACTION = { Merchant = "merchant", Banker = "bank", MailInfo = "mail", Auctioneer = "auction",
  GuildBanker = "guildbank", Trainer = "trainer", TaxiNode = "taxi", TradePartner = "trade" }

local function interactionName(kind)
  local enum = type(Enum) == "table" and Enum.PlayerInteractionType
  if type(enum) ~= "table" then return end
  for name, open in pairs(INTERACTION) do
    if enum[name] ~= nil and enum[name] == kind then return open end
  end
end

local openNames = {}
for event in pairs(OPEN_EVENTS) do openNames[#openNames + 1] = event end
sort(openNames)
for _, event in ipairs(openNames) do
  local row = OPEN_EVENTS[event]
  ns.on(event, function() ns.open[row[1]] = row[2] or nil end)
end
ns.on("PLAYER_INTERACTION_MANAGER_FRAME_SHOW", function(_, kind)
  local name = interactionName(kind)
  if name then ns.open[name] = true end
end)
ns.on("PLAYER_INTERACTION_MANAGER_FRAME_HIDE", function(_, kind)
  local name = interactionName(kind)
  if name then ns.open[name] = nil end
end)
