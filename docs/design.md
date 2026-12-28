# Forever Bridge 设计规格（v1）

日期：2026-12-27。设计参考了公开项目 ForeverLink（MIT）的研究笔记；本仓库独立编写代码，不包含其实现。

设计决策：采集方式两种都做、默认离线；三层在架构上拆开，可同机也可分机；AI 层先不做；数据范围全部做。技术栈：游戏内只能是 Lua 插件，其余全部 Bun + TypeScript，跨 Windows / macOS / Linux。

## 1. 目标与边界

给 AI 提供一个“读取本人无限服角色数据”的原子能力层：插件在游戏里采集，Bun 服务读取、解析、存储，并以 CLI、HTTP、MCP 三种形式暴露。

硬约束（国服 12-03 / 12-08 公告与本工作区规则）：

- 只采集本人角色。不记录队友、团员、公会成员、聊天对象、交易对象的名字或数据；不开战斗日志；不读游戏内存、不注入、不发按键。
- 插件零自动操作：不接任务、不交任务、不邀请、不发聊天或插件消息、不点拍卖行、不买卖、不修理、不选对话。只用读取型 API 和 hooksecurefunc 被动观察。
- 默认离线：插件只写自己的 SavedVariables；服务端发现无限服客户端在运行就不读取任何游戏文件。实时通道必须用户在两端都显式打开。
- 不上传：服务默认只监听 127.0.0.1；跨设备访问需显式配置地址与令牌。没有任何云端组件。

## 2. 三层架构与部署

