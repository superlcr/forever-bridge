-- Login, reload and logout handling, and the /fb slash command.
local _, ns = ...
ns = ns or ForeverBridge

local Live = ns.Live
local entered = false
local reloading = false

ns.on("ADDON_LOADED", function(_, name)
  if name == ns.NAME then ns.initDB() end
end)

ns.on("PLAYER_LOGIN", function()
  ns.initDB()
  if not ns.initChar() then return end
  ns.sessionStart = time()
  Live.start()
  ns.resetMoney()
  ns.resetXp()
end)

ns.on("PLAYER_ENTERING_WORLD", function(_, isInitialLogin, isReloadingUi)
  if not ns.initChar() then return end
  if entered then
    -- A loading screen inside the session: zones and instances may have changed.
    ns.after(0.5, function() ns.checkZone(); ns.checkInstance() end)
    return
  end
  entered = true
  if not Live.session then Live.start() end
  Live.hello()
  ns.startInstance(not isReloadingUi)
  ns.checkZone()
  ns.sessionRow(isReloadingUi and "reload" or "login")
  -- Asks the server for this character's own lockouts; UPDATE_INSTANCE_INFO carries the answer.
  ns.api("RequestRaidInfo")
  ns.schedule("player", 0.5)
  ns.after(3, ns.syncAll)
  ns.schedule("questsDone", 10)
  ns.schedule("achievements", 20)
end)

ns.hook("ReloadUI", function() reloading = true end)
ns.hook("C_UI.Reload", function() reloading = true end)

ns.on("PLAYER_LOGOUT", function()
  if not ns.char then return end
  ns.updateMeta()
  -- A reload writes its own "reload" row when the UI comes back.
  if not reloading then
    ns.char.meta.lastLogout = time()
    ns.sessionRow("logout")
  end
  Live.bye(reloading and "reload" or "logout")
end)

---------------------------------------------------------------- /fb

local function count(t)
  local n = 0
  for _ in pairs(t or {}) do n = n + 1 end
  return n
end

local function status()
  local db, rec = ns.db, ns.char
  ns.print(string.format("版本 %s，schema %d，install %s", ns.VERSION, ns.SCHEMA, db.install))
  if not rec then ns.print("角色尚未载入。"); return end
  local events = 0
  for _, h in pairs(rec.hist) do events = events + count(h.rows) end
  local errors = ns.getSnap("__errors")
  ns.print(string.format("%s-%s：快照 %d 类，历史 %d 条（seq %d），物品缓存 %d，法术缓存 %d，错误 %d",
    tostring(rec.meta.name), tostring(rec.meta.realm), count(rec.snap), events, rec.seq, count(db.items), count(db.spells),
    errors and #errors or 0))
  ns.print(string.format("实时通道：%s，pad %d，地区 %s%s", db.settings.live and "开" or "关", db.settings.pad,
    tostring(ns.region or ns.portal or "?"), ns.china and "（国服）" or ""))
  ns.print("命令：/fb sync | live on|off | pad <0-100> | played | save | debug | perf")
end

local function perf()
  local rows = {}
  for kind, row in pairs(ns.perf) do rows[#rows + 1] = { kind, row } end
  table.sort(rows, function(a, b) return a[2].max > b[2].max end)
  if #rows == 0 then ns.print("还没有采集记录（需要 debugprofilestop）。") end
  for i = 1, math.min(10, #rows) do
    local kind, row = rows[i][1], rows[i][2]
    ns.print(string.format("%-14s 次数 %d  平均 %.2f ms  最慢 %.2f ms", kind, row.n, row.ms / row.n, row.max))
  end
end

local commands = {}
commands[""] = status
commands.sync = function()
  ns.syncAll()
  ns.print("已安排全量采集（每帧一个采集器）。游戏只在登出或 /reload 时写盘，可用 /fb save。")
end
commands.live = function(arg)
  if arg == "on" then Live.set(true)
  elseif arg == "off" then Live.set(false)
  else ns.print("用法：/fb live on 或 /fb live off") end
end
commands.pad = function(arg)
  local n = tonumber(arg)
  if not n or n < 0 or n > 100 then ns.print("用法：/fb pad <0-100>"); return end
  ns.db.settings.pad = math.floor(n)
  ns.print("填充行数：" .. ns.db.settings.pad)
end
commands.played = function()
  if not ns.has("RequestTimePlayed") then ns.print("这个客户端没有 RequestTimePlayed。"); return end
  ns.api("RequestTimePlayed")
end
commands.save = function()
  ns.print("即将重载界面，让游戏立刻写入 SavedVariables。")
  ns.after(1, function() ns.api("C_UI.Reload|ReloadUI") end)
end
commands.debug = function()
  ns.db.settings.debug = not ns.db.settings.debug
  ns.print("调试输出：" .. (ns.db.settings.debug and "开" or "关"))
end
commands.perf = perf

function ns.command(text)
  ns.initDB()
  local verb, arg = (text or ""):lower():match("^%s*(%S*)%s*(.-)%s*$")
  local fn = commands[verb or ""]
  if fn then fn(arg) else status() end
end

SLASH_FOREVERBRIDGE1 = "/fb"
SLASH_FOREVERBRIDGE2 = "/foreverbridge"
if type(SlashCmdList) == "table" then SlashCmdList.FOREVERBRIDGE = ns.command end
