# 使用说明

## 部署形态

- **单机**：服务和插件都在游戏电脑上，source 用 `local`。
- **双机（推荐）**：游戏电脑只放插件和一个不常驻的 `fb` 二进制；服务跑在另一台电脑上，通过 SSH 按需启动远端 `fb source rpc`。

配置默认路径：

| 系统 | 配置文件 |
| --- | --- |
| macOS / Linux | `~/.config/forever-bridge/config.json` |
| Windows | `%APPDATA%\ForeverBridge\config.json` |

可用 `FB_CONFIG` 覆盖；数据库默认放在配置目录的 `data/fb.sqlite`。

## 配置示例

```json
{
  "sources": [{
    "id": "gamepc",
    "kind": "ssh",
    "host": "gamepc",
    "remoteBinary": "C:/Users/YOU/AppData/Local/ForeverBridge/fb.exe",
    "wowRoot": "D:/Games/World of Warcraft",
    "flavor": "_forever_",
    "capture": "offline",
    "offlineWatch": false
  }],
  "http": { "host": "127.0.0.1", "port": 47321, "token": null }
}
```

同一局域网内的多台机器可用 SSH config 管理别名；不要把账号密码写进配置。Windows 远端默认 shell 为 PowerShell 时，`fb remote install` 会生成对应的启动命令。

## 命令

```bash
bun src/cli.ts doctor                 # 检查配置、SSH、客户端状态、存档与插件
bun src/cli.ts sync                   # 同步；游戏运行时不读
bun src/cli.ts list                   # 全部能力
bun src/cli.ts get inventory.bags     # 调用一个能力；--json 输出完整信封
bun src/cli.ts serve                  # HTTP 127.0.0.1:47321：/v1/<能力>、/v1/events、/mcp
bun src/cli.ts mcp                    # MCP stdio
```

游戏内：`/fb` 状态；`/fb sync` 重新采集；`/fb save` 重载界面让游戏立刻写盘；`/fb played`；`/fb live on|off`（默认关）；`/fb perf`。

## 构建远端二进制

```bash
bun run build -- --targets windows-x64   # 产物在 dist/
bun src/cli.ts remote install gamepc --dry-run
bun src/cli.ts remote install gamepc
```

不带 `--targets` 时按当前平台构建。远端程序只在查询时由 SSH 拉起，不需要常驻。

## 测试

```bash
bun test                       # 全部 TypeScript 测试
bun run test:lua               # 插件语法 + 模拟 WoW 环境
bun run typecheck              # TypeScript 类型检查
```

Lua 测试会用 luajit 运行；找不到时设置 `LUAJIT` 环境变量。`tests/fixtures/` 下的存档和日志都是合成数据。

## 排错

- `doctor` 显示 `gameRunning: true`：离线模式不会读取，关闭客户端后再同步；未知状态同样保守处理。
- SSH 连接失败：先在终端确认 `ssh <host>` 能非交互登录，服务使用 `BatchMode`，不会等待密码输入。
- 实时没有数据：确认两端都开了实时，并查看 `system.status` 中的 `live` 状态和 `warnings`。
