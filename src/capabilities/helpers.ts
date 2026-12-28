// Shared helpers for capability handlers: snapshot access, item names, time params, event paging.
import type { CharacterRow, EventRow, ItemInfo, SnapshotRow, StoreReader } from "../core/types.ts";
import { CapError, DEFAULT_LIMIT, iso, pageInfo, type Page, type SourceRef, type UnknownField } from "./envelope.ts";
import type { CapContext, CapResult, Params } from "./registry.ts";
import type { ParamSpecs } from "./schema.ts";

export type Obj = Record<string, unknown>;

export function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
export function arr(v: unknown): unknown[] {
  if (Array.isArray(v)) return v;
  // SavedVariables arrays with nil holes can arrive as objects keyed "1","2",...
  if (isObj(v)) {
    const keys = Object.keys(v);
    if (keys.length && keys.every((k) => /^\d+$/.test(k))) return keys.map(Number).sort((a, b) => a - b).map((k) => v[String(k)]);
  }
  return [];
}
export function objs(v: unknown): Obj[] {
  return arr(v).filter(isObj);
}
export function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
export function str(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

export function snapRef(row: SnapshotRow): SourceRef {
  return { id: `addon:${row.kind}`, capturedAt: row.capturedAt, origin: row.origin };
}

export function requireChar(ctx: CapContext): CharacterRow {
  if (!ctx.char) throw new CapError("no_character", "需要角色 / character required");
  return ctx.char;
}

/** Why a snapshot kind may be missing, shown in unknown[]. */
const MISSING_WHY: Record<string, string> = {
  player: "还没有该角色的基础快照：登录后 /reload 或退出游戏，再执行 fb sync",
  played: "还没有游戏时间：在游戏里执行 /fb played",
  bank: "还没打开过银行",
  mail: "还没打开过邮箱",
  guildbank: "还没打开过公会银行（或未加入公会）",
  auctions: "还没打开过拍卖行",
  merchants: "还没打开过商人",
  position: "位置只在实时模式（/fb live on 且 capture=live）采集",
  collections: "收藏 API 在该客户端不存在，或还没采集",
  achievements: "成就 API 在该客户端不存在，或还没扫描（登录后自动扫描一次）",
  pet: "没有宠物数据（只有猎人/术士采集）",
  lockouts: "还没有副本锁定数据（登录时请求）",
  legacy: "还没有传承数据",
  travel: "还没有炉石/飞行点数据",
};

export function missingWhy(kind: string): string {
  if (kind.startsWith("prof.")) return "还没打开过该专业窗口";
  return MISSING_WHY[kind] ?? "插件还没有采集到这项数据：登录后 /reload 或退出游戏，再执行 fb sync";
}

export interface SnapRead { row: SnapshotRow | null; data: Obj | null; ref: SourceRef | null }

export function readSnap(ctx: CapContext, kind: string): SnapRead {
  const row = ctx.store.snapshot(requireChar(ctx).key, kind);
  if (!row) return { row: null, data: null, ref: null };
  return { row, data: isObj(row.data) ? row.data : null, ref: snapRef(row) };
}

/** Standard result for a snapshot that does not exist. */
export function missingResult(kind: string, field = kind): CapResult {
  return { data: null, sources: [], unknown: [{ field, why: missingWhy(kind) }], freshness: "missing", asOf: null };
}

/** Record fields that are absent or null (the addon writes nil for unknown values). */
export function noteMissing(data: Obj, fields: string[], unknown: UnknownField[], prefix = "", why = "插件未采集到（游戏隐藏、API 不存在或尚未触发）"): void {
  for (const f of fields) {
    if (data[f] === undefined || data[f] === null) unknown.push({ field: prefix + f, why });
  }
}

export function hiddenNote(data: Obj, kind: string, unknown: UnknownField[]): void {
  if (data.hidden === true) unknown.push({ field: kind, why: "游戏隐藏了部分值，这是上一份可读快照" });
}

export interface ItemNames { name: string | null; quality: number | null }

/** Look up names in the item cache, falling back to name/quality fields stored in the row itself. */
export function itemLookup(store: StoreReader, ids: Iterable<number>): Map<number, ItemInfo> {
  const uniq = [...new Set([...ids].filter((n) => Number.isInteger(n)))];
  return uniq.length ? store.items(uniq) : new Map();
}

export function itemName(cache: Map<number, ItemInfo>, id: number | null, row?: Obj): ItemNames {
  const info = id === null ? undefined : cache.get(id);
  return {
    name: info?.name ?? str(row?.n) ?? null,
    quality: info?.quality ?? num(row?.q) ?? null,
  };
}

/** Parse since/until: epoch seconds, ISO date/time, or relative "30m" "12h" "7d" before now. */
export function parseTime(value: unknown, now: number, name: string): number | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value === "number") return value;
  const s = String(value).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const rel = /^(\d+)\s*([smhdw])$/i.exec(s);
  if (rel) {
    const unit = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 }[rel[2]!.toLowerCase() as "s"];
    return now - Number(rel[1]) * unit;
  }
  const ms = Date.parse(s);
  if (Number.isNaN(ms)) throw new CapError("bad_params", `参数 ${name} 不是有效时间（epoch 秒、ISO 或 7d/12h/30m）/ invalid time`);
  return Math.floor(ms / 1000);
}

