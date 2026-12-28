// `fb doctor`: check config, source reachability, game state, saved files and addon installation.
// Follows the offline rule: while the game is running (or unknown) no game file is listed or read.
import { existsSync } from "node:fs";
import type { Config, Source, SourceConfig } from "../core/types.ts";
import { collectSvFiles } from "../ingest/saved.ts";
import { isLoopback } from "../server/http.ts";
import { createSource } from "../source/factory.ts";
import { addonTocPath, discoverLayout } from "../wow/layout.ts";

export type Level = "ok" | "warn" | "fail";
export interface Check { level: Level; what: string; detail?: string }

const MARK: Record<Level, string> = { ok: "✓", warn: "!", fail: "✗" };

export function formatChecks(checks: Check[]): string {
  return checks.map((c) => `${MARK[c.level]} ${c.what}${c.detail ? `：${c.detail}` : ""}`).join("\n");
}

export async function checkSource(cfg: SourceConfig, make: (c: SourceConfig) => Source = createSource): Promise<Check[]> {
  const out: Check[] = [];
  const label = `数据源 ${cfg.id}（${cfg.kind}${cfg.host ? " " + cfg.host : ""}，${cfg.capture}）`;
  const source = make(cfg);
  try {
    const hello = await source.hello();
    out.push({ level: "ok", what: `${label} 可连接`, detail: `${hello.os}，fb ${hello.version}，${hello.wowRoot}` });
    if (!hello.flavors.includes(cfg.flavor)) {
      out.push({ level: "fail", what: `游戏目录下没有 ${cfg.flavor}`, detail: `找到：${hello.flavors.join(", ") || "无"}` });
      return out;
    }
    const game = await source.gameRunning();
    if (game.error) out.push({ level: "warn", what: "无法判断客户端是否在运行，按“在运行”处理", detail: game.error });
    if (game.running) {
      out.push({ level: "warn", what: "游戏客户端在运行", detail: `${game.names.join(", ") || "未知"}；按离线规则不读取任何游戏文件，跳过存档和插件检查` });
      return out;
    }
    out.push({ level: "ok", what: "游戏客户端未运行" });
    const toc = await source.stat(addonTocPath(cfg.flavor, "ForeverBridge"));
    out.push(toc
      ? { level: "ok", what: "ForeverBridge 插件已安装" }
      : { level: "fail", what: "ForeverBridge 插件未安装", detail: `应在 ${addonTocPath(cfg.flavor, "ForeverBridge")}` });
    const layout = await discoverLayout(source, cfg.flavor, cfg.account);
    if (layout.accounts.length === 0) {
      out.push({ level: "fail", what: "没有找到 WTF/Account 下的账号目录", detail: "至少登录一次游戏" });
      return out;
    }
    const files = await collectSvFiles(source, layout);
    for (const acct of layout.accounts) {
      const own = files.filter((f) => f.account === acct.name);
      const addon = own.find((f) => f.reader === null && !f.char);
      out.push(addon
        ? { level: "ok", what: `账号 ${acct.name}：找到 ForeverBridge 存档`, detail: `${(addon.size / 1024).toFixed(0)} KiB，${new Date(addon.mtimeMs).toISOString()}` }
        : { level: "warn", what: `账号 ${acct.name}：还没有 ForeverBridge 存档`, detail: "登录角色后 /reload 或正常退出游戏" });
      const third = [...new Set(own.filter((f) => f.reader).map((f) => f.reader!.addon))];
      if (third.length) out.push({ level: "ok", what: `账号 ${acct.name}：第三方存档`, detail: third.join(", ") });
      out.push({ level: "ok", what: `账号 ${acct.name}：角色目录 ${acct.chars.length} 个` });
    }
  } catch (e) {
    out.push({ level: "fail", what: `${label} 不可用`, detail: (e as Error).message });
  } finally {
    await source.close().catch(() => undefined);
  }
  return out;
}

export async function runDoctor(configPath: string, load: () => Config, make?: (c: SourceConfig) => Source): Promise<Check[]> {
  const checks: Check[] = [];
  let config: Config;
  try {
    config = load();
  } catch (e) {
    return [{ level: "fail", what: `配置 ${configPath} 无效`, detail: (e as Error).message }];
  }
  checks.push(existsSync(configPath)
    ? { level: "ok", what: `配置 ${configPath}`, detail: `${config.sources.length} 个数据源，数据目录 ${config.dataDir}` }
    : { level: "warn", what: `配置 ${configPath} 不存在，使用默认值`, detail: "运行 fb config init 生成" });
  if (config.sources.length === 0) checks.push({ level: "fail", what: "没有配置数据源", detail: "在配置的 sources 里添加一个 local 或 ssh 源" });
  if (!isLoopback(config.http.host) && !config.http.token) {
    checks.push({ level: "fail", what: `http.host=${config.http.host} 不是回环地址但没有令牌`, detail: "fb serve 会拒绝启动" });
  }
  for (const s of config.sources) checks.push(...(await checkSource(s, make)));
  return checks;
}
