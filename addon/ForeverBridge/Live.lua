-- Live channel (design 4.4): when the player turns it on with /fb live on, every snapshot change and history row is
-- also written to Logs/General.log through C_Log.LogMessage. Nothing is sent anywhere; the file stays on this machine.
local _, ns = ...
ns = ns or ForeverBridge

local PREFIX, PAD_PREFIX = "FBR1", "FBRP"
local CHUNK = 900        -- payload bytes per line
local PAD_WIDTH = 4000   -- bytes per padding line
-- Seconds between padding bursts after news. In a dungeon every kill brings rep, money and bag records a few
-- seconds apart; at 2 s each pulled its own ~100 KB burst (285 bursts in 23 min on 2026-12-27), so 5 s lets
-- one burst cover them. The first record after a quiet spell still goes out at once.
local PAD_GAP = 5
-- Routine records change all the time while playing (walking, buffs ticking, zone text). Their padding waits
-- this long, so they reach the reader within ~30 s instead of forcing ~100 KB to disk every 2 s; anything
-- else (loot, money, quests, bags, ...) still pulls the padding forward to PAD_GAP. Measured 2026-12-27:
-- General.log grew ~42 MB/h with every record on PAD_GAP.
local ROUTINE_GAP = 30
local ROUTINE = { ["s.position"] = true, ["s.player"] = true, ["s.auras"] = true, ["s.stats"] = true,
  ["s.exploration"] = true, ["s.travel"] = true, ["h.zone"] = true, beat = true }
local PAD_PER_FRAME = 5
local BEAT = 120
local concat, format = table.concat, string.format

local Live = {}
ns.Live = Live
Live.ROUTINE_GAP, Live.PAD_GAP = ROUTINE_GAP, PAD_GAP
Live.session = nil
Live.seq = 0
local padDue, lastPad, padLeft = nil, -math.huge, 0
local padLine

local function logFn()
  return ns.fn("C_Log.LogMessage")
end

function Live.enabled()
  return ns.db ~= nil and ns.db.settings.live == true and ns.char ~= nil and logFn() ~= nil
end

local function write(line)
  local fn = logFn()
  if fn then pcall(fn, line) end
end

-- Splits s into pieces of at most size bytes without cutting a UTF-8 sequence.
function Live.chunks(s, size)
  local out, i, n = {}, 1, #s
  while i <= n do
    local j = math.min(n, i + size - 1)
    if j < n then
      -- Step back while the byte after the cut is a continuation byte (10xxxxxx).
      while j > i do
        local b = s:byte(j + 1)
        if b < 128 or b >= 192 then break end
        j = j - 1
      end
    end
    out[#out + 1] = s:sub(i, j)
    i = j + 1
  end
  if #out == 0 then out[1] = "" end
  return out
end

local function schedulePad(kind)
  if ns.db.settings.pad <= 0 then return end
  local clock = ns.now()
  local gap = ROUTINE[kind] and ROUTINE_GAP or PAD_GAP
  local at = math.max(clock + (ROUTINE[kind] and gap or 0), lastPad + gap)
  -- An earlier due time always wins: news never waits for a routine burst.
  if not padDue or at < padDue then padDue = at end
end

local function emit(kind, data, force)
  if not (force or Live.enabled()) or not Live.session then return end
  local ok, body = pcall(ns.json, { ck = ns.guid, i = ns.db.install, v = 1, d = data })
  if not ok then ns.noteError("live:" .. kind, body); return end
  Live.seq = Live.seq + 1
  local parts, epoch = Live.chunks(body, CHUNK), time()
  local head = PREFIX .. " " .. Live.session .. " " .. Live.seq .. " " .. kind .. " "
  for i, part in ipairs(parts) do
    write(head .. i .. "/" .. #parts .. " " .. format("%.0f", epoch) .. " " .. part)
  end
  schedulePad(kind)
end

-- Called by setSnap and addHist. type is s.<kind> or h.<stream>.
function ns.publish(kind, data)
  if Live.enabled() then emit(kind, data) end
end

function Live.hello()
  if not Live.enabled() then return end
  local meta = ns.char.meta
  emit("hello", { addon = ns.VERSION, schema = ns.SCHEMA, install = ns.db.install, region = ns.region,
    portal = ns.portal, locale = ns.locale, build = ns.build and ns.build() or nil, t = time(),
    meta = { name = meta.name, realm = meta.realm, class = meta.class, race = meta.race,
      faction = meta.faction, level = meta.level } })
  Live.replay()
end

-- After hello the reader may know nothing yet (General.log starts over with each launch), so every stored
-- snapshot is sent once, one per frame.
local replayQueue = {}
function Live.replay()
  replayQueue = ns.sortedKeys(ns.char.snap)
end

function Live.beat()
  if Live.enabled() then emit("beat", { t = time(), seq = ns.char.seq }) end
end

-- At logout the client writes its log buffer only if it fills up, so all padding goes out at once.
function Live.bye(reason)
  if not Live.enabled() then return end
  emit("bye", { t = time(), reason = reason or "logout" })
  Live.flushPad(true)
end

function Live.flushPad(all)
  local count = ns.db.settings.pad
  if count <= 0 then padDue = nil; return end
  padLine = padLine or (PAD_PREFIX .. string.rep("0", PAD_WIDTH - #PAD_PREFIX))
  if all then
    for _ = 1, count + padLeft do write(padLine) end
    padLeft, padDue = 0, nil
    lastPad = ns.now()
    return
  end
  padLeft = padLeft + count
  padDue = nil
  lastPad = ns.now()
end

ns.eachFrame(function(clock)
  if padLeft > 0 then
    local n = math.min(PAD_PER_FRAME, padLeft)
    for _ = 1, n do write(padLine) end
    padLeft = padLeft - n
  end
  if padDue and clock >= padDue then Live.flushPad(false) end
  local kind = table.remove(replayQueue, 1)
  if kind and Live.enabled() then
    local entry = ns.char.snap[kind]
    if type(entry) == "table" then emit("s." .. kind, entry) end
  end
end)

ns.every(BEAT, function() Live.beat() end)

-- A new session token for every UI load (login or /reload): 8 hex digits.
function Live.start()
  Live.session = ns.randomHex(8)
  Live.seq = 0
end

local WARNING = "实时通道会持续把本角色数据写入 Logs/General.log（只写本机文件，不发送）。" ..
  "国服运营方对插件行为有明确规定，请自行判断风险；输入 /fb live off 可随时关闭。"

function Live.set(on)
  local settings = ns.db.settings
  if on then
    if ns.china then ns.print(WARNING) end
    if not logFn() then ns.print("这个客户端没有 C_Log.LogMessage，实时通道不可用。"); return end
    settings.live = true
    ns.print("实时通道已打开。")
    Live.hello()
  else
    if settings.live then emit("bye", { t = time(), reason = "off" }) end
    settings.live = false
    Live.flushPad(true)
    ns.print("实时通道已关闭。")
  end
end
