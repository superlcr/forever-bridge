# Forever Bridge

把本人 **魔兽世界：无限** 角色数据变成程序和 AI 可以调用的原子能力：游戏内 Lua 插件负责采集，Bun + TypeScript 服务负责只读解析、SQLite 存储，并通过 CLI、HTTP 和 MCP 暴露。项目不实现 AI 加工层。

> 本项目与 Blizzard Entertainment、NetEase 无关。只读取本人角色数据；插件不自动操作游戏。国服客户端开启实时模式可能违反用户协议，请先阅读[安全边界](#安全边界)。

## 特性

- **游戏插件**：31 类角色快照、14 条历史流；零自动操作；只使用读取 API 和被动 hook。离线默认只写自己的 SavedVariables。
- **数据服务**：支持本机目录或 SSH 远程只读源；解析 SavedVariables、入库去重；SQLite 迁移；67 个原子能力。
- **实时模式（可选）**：通过 `General.log` 中的 FBR1 行增量同步；默认关闭，需在插件和服务端同时显式开启。
- **接口**：`fb get` CLI、HTTP `/v1/*`、SSE `/v1/events`、MCP stdio 与 HTTP `/mcp`。
- **第三方存档只读**：Auctionator、Journalator、Questie、InstanceLog、SkillUpForever；其他玩家名字不保留。
- **测试**：Bun 单元/集成测试 + Lua 5.1 语法检查和模拟 WoW harness，无需启动游戏。

## 架构

```text
L1 游戏层    Lua 插件 → SavedVariables（离线）/ Logs/General.log（实时，可选）
L2 数据层    fb source → 解析、SQLite、原子能力 → CLI / HTTP / MCP
L3 AI 层     不实现；通过 HTTP 或 MCP 调用 L2
```

同一份代码既可以跑在游戏电脑上，也可以把服务放在另一台机器上，经 SSH 按需读取游戏目录。详见 [docs/design.md](docs/design.md)。

## 快速开始

需要 [Bun](https://bun.sh) 1.2+；跑 Lua 测试还需要 `luajit`。可用 `LUAJIT=/path/to/luajit` 指定解释器。

```bash
git clone https://github.com/superlcr/forever-bridge.git
cd forever-bridge
bun install
bun test                 # TypeScript 测试
bun run test:lua         # Lua 语法与模拟环境测试
bun run typecheck
```

## 安装游戏插件

把 `addon/ForeverBridge/` 复制到无限服客户端的 `Interface/AddOns/` 下，确认目录结构为：

```text
Interface/AddOns/ForeverBridge/ForeverBridge.toc
```

登录后输入 `/fb` 查看状态。插件默认离线，只在玩家登录、`/reload` 或 `/fb save` 时由游戏写出 SavedVariables。常用命令：`,

```text
/fb              状态
/fb sync         重新采集
/fb save         重载界面，让游戏尽快写盘
/fb live on|off  实时通道开关（默认 off）
/fb played       请求 /played
/fb perf         采集器耗时
```

## 配置与使用

配置默认读取 `~/.config/forever-bridge/config.json`（Windows 为 `%APPDATA%\ForeverBridge\config.json`），也可用 `FB_CONFIG` 指定。数据默认保存在配置目录下的 `data/fb.sqlite`。完整配置说明见 [docs/usage.md](docs/usage.md)。

本机示例：

```json
{
  "sources": [{
    "id": "local",
    "kind": "local",
    "wowRoot": "D:/Games/World of Warcraft",
    "flavor": "_forever_",
    "capture": "offline"
  }]
}
```

另一台电脑通过 SSH 读取时，把 `kind` 改为 `ssh`，并配置 `host`、`remoteBinary` 和 `wowRoot`。远端只运行只读的 `fb source rpc`。

```bash
bun src/cli.ts doctor              # 检查配置、连接、客户端状态和存档
bun src/cli.ts sync                # 同步；客户端运行时默认不读取
bun src/cli.ts list                # 列出全部能力
bun src/cli.ts get inventory.bags  # 调用一个能力
bun src/cli.ts serve               # HTTP 127.0.0.1:47321
bun src/cli.ts mcp                 # MCP stdio
```

## 实时模式

实时模式需要两端同时打开：游戏内 `/fb live on`，并在配置的 source 上设置 `"capture": "live"`。它每秒读取新增日志，延迟通常为数秒。服务只监听回环地址；不要把无令牌的 HTTP 端口暴露到公网。

## 安全边界

- 只采集本人角色，不记录队友、公会成员、聊天对象或交易对象；不读游戏内存、不注入、不模拟按键、不自动操作。
- 离线模式下，发现游戏客户端正在运行就不读取任何游戏文件；无法判断时也按“运行中”处理。
- 服务默认只监听 `127.0.0.1`，没有云端组件，不会主动上传数据。
- 实时通道是把插件记录写入客户端日志，国服客户端可能因此触发处罚。是否开启由使用者自行评估和决定，默认关闭。

## 目录结构

```text
addon/ForeverBridge/   Lua 插件
src/                   Bun/TypeScript 服务
tests/                 服务测试、Lua harness、合成测试存档
scripts/               构建、Lua 检查、巡检脚本
docs/                  设计规格与使用说明
```

## 参与开发

请先阅读 [docs/design.md](docs/design.md)。提交前运行 `bun test`、`bun run test:lua` 和 `bun run typecheck`。测试数据是合成样本，不包含真实玩家数据。

## License

[MIT](LICENSE)