export const TIME_PARAMS: ParamSpecs = {
  since: { type: "string", description: "起始时间：epoch 秒、ISO 或相对（7d、12h、30m）/ start time" },
  until: { type: "string", description: "结束时间，格式同 since / end time" },
};
export const ORDER_PARAM: ParamSpecs = {
  order: { type: "string", enum: ["desc", "asc"], default: "desc", description: "按时间排序 / time order" },
};

export function timeRange(ctx: CapContext, p: Params): { since?: number; until?: number } {
  return { since: parseTime(p.since, ctx.now, "since"), until: parseTime(p.until, ctx.now, "until") };
}

/** Fetch every row of the given streams in range (ascending). Used by derived views that must see all rows. */
export function allEvents(ctx: CapContext, stream: string | string[] | undefined, since?: number, until?: number): EventRow[] {
  const char = requireChar(ctx).key;
  const rows: EventRow[] = [];
  const chunk = 5000;
  for (let offset = 0; ; offset += chunk) {
    const r = ctx.store.events({ char, stream, since, until, order: "asc", limit: chunk, offset });
    rows.push(...r.rows);
    if (r.rows.length < chunk || rows.length >= r.total) break;
  }
  return rows;
}

export function eventBase(e: EventRow): Obj {
  return { t: iso(e.t), seq: e.seq, origin: e.origin };
}

/** Source ref for event-derived results: newest event time of the queried streams. */
export function streamRef(ctx: CapContext, streams: string[]): SourceRef[] {
  const info = ctx.store.streams(requireChar(ctx).key).filter((s) => streams.includes(s.stream));
  const refs: SourceRef[] = info.map((s) => ({ id: `events:${s.stream}`, capturedAt: s.last, origin: "saved" as const }));
  const player = ctx.store.snapshot(requireChar(ctx).key, "player");
  if (player) refs.push(snapRef(player));
  return refs;
}

export interface PagedEvents { rows: EventRow[]; page: Page }

export function pagedEvents(ctx: CapContext, stream: string | string[], p: Params): PagedEvents {
  const { since, until } = timeRange(ctx, p);
  const limit = (p.limit as number | undefined) ?? DEFAULT_LIMIT;
  const offset = (p.offset as number | undefined) ?? 0;
  const order = (p.order as "asc" | "desc" | undefined) ?? "desc";
  const r = ctx.store.events({ char: requireChar(ctx).key, stream, since, until, order, limit, offset });
  return { rows: r.rows, page: pageInfo(offset, limit, r.total) };
}

/** Events filtered in memory (filters the store cannot express); paginated after filtering. */
export function filteredEvents(ctx: CapContext, stream: string | string[], p: Params, keep: (e: EventRow) => boolean): PagedEvents {
  const { since, until } = timeRange(ctx, p);
  let rows = allEvents(ctx, stream, since, until).filter(keep);
  if (((p.order as string | undefined) ?? "desc") === "desc") rows = rows.reverse();
  const limit = (p.limit as number | undefined) ?? DEFAULT_LIMIT;
  const offset = (p.offset as number | undefined) ?? 0;
  return { rows: rows.slice(offset, offset + limit), page: pageInfo(offset, limit, rows.length) };
}

export function includesText(hay: unknown, needle: string | undefined): boolean {
  if (!needle) return true;
  return typeof hay === "string" && hay.toLowerCase().includes(needle.toLowerCase());
}