```text
L1 游戏层      ForeverBridge 插件 → SavedVariables/ForeverBridge.lua（离线）
                                  → Logs/General.log 中的 FBR1 行（实时，可选）
L2 数据层      fb source  只读访问游戏目录 + 判断客户端是否在运行（本机或经 SSH）
                fb core    解析、去重、入库（SQLite）、派生统计、原子能力注册表
                接口       CLI `fb get` · HTTP `/v1/*` + SSE · MCP stdio `fb mcp` · MCP HTTP `/mcp`
L3 AI 层       以后做：通过 HTTP 或 MCP 调用 L2，不直接碰游戏文件
```

同一个可执行文件 `fb`（bun build --compile，按平台各一份），子命令决定角色：

| 拓扑 | 游戏电脑 | 另一台电脑 |
| --- | --- | --- |
| A 全在游戏电脑 | `fb serve`（source=local） | 可选：AI 经 HTTP 访问 |
| B 数据层在另一台（推荐） | 只放 `fb.exe`，不常驻；由 SSH 按需拉起 `fb source rpc` | `fb serve`（source=ssh） |
| C 数据层在游戏电脑，AI 在另一台 | `fb serve --http 0.0.0.0 --token …` | AI 用 HTTP / MCP HTTP |

示例部署：游戏电脑 `gamepc`（Windows，sshd 默认 shell 为 PowerShell，WoW 位于 `D:/Games/World of Warcraft`，账号目录为 `WTF/Account/<账号>`，角色目录为 `<realmDir>/<角色名>`）；数据层跑在另一台 macOS 或 Linux 机器上，拓扑 B。

## 3. 采集模式

每个 source 有 `capture: "offline" | "live"`，默认 offline。

- **offline**：没有后台轮询。只在收到查询或执行 `fb sync` 时同步：先问 source“无限服客户端在运行吗”。在运行（或无法判断）→ 不读任何文件，返回已入库数据并标注 `gameRunning: true`。不在运行 → 比较 SavedVariables 的 mtime/size，变了才读。可选 `offlineWatch: true`：只在客户端未运行时每 60 秒检查一次 mtime。
- **live**：source 常驻，每 1 秒读 General.log 新增字节，解析 FBR1 行；同时在 SavedVariables 变化时重读。插件端也必须 `/fb live on` 才会写日志行。
- 客户端判断：Windows 用系统 `tasklist` 查 `Wow.exe`、`WowT.exe`、`WowB.exe`、`WowClassic.exe`；macOS/Linux 用 `ps`。任何一个在跑都按“在运行”处理（正式服也算，宁可保守）。配置 `processNames` 可改。判断失败按“在运行”。

## 4. 插件（L1）

目录 `addon/ForeverBridge/`。Lua 5.1 语法（不用 goto、`//`、位运算符、整数除法、`<const>`、`\x`/`\u{}` 转义），`bun scripts/lua-check.ts` 用 luajit 检查语法和这些规则后跑 harness。单文件不超过约 1500 行。TOC：

```text
## Interface: 16001
## Title: Forever Bridge
## Notes: （中文说明）
## Version: 1.0.0
## SavedVariables: ForeverBridgeDB
## OptionalDeps: Auctionator
Core.lua Live.lua History.lua Collectors_Player.lua Collectors_Inventory.lua Collectors_Quests.lua
Collectors_Professions.lua Collectors_Character.lua Collectors_Progress.lua Collectors_World.lua Commands.lua
```

模块：Core（安全 API、GlobalStrings 转 Lua 模式、JSON、SV 结构、快照、物品/法术缓存、事件与调度）；Live（实时通道）；History（历史流与本人聊天行解析）；Collectors_*（各快照）；Commands（登录/重载/登出与 `/fb`）。

### 4.1 SavedVariables 结构（服务端以此为准）

```lua
ForeverBridgeDB = {
  schema = 1,                 -- 结构版本，破坏性改动才 +1
  addon = "1.0.0",
  install = "<12位hex>",      -- 首次运行随机生成；SV 被清空后会变
  settings = { live = false, pad = 25, debug = false, macroBodies = false },
  items = { [itemID] = { n=名称, q=品质, l=物品等级, r=需求等级, t=类型, s=子类型, e=装备位置, p=售价, k=堆叠, b=绑定, seen=epoch } },  -- 账号级，>6000 条时按 seen 淘汰到 5400
  spells = { [spellID] = { n=名称, r=等级文字, seen=epoch } },  -- >4000 条时按 seen 淘汰到 3600
  chars = {
    ["<玩家GUID>"] = {
      meta = { name, realm, class, race, faction, region, portal, locale, level, firstSeen, lastSeen, lastLogout },
      seq = 0,                -- 本角色历史事件的单调序号
      snap = { [kind] = { t = 采集时间, c = 最后变化时间, d = {...数据...}, hidden = true|nil } },
      hist = { [stream] = { head = 下一个写入位置, n = 容量, rows = { {seq=, t=, ...}, ... } } },
    },
  },
}
```

规则：时间一律 `time()` 的 epoch 秒；金额一律铜币整数；未知值写 nil（不写 0）；游戏隐藏的值（issecretvalue）当 nil；物品用 `id` + 可选 `s`（itemString，去掉 `|H` 包装，保留到第 8 字段并去掉尾部 0，如 `item:16693:2588`；普通物品没有 `s`）。

- `rows` 是环：`rows[1..n]` 按写入位置存，满了从 1 开始覆盖，顺序以 `seq` 为准。
- 列表字段在 SV 里是 Lua 数组（客户端写成裸条目 + `-- [n]` 注释）；空表写作 `{}`，读取方应把它当空数组或空对象。
- `snap.__errors.d`：最近 20 条采集器错误 `[{t kind err combat?}]`（新的在前）。
- `hidden = true`：本次读取被游戏隐藏，`d` 是上一份可读数据。
- `tests/fixtures/generated/ForeverBridge.lua` 是 harness 按客户端格式生成的样本；字典键按顺序排列只是为了可复现，真实文件顺序不定。

### 4.2 快照（snap.<kind>.d）

「战」= 战斗中推迟到 PLAYER_REGEN_ENABLED；「同步」= 属于登录 3 秒后和 `/fb sync` 的全量采集；「开窗」= 只在对应窗口打开时读。标注 `?` 的字段可能缺。

| kind | 触发 | 字段 |
| --- | --- | --- |
| `player` | 同步；升级、经验、金钱、区域、公会、休息、死亡/复活 | name realm guid class className race raceName sex faction level xp xpMax rested resting money zone subzone mapID instance{type("none" 时只有 type) name difficultyID difficultyName instanceID maxPlayers mapID} guild{name rank rankIndex}（不在公会为 `false`） region portal locale build{version build interface} dead ghost |
| `played` | TIME_PLAYED_MSG（`/fb played` 或别的插件请求时） | total level |
| `equipment` | 同步；装备、耐久、商人打开 | slots[{slot(0..19) id s n q l ench enchText sfx dur{cur max} count}]（数组，只含有物品的槽） repairCost canRepair（商人打开时读，之后沿用） |
| `bags` | 同步、战；BAG_UPDATE_DELAYED、金钱 | bags[{bag size free family items[{slot id count s q locked bound}]}] money keyring? |
| `bank` | 开窗；打开银行及期间变化 | bags[同上] purchasedSlots openedAt；读不全时不覆盖旧的 |
| `mail` | 开窗；MAIL_INBOX_UPDATE | mails[{idx kind(auction/own/npc/player) ownAlt? money cod days returned items[{id count s}] title?(仅 auction) auctionResult?{type item bid buyout deposit fee}}] shown total；不存发件人（本人小号写 ownAlt）、不存正文、不读买家名 |
| `guildbank` | 开窗；只读客户端当前已加载的标签 | guild tabs[{index name items[{slot id count s}] t}]（同一公会之前读过的标签保留） |
| `quests` | 同步；QUEST_LOG_UPDATE 等 | entries[{id title level group header(日志标题，通常是区域名) complete failed daily objectives[{text type done have need}]}]；链接了玩家的目标文字不存 |
| `questsDone` | 登录后 10 秒、交任务后 | ids（排序的已完成任务 ID） |
| `skills` | 同步、战；SKILL_LINES_CHANGED | lines[{name header=true} 或 {name rank max mod id kind(profession/secondary/weapon/armor/language/riding/other)}] |
| `prof.<名称>` | 开窗；本人专业窗口（链接、公会、NPC 制作窗口跳过） | name rank max recipes[{name spell item cat type(optimal/medium/easy/trivial/header) avail cd reagents[{id count n}]}]；只含已学会的配方 |
| `reputation` | 同步、战；UPDATE_FACTION | factions[{id name header(所属标题名) standing min max value atWar watched inactive}] |
| `talents` | 同步、战；天赋/C_Traits 事件 | activeGroup numGroups unspent groups[{group trees[{name spent nodes[{id name spell rank max tier col}]}]}]；Forever 用 C_Traits 一棵树，按最宽的两条空列切成三棵，只读当前天赋组；节点含 rank 0 |
| `legacy` | 同步、战；TRAIT_* | trees[{id(1187/1188/1189) name spent nodes[{id name spell rank max}]}] points{available spent cap}（货币 4225） |
| `stats` | 同步、战；属性、光环、装备 | attrs{str agi sta int spi 各 {base eff}} hp mp armor resist{holy fire nature frost shadow arcane} melee{ap crit hit speed{main off}} ranged{ap crit hit} spell{crit{学派} dmg{学派} heal hit} regen{base casting} def{defense dodge parry block} |
| `auras` | 同步、战；UNIT_AURA player（1 秒合并） | buffs[{id n count dur left self}] debuffs[同]；self 只是「本人/宠物」与否；剩余时间变化不算变化 |
| `currencies` | 同步；CURRENCY_DISPLAY_UPDATE | list[{id name qty max weekly weeklyMax}] |
| `spellbook` | 同步、战；SPELLS_CHANGED | tabs[{name spells[{id n rank passive}]}] |
| `actionbars` | 同步、战；动作条/按键/宏变化 | slots[{slot type id sub}] bindings[{key cmd}] macros[{id n icon global body?}]（body 仅 settings.macroBodies） |
| `lockouts` | UPDATE_INSTANCE_INFO（登录时 RequestRaidInfo，首领战后） | list[{name lockId resetAt diff diffName raid maxPlayers extended bosses[{n killed}]}] |
| `pvp` | 同步；荣誉事件 | honor honorMax kills{today yesterday week lifetime} rank rankName rankProgress |
| `collections` | 同步；相关事件；API 不存在就不写 | mounts[{id spell n}] pets?[{spell n}]（旧 API） counts{mounts pets petsTotal toys toysTotal}；登录后 60 秒内的全 0 不写 |
| `titles` | 同步；KNOWN_TITLES_UPDATE | current known[{id name}] |
| `travel` | 同步；炉石绑定、冷却、飞行地图打开 | bind hearthCD{left ready} taxi[{name x y known}] taxiMap（打开飞行地图时更新，之后沿用） |
| `exploration` | 同步；进入区域、发现新地点 | maps{[uiMapID]={name explored[fileDataID] t}} |
| `group` | 同步；GROUP_ROSTER_UPDATE | inGroup raid size role leader（不含任何成员信息） |
| `pet` | 同步（只猎人/术士）；宠物事件 | present name family level happiness loyalty |
| `auctions` | 开窗；本人上架列表更新（由拍卖行界面自己请求） | listings[{id count buyout bid timeLeft sold}] house(faction/neutral) |
| `merchants` | 开窗；MERCHANT_SHOW | npcs{[npcID]={name t items[{id price count stock extCost[{id|currency count}]}]}}（≤ 80 个 NPC） |
| `achievements` | 登录后 20 秒、战；ACHIEVEMENT_EARNED；API 不存在则不写 | earned{[id]={date(YYYY-MM-DD) n pts}} categories{[id]={name total done}} total done points |
| `position` | 仅实时模式：10 秒检查一次，换图或移动 ≥ 0.5% 时写 | mapID x y（0–100 地图百分比） zone subzone |

### 4.3 历史流（hist.<stream>.rows，环形缓冲）

每行 `{seq, t, ...}`，seq 取自 `char.seq` 自增。服务端用 `(角色, stream, install, seq)` 去重。聊天行只拿客户端的第一人称 GlobalStrings（如 `LOOT_ITEM_SELF`、`SKILL_RANK_UP`、`FACTION_STANDING_INCREASED`）转成的 Lua 模式匹配，带拾取者 GUID 的行不是本人就丢掉，关于其他玩家的行不会匹配。

| stream | 容量 | 字段 |
| --- | --- | --- |
| `session` | 200 | ev(login/reload/logout) money xp level zone played |
| `money` | 1500 | delta total ctx(loot/vendor/quest/mail/auction/trade/repair/trainer/taxi/other) zone instance |
| `loot` | 2000 | id count s q zone instance src{npc} 或 {obj}（只 via=self） via(self/pushed/created/roll) |
| `xp` | 1000 | delta level ctx(kill/quest/explore/other) zone rested（0.6 秒内的变化合并为一行） |
| `level` | 60 | level played（本次会话有 /played 答复时才有） |
| `quest` | 800 | ev(accept/complete/turnin/abandon/remove) id title level xp? money?（xp money 只在 turnin） |
| `death` | 200 | zone instance killer{npc name}；玩家致死只记 `{player=true}` |
| `instance` | 500 | ev(enter/leave) instanceID name type diff diffName maxPlayers；runKey 由服务端派生 |
| `encounter` | 500 | ev(start/end) id name diff size；end 另有 ok dur meter{dmg heal taken dps interrupts dispels}（C_DamageMeter 只查本人，脱战后读） |
| `zone` | 1000 | mapID zone subzone |
| `skillup` | 1000 | skill from to |
| `rep` | 1000 | id name delta standing value |
| `auction` | 1000 | ev(post/sold/expired/won/outbid/cancel/buy/bid) id count price name（buy/bid 由玩家自己点击的购买、出价后置钩子记录，2026-12-27 加）（系统行只有物品名，能唯一对应缓存时补 id；不记买家/卖家） |
| `craft` | 1000 | spell item count prof |

### 4.4 实时通道（可选）

`/fb live on` 后，每次快照变化、每条历史事件都写一行，在 `Logs/General.log` 里是：

```text
12/27 15:40:06.000  [N][Lua] FBR1 <session> <seq> <type> <part>/<total> <epoch> <chunk>
session = 8 位小写 hex，每次界面载入（登录或 /reload）新生成；seq = 本 session 的记录序号，从 1 开始，一条记录的各片段共用
type = s.<kind> | h.<stream> | hello | beat | bye
chunk = JSON 片段，单行 ≤ 900 字节，不切断 UTF-8；全部片段拼起来是 {"ck":"<GUID>","d":…,"i":"<install>","v":1}
```

- `s.<kind>` 的 d 是整条快照 `{t, c, d, hidden?}`，只在 c 变化时发；`h.<stream>` 的 d 是一行 `{seq, t, ...}`。每条信封都带 `i`（install），没看到 hello 也能去重。
- `hello`：`{addon schema install region portal locale build{version build interface} meta{name realm class race faction level} t}`；之后把已存的每个快照每帧一条重发一遍（General.log 每次启动会重写）。
- `beat`：每 120 秒 `{t, seq}`（seq = 当前 char.seq）。`bye`：`{t, reason(logout/reload/off)}`。
- 游戏会攒约 96 KiB 才落盘，所以有记录后补 `settings.pad` 行 `FBRP000…`（整行 4000 字节，每帧最多 5 行，登出时一次写完）。拾取、金币、任务、背包等记录后立刻补一次，两次之间至少隔 5 秒（2026-12-27 由 2 秒调大：副本里一次击杀带来的声望、金币、背包记录每条都触发一次填充）；位置、角色、光环、属性、探索、旅行快照、区域历史和心跳这类常规记录等 30 秒（2026-12-27 试运行时 General.log 约 42MB/小时，因此调整），有新的重要记录会把已安排的填充提前；`pad` 可调 0–100，默认 25。读取方忽略不以 `FBR1 ` 开头的行（同一文件里还有客户端自己的 `[N][Console]` 行）。
- JSON 编码：键排序、`"` `\` 转义、`|` 和控制字符转义成 `\u00XX`、其他 UTF-8 原样、整数用 `%.0f`、小数最多 4 位、NaN/inf → null、空表 → `[]`。
- 样本：`tests/fixtures/generated/General.log`（CRLF，两个 session，含多片段记录）。

### 4.5 运行规则

- 事件 → `schedule(kind, delay)` 合并（默认 0.5 秒）→ 每帧最多跑一个采集器，`pcall` 包裹；出错记 `snap.__errors`（最多 20 条）。采集器返回 `nil, "retry"` 时最多重试 3 次。
- 战斗中：`bags stats auras talents legacy spellbook actionbars reputation skills achievements` 推迟到 PLAYER_REGEN_ENABLED。
- 隐藏值：所有 API 读取都过 `ns.api`/`ns.call`（存在性检查 + pcall + issecretvalue → nil）；整份读不到就保留上一份快照并写 `hidden=true`。
- 变化判断：数据（去掉倒计时之类的字段后）编码成确定性字符串比较，没变就只更新 `t`，不更新 `c`、不发实时行。
- 登录顺序：hello → session 行 → RequestRaidInfo → 0.5 秒 player → 3 秒后全量同步（每帧一个采集器）→ 10 秒 questsDone → 20 秒 achievements。
- 只读：只用读取型 API 和 hooksecurefunc 被动观察（RepairAllItems、TakeTaxiNode、TakeInboxMoney、拍卖上架、放弃任务，只用来标注随后的金钱/任务行）。唯一的服务器请求是 `RequestRaidInfo`（本人副本锁定）和物品信息加载 `C_Item.RequestLoadItemDataByID`。
- 命令：`/fb`（状态）、`/fb sync`、`/fb live on|off`、`/fb pad <n>`、`/fb played`、`/fb save`（提示后 ReloadUI，让游戏立刻写盘）、`/fb debug`。国服客户端（region 5 或 portal CN；两者都读不到时看 zhCN）打开实时时先打印风险提示。
- 性能：`/fb perf` 显示每个采集器次数、平均与最慢耗时（debugprofilestop）。

## 5. 服务（L2，Bun + TypeScript）

```text
src/
  cli.ts                  入口：fb <command>
  config.ts               配置读取与默认值（JSON，路径见下）
  source/types.ts         Source 接口
  source/local.ts         本机文件系统 + 进程判断
  source/ssh.ts           经 SSH 调用远端 `fb source rpc`，JSON 行协议
  source/rpc-server.ts    `fb source rpc` 的服务端（只读、限制在 wowRoot 内）
  source/process.ts       客户端是否在运行（tasklist / ps）
  wow/layout.ts           发现 flavor 目录、账号、服务器、角色、SV 路径
  lua/sv-parser.ts        SavedVariables 解析器（不执行 Lua；支持 ["k"]=、[n]=、裸数组、-- 注释、转义、nil、科学计数法；按顶层变量名懒解析；50 MB 文件 < 2 秒）
  ingest/addon.ts         ForeverBridgeDB → 快照与事件入库
  ingest/live.ts          General.log 跟读（偏移 + 锚点 + 截断检测 + 分段重组 + 去重）
  ingest/readers/*.ts     第三方插件存档：auctionator journalator questie instancelog skillupforever
  store/db.ts             bun:sqlite，迁移与查询
  capabilities/*.ts       原子能力（每组一个文件）+ registry.ts
  server/http.ts          Bun.serve：/v1/*、/v1/events（SSE）、/mcp
  server/mcp.ts           MCP JSON-RPC（stdio 与 HTTP 共用）
  util/*.ts
```

运行时依赖只用 Bun 内置（bun:sqlite、Bun.serve、Bun.spawn、Bun.file），不引第三方包；开发依赖仅 typescript 与 @types/bun。

### 5.1 Source 接口

```ts
interface Source {
  id: string; kind: "local" | "ssh";
  hello(): Promise<{ os: string; version: string; wowRoot: string; flavors: string[] }>;
  gameRunning(): Promise<{ running: boolean; names: string[]; checkedAt: number; error?: string }>;
  list(rel: string): Promise<{ name: string; dir: boolean; size: number; mtimeMs: number }[]>;
  stat(rel: string): Promise<{ size: number; mtimeMs: number } | null>;
  read(rel: string, offset?: number, length?: number): Promise<Uint8Array>;
  close(): Promise<void>;
}
```

路径全部相对 wowRoot，用 `/` 分隔；rpc 服务端拒绝 `..`、绝对路径和符号链接逃逸。SSH 协议：`ssh <host> <remoteBinary> source rpc --root <wowRoot>`，stdin/stdout 每行一个 JSON：请求 `{id, op, args}`，响应 `{id, ok, result | error}`，二进制内容 base64，单次读取上限 8 MiB。连接空闲 60 秒自动关闭（离线模式下用完即关）。`fb remote install <host>` 用 scp 把对应平台的二进制放到远端（Windows 默认 `%LOCALAPPDATA%\ForeverBridge\fb.exe`）。

### 5.2 配置

路径：`$FB_CONFIG`，否则 `~/.config/forever-bridge/config.json`（Windows `%APPDATA%\ForeverBridge\config.json`）。数据目录默认同级 `data/`，数据库 `fb.sqlite`。

```json
{
  "sources": [{
    "id": "gamepc", "kind": "ssh", "host": "gamepc",
    "remoteBinary": "C:/Users/YOU/AppData/Local/ForeverBridge/fb.exe",
    "wowRoot": "D:/Games/World of Warcraft", "flavor": "_forever_",
    "capture": "offline", "offlineWatch": false
  }],
  "http": { "host": "127.0.0.1", "port": 47321, "token": null },
  "privacy": { "stripOtherPlayers": true }
}
```

### 5.3 存储（SQLite）

| 表 | 内容 |
| --- | --- |
| `sources` | id kind 最近 hello、最近 gameRunning 结果与时间 |
| `files` | source path size mtime sha256 最近读取时间（判断是否需要重读） |
| `characters` | key(GUID) source account realmDir name realm class race faction level region firstSeen lastSeen |
| `snapshots` | char kind capturedAt changedAt origin(saved/live) savedAt ingestedAt json；每 (char,kind) 一行当前值 |
| `snapshot_versions` | 同上，每次 changedAt 变化追加一行，每 (char,kind) 保留最近 50 份 |
| `events` | char stream install seq t json origin；唯一键 (char,stream,install,seq)；永久保留（可 `fb prune`） |
| `items` / `spells` | 来自插件缓存的静态信息 |
| `third_party` | source addon key capturedAt json（第三方读取结果） |
| `live_cursor` | source file offset anchor inode session |

合并规则：同一 (char,kind)，采集时间新者胜；时间相同 live 胜于 saved。事件按唯一键去重。

### 5.4 实时跟读

每秒 `stat` General.log`。游标保存偏移、偏移前 256 字节锚点和文件开头 64 字节。文件开头变化或文件变短 → 视为客户端重启，从头读；开头已知后不再因锚点变化重置，因为客户端在同一轮运行中可能补写重载留下的空洞。Windows 客户端会把日志预分配为固定大小并用 NUL 填充，未写区域只等待，只有 NUL 后存在文字时才按空洞跳过。只处理完整行（以 `\n` 结尾）；识别 `FBR1` 前缀（容忍客户端加的 `[N][Lua] ` 之类前缀）；按 (session,seq) 收齐分段后拼接解析；分段 60 秒未齐丢弃；同 (session,seq) 只处理一次。

## 6. 原子能力（L2 对外）

### 6.1 统一返回信封

```json
{
  "ok": true, "capability": "inventory.bags", "version": 1,
  "character": { "key": "Player-…", "name": "…", "realm": "…" },
  "asOf": "2026-12-27T07:30:00Z", "ageSeconds": 1820,
  "freshness": "live | saved | stale | missing",
  "sources": [{ "id": "addon:bags", "capturedAt": "…", "origin": "saved" }],
  "game": { "running": false, "checkedAt": "…", "capture": "offline" },
  "data": { … },
  "unknown": [{ "field": "bank", "why": "还没打开过银行" }],
  "page": { "offset": 0, "limit": 100, "next": 100, "total": 230 }
}
```

错误：`{ ok:false, error:{ code, message } }`，code ∈ `no_character` `no_data` `bad_params` `source_unavailable` `game_running`（只在显式 sync 时）。时间输出 ISO UTC；金额铜币，同时给 `gold` 文字（如 `12g 34s 5c`）。名称用游戏语言（如简体中文）。单次结果 ≤ 256 KiB，列表分页。

### 6.2 能力清单

通用参数：`char`（GUID、`名字` 或 `名字-服务器`；省略 = 最近登录的角色），`source`。

| 组 | 能力 | 说明 |
| --- | --- | --- |
| system | `system.status` `system.sync` `system.capabilities` `system.characters` `system.freshness` | 源状态、客户端是否运行、各数据最后采集时间、触发同步、能力目录 |
| character | `character.profile` `character.stats` `character.talents` `character.legacy` `character.spellbook` `character.actionbars` `character.auras` `character.reputation` `character.currencies` `character.skills` `character.titles` `character.pvp` `character.collections` `character.achievements` `character.played` `character.group` `character.pet` | 各快照的规范化视图 |
| inventory | `inventory.equipment` `inventory.bags` `inventory.bank` `inventory.mail` `inventory.guildbank` `inventory.all`（合并计数） `inventory.search`（按 ID/名称跨角色跨容器） `inventory.wealth`（全部角色金币） | |
| quests | `quests.log` `quests.completed`（含 `has(id)` 查询） `quests.history` | |
| professions | `professions.list` `professions.recipes` `professions.reagents`（某配方材料与现有库存对照） `professions.history` | |
| instances | `instances.lockouts` `instances.runs`（进出副本配对成一次次运行） `instances.encounters` | |
| economy | `economy.money` `economy.loot` `economy.auctions` `economy.auctionHistory` `economy.prices`（Auctionator） `economy.sales`（Journalator） `economy.merchants` | |
| activity | `activity.sessions` `activity.rates`（按会话/区域/等级的每小时经验与金币） `activity.deaths` `activity.zones` `activity.skillups` `activity.reputationGains` `activity.timeline`（多流合并时间线） | |
| world | `world.position` `world.exploration` `world.travel` | |
| items | `items.info` `items.search` `spells.info` | 来自插件缓存 |
| thirdparty | `thirdparty.questie` `thirdparty.instanceLog` `thirdparty.skillup` `thirdparty.list` | 第三方插件存档的规范化视图 |
| raw | `raw.snapshot` `raw.events` `raw.versions`（快照历史与差异） | 兜底 |

### 6.3 接口映射

- CLI：`fb get <能力> [--char X] [--json] [key=value …]`，默认人类可读，`--json` 输出信封；`fb sync`、`fb status`、`fb serve`、`fb mcp`、`fb source rpc`、`fb remote install`、`fb doctor`。
- HTTP：`GET /v1/<能力>?char=…&…`；`POST /v1/<能力>` 收 JSON；`GET /v1/events`（SSE，实时新事件与快照变化）；令牌用 `Authorization: Bearer`，绑定非回环地址时强制要求。
- MCP：stdio（`fb mcp`）与 HTTP（`POST /mcp`，JSON 响应）。工具按组：`fb_system` `fb_character` `fb_inventory` `fb_quests` `fb_professions` `fb_instances` `fb_economy` `fb_activity` `fb_world` `fb_items` `fb_thirdparty` `fb_raw`，参数 `{ view, char?, ...}`；`view` 枚举该组能力。配置 `mcp.tools: "flat"` 时每个能力一个工具。

## 7. 第三方插件存档

只读、只取本人数据；遇到其他玩家名字一律去掉。

| 插件 | 文件 | 取什么 |
| --- | --- | --- |
| Auctionator | 账号 SV `AUCTIONATOR_PRICE_DATABASE` 等 | 每个物品最低价与日期（区分阵营/中立拍卖行） |
| Journalator | 账号 SV | 本人买卖、上架、过期记录；不保留对方名字 |
| Questie | 账号与角色 SV | 已完成任务、当前追踪 |
| InstanceLog（旧名 LainInstanceLog） | 账号 SV | 进本记录、名额规则 |
| SkillUpForever | 账号 SV | 专业配方与来源 |

读取器各自写单元测试。仓库内的测试使用合成样本；如需用真实样本验证，请放在 Git 忽略目录中，不要提交。

## 8. 测试与验收

- 插件：`tests/lua/harness.lua` 模拟 WoW API（luajit 运行），覆盖每个采集器、合并调度、战斗推迟、隐藏值、JSON 编码、实时分段；luajit 语法检查全部文件。
- 服务：`bun test`。SV 解析器（含真实样本、边界：转义、nil 空洞、超大文件性能）、入库去重与合并、实时跟读（截断、半行、乱序分段）、每个能力的信封、HTTP 与 MCP 协议、rpc 路径限制。
- 端到端：用插件 harness 生成的 SV 文件和日志 → 服务读取 → 全部能力返回 ok。
- 实机：插件放到游戏目录，登录一次并 /reload、退出；离线同步读到真实数据并记录结果。实时通道需使用者自愿测试；真实样本不要提交到仓库。
