// Human-readable rendering of envelopes for `fb get` and friends: compact tables and lines, Chinese labels.
import type { Envelope, ErrorEnvelope } from "../core/types.ts";

const LABELS: Record<string, string> = {
  name: "名称", id: "ID", count: "数量", total: "合计", level: "等级", zone: "区域", subzone: "子区域", money: "金币", t: "时间",
  quality: "品质", realm: "服务器", class: "职业", className: "职业", race: "种族", faction: "阵营", lastSeen: "最近登录",
  title: "标题", start: "开始", end: "结束", durationSeconds: "时长", seconds: "时长", xp: "经验", income: "收入", net: "净收入",
  xpPerHour: "经验/小时", incomePerHour: "收入/小时", netPerHour: "净收入/小时", lowConfidence: "低可信", summary: "摘要", stream: "流",
  kind: "类型", ev: "事件", delta: "变化", ctx: "来源", min: "最低价", house: "拍卖行", ageDays: "天前", rank: "等级", max: "上限",
  slot: "槽位", slotName: "部位", key: "键", source: "数据源", freshness: "新鲜度", capturedAt: "采集时间", changedAt: "变化时间",
  need: "需要", have: "现有", missing: "缺口", perCraft: "每次", complete: "已完成", group: "分组", instance: "副本", diffName: "难度",
  kills: "击杀", deaths: "死亡", endedBy: "结束方式", lootCount: "掉落数", has: "已完成/拥有", standingText: "声望等级", value: "数值",
};

/** Display width: CJK and full-width characters take two columns. */
export function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    w += (c >= 0x1100 && (c <= 0x115f || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xfe30 && c <= 0xfe4f) || (c >= 0xff00 && c <= 0xff60) || (c >= 0xffe0 && c <= 0xffe6) || c >= 0x20000)) ? 2 : 1;
  }
  return w;
}

function pad(s: string, width: number): string {
  return s + " ".repeat(Math.max(0, width - displayWidth(s)));
}

function truncate(s: string, max: number): string {
  if (displayWidth(s) <= max) return s;
  let out = "";
  for (const ch of s) { if (displayWidth(out + ch) > max - 1) break; out += ch; }
  return out + "…";
}

function isMoney(v: unknown): v is { copper: number; gold: string } {
  return typeof v === "object" && v !== null && typeof (v as { gold?: unknown }).gold === "string" && typeof (v as { copper?: unknown }).copper === "number";
}

export function scalarText(v: unknown, key = ""): string | null {
  if (v === null || v === undefined) return "-";
  if (isMoney(v)) return v.gold;
  if (typeof v === "boolean") return v ? "是" : "否";
  if (typeof v === "number" && (key === "durationSeconds" || key === "seconds")) return durationShort(v);
  if (typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(v)) return localTime(v);
  if (typeof v === "string" || typeof v === "number") return String(v);
  return null;
}

export function durationShort(s: number): string {
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h > 0 ? `${h}小时${m}分` : m > 0 ? `${m}分` : `${Math.round(s)}秒`;
}

function localTime(isoText: string): string {
  const d = new Date(isoText);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function label(k: string): string {
  return LABELS[k] ?? k;
}

/** Render a list of objects as a table of its scalar columns (max 9 columns). */
export function table(rows: Record<string, unknown>[], indent = ""): string[] {
  if (rows.length === 0) return [`${indent}（无）`];
  const cols: string[] = [];
  for (const r of rows.slice(0, 50)) {
    for (const [k, v] of Object.entries(r)) {
      if (cols.includes(k) || v === undefined) continue;
      if (scalarText(v, k) !== null) cols.push(k);
    }
  }
  const shown = cols.slice(0, 9);
  const cells = rows.map((r) => shown.map((k) => truncate(scalarText(r[k], k) ?? "…", 28)));
  const heads = shown.map(label);
  const widths = shown.map((_, i) => Math.max(displayWidth(heads[i]!), ...cells.map((c) => displayWidth(c[i]!))));
  const line = (vals: string[]) => indent + vals.map((v, i) => pad(v, widths[i]!)).join("  ").trimEnd();
  return [line(heads), indent + widths.map((w) => "-".repeat(w)).join("  "), ...cells.map(line)];
}

function isRowList(v: unknown): v is Record<string, unknown>[] {
  return Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === "object" && x !== null && !Array.isArray(x) && !isMoney(x));
}

export function renderValue(v: unknown, indent = "", depth = 0): string[] {
  const s = scalarText(v);
  if (s !== null) return [indent + s];
  if (Array.isArray(v)) {
    if (v.length === 0) return [`${indent}（无）`];
    if (isRowList(v)) return table(v, indent);
    return [indent + v.map((x) => scalarText(x) ?? JSON.stringify(x)).join(", ")];
  }
  const obj = v as Record<string, unknown>;
  const lines: string[] = [];
  for (const [k, val] of Object.entries(obj)) {
    if (val === undefined) continue;
    const sv = scalarText(val, k);
    if (sv !== null) { lines.push(`${indent}${label(k)}: ${sv}`); continue; }
    if (depth >= 3) { lines.push(`${indent}${label(k)}: ${truncate(JSON.stringify(val), 100)}`); continue; }
    if (Array.isArray(val) && !isRowList(val)) { lines.push(`${indent}${label(k)}: ${renderValue(val)[0]!.trim()}`); continue; }
    lines.push(`${indent}${label(k)}:`);
    lines.push(...renderValue(val, indent + "  ", depth + 1));
  }
  return lines.length ? lines : [`${indent}（空）`];
}

const FRESHNESS_ZH = { live: "实时", saved: "已保存", stale: "过旧", missing: "缺失" } as const;

export function renderEnvelope(env: Envelope | ErrorEnvelope): string {
  if (!env.ok) return `错误 [${env.error.code}] ${env.capability}: ${env.error.message}`;
  const head: string[] = [env.capability];
  if (env.character) head.push(`${env.character.name}${env.character.realm ? "-" + env.character.realm : ""}`);
  const age = env.ageSeconds === null ? "" : `，${durationShort(env.ageSeconds)}前`;
  // Service-side answers (status, catalog, sync report) are not game data: label them as such.
  const derivedOnly = env.sources.length > 0 && env.sources.every((s) => s.origin === "derived");
  if (derivedOnly) head.push(`服务状态${env.asOf ? `（${localTime(env.asOf)}）` : ""}`);
  else head.push(`数据${FRESHNESS_ZH[env.freshness]}${env.asOf ? `（${localTime(env.asOf)}${age}）` : ""}`);
  if (env.game.running !== null) {
    const reading = env.game.capture === "live" ? "运行中（实时采集）" : "运行中（离线模式，未读取新文件）";
    head.push(`游戏${env.game.running ? reading : "未运行"}`);
  }
  const lines = [head.join(" · "), "", ...renderValue(env.data)];
  if (env.page) {
    const { offset, limit, total, next } = env.page;
    const shownEnd = Math.min(offset + limit, total);
    lines.push("", `第 ${total === 0 ? 0 : offset + 1}–${shownEnd} 条，共 ${total} 条${next !== null ? `；下一页 offset=${next}` : ""}`);
  }
  if (env.unknown.length) {
    lines.push("", "缺失：");
    for (const u of env.unknown) lines.push(`  ${u.field}：${u.why}`);
  }
  return lines.join("\n");
}
