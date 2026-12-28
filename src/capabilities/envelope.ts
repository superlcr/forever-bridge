// Envelope rules from design.md 6.1: freshness, game status, money and time formatting, pagination, size cap.
import type { Capture, CharacterRow, Envelope, ErrorCode, ErrorEnvelope, Freshness, Origin, SourceState } from "../core/types.ts";

export const LIVE_MAX_AGE_SECONDS = 120;
export const STALE_AFTER_SECONDS = 24 * 3600;
export const DEFAULT_LIMIT = 100;
export const MAX_LIMIT = 1000;
export const MAX_RESULT_BYTES = 256 * 1024;

export type SourceOrigin = Origin | "thirdparty" | "derived";
/** Where a piece of data came from; capturedAt in epoch seconds. */
export interface SourceRef { id: string; capturedAt: number | null; origin: SourceOrigin }
export interface UnknownField { field: string; why: string }
export interface Page { offset: number; limit: number; next: number | null; total: number }

/** Thrown by handlers; turned into an ErrorEnvelope by the registry. */
export class CapError extends Error {
  constructor(readonly code: ErrorCode, message: string) { super(message); }
}

export function iso(epochSeconds: number | null | undefined): string | null {
  if (typeof epochSeconds !== "number" || !Number.isFinite(epochSeconds)) return null;
  return new Date(Math.round(epochSeconds * 1000)).toISOString().replace(/\.\d{3}Z$/, "Z");
}

/** "12g 34s 5c"; leading zero units are omitted, lower units are kept once a higher one is shown. */
export function goldText(copper: number): string {
  const sign = copper < 0 ? "-" : "";
  let rest = Math.abs(Math.round(copper));
  const g = Math.floor(rest / 10000);
  rest -= g * 10000;
  const s = Math.floor(rest / 100);
  const c = rest - s * 100;
  if (g > 0) return `${sign}${g}g ${s}s ${c}c`;
  if (s > 0) return `${sign}${s}s ${c}c`;
  return `${sign}${c}c`;
}

export interface Money { copper: number; gold: string }
export function money(copper: number): Money;
export function money(copper: unknown): Money | null;
export function money(copper: unknown): Money | null {
  if (typeof copper !== "number" || !Number.isFinite(copper)) return null;
  return { copper: Math.round(copper), gold: goldText(copper) };
}

export function freshnessOf(capturedAt: number | null, origin: SourceOrigin | null, now: number): Freshness {
  if (capturedAt === null || origin === null) return "missing";
  const age = now - capturedAt;
  if (age > STALE_AFTER_SECONDS) return "stale";
  if (origin === "live" && age < LIVE_MAX_AGE_SECONDS) return "live";
  return "saved";
}

export function paginate<T>(list: readonly T[], offset: number, limit: number): { items: T[]; page: Page } {
  const items = list.slice(offset, offset + limit);
  return { items, page: pageInfo(offset, limit, list.length) };
}

export function pageInfo(offset: number, limit: number, total: number): Page {
  const next = offset + limit < total ? offset + limit : null;
  return { offset, limit, next, total };
}

export function gameStatus(states: SourceState[], sourceId: string | null, fallbackCapture: Capture): Envelope["game"] {
  const relevant = sourceId ? states.filter((s) => s.id === sourceId) : states;
  if (relevant.length === 0) return { running: null, checkedAt: null, capture: fallbackCapture };
  const runs = relevant.map((s) => s.game?.running ?? null);
  const running = runs.includes(true) ? true : runs.every((r) => r === false) ? false : null;
  const checks = relevant.map((s) => s.game?.checkedAt).filter((t): t is number => typeof t === "number");
  const checkedAt = checks.length ? toSeconds(Math.min(...checks)) : null;
  const capture = relevant.some((s) => s.capture === "live") ? "live" : relevant[0]!.capture;
  return { running, checkedAt: iso(checkedAt), capture };
}

/** GameRunning.checkedAt may be epoch ms or s depending on the source; normalise to seconds. */
function toSeconds(t: number): number {
  return t > 1e11 ? t / 1000 : t;
}

export interface EnvelopeInput {
  capability: string;
  version: number;
  character: CharacterRow | null;
  data: unknown;
  sources: SourceRef[];
  unknown: UnknownField[];
  page?: Page;
  /** Overrides the asOf derived from sources (epoch seconds). */
  asOf?: number | null;
  freshness?: Freshness;
  game: Envelope["game"];
  now: number;
}

/** asOf defaults to the newest captured source; derived refs do not count. */
export function buildEnvelope(input: EnvelopeInput): Envelope {
  let asOf: number | null = input.asOf ?? null;
  let origin: SourceOrigin | null = null;
  if (input.asOf === undefined) {
    for (const s of input.sources) {
      if (s.origin === "derived" || s.capturedAt === null) continue;
      if (asOf === null || s.capturedAt > asOf) { asOf = s.capturedAt; origin = s.origin; }
    }
  } else if (asOf !== null) {
    origin = input.sources.find((s) => s.capturedAt === asOf)?.origin ?? "saved";
  }
  const freshness = input.freshness ?? freshnessOf(asOf, origin, input.now);
  const env: Envelope = {
    ok: true,
    capability: input.capability,
    version: input.version,
    character: input.character ? { key: input.character.key, name: input.character.name, realm: input.character.realm } : null,
    asOf: iso(asOf),
    ageSeconds: asOf === null ? null : Math.max(0, Math.round(input.now - asOf)),
    freshness,
    sources: input.sources.map((s) => ({ id: s.id, capturedAt: iso(s.capturedAt), origin: s.origin })),
    game: input.game,
    data: input.data,
    unknown: input.unknown,
  };
  if (input.page) env.page = input.page;
  return env;
}

export function errorEnvelope(capability: string, code: ErrorCode, message: string): ErrorEnvelope {
  return { ok: false, capability, error: { code, message } };
}

export function jsonBytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value), "utf8");
}

/**
 * Enforce the 256 KiB cap by shortening the main list (data itself, or its largest top-level array).
 * Keeps as many leading items as fit, fixes page, and adds an unknown[] notice so the caller knows to page.
 */
export function capEnvelope(env: Envelope, maxBytes = MAX_RESULT_BYTES): Envelope {
  if (jsonBytes(env) <= maxBytes) return env;
  const target = findMainList(env.data);
  if (!target) {
    return { ...env, data: null, unknown: [...env.unknown, { field: "data", why: `结果超过 ${maxBytes / 1024} KiB 上限且无法分页，已省略；请缩小查询范围` }] };
  }
  const { list, set } = target;
  const notice = (kept: number): UnknownField => ({
    field: target.path,
    why: `结果超过 ${maxBytes / 1024} KiB 上限，只返回前 ${kept} 项（共 ${list.length} 项）；用 offset/limit 翻页取剩余部分`,
  });
  const build = (kept: number): Envelope => {
    const page = env.page
      ? pageInfo(env.page.offset, kept, env.page.total)
      : pageInfo(0, kept, list.length);
    return { ...env, data: set(list.slice(0, kept)), unknown: [...env.unknown, notice(kept)], page };
  };
  let lo = 0;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (jsonBytes(build(mid)) <= maxBytes) lo = mid; else hi = mid - 1;
  }
  return build(lo);
}

function findMainList(data: unknown): { path: string; list: unknown[]; set: (l: unknown[]) => unknown } | null {
  if (Array.isArray(data)) return { path: "data", list: data, set: (l) => l };
  if (!data || typeof data !== "object") return null;
  const obj = data as Record<string, unknown>;
  let best: string | null = null;
  let bestSize = -1;
  for (const [k, v] of Object.entries(obj)) {
    if (!Array.isArray(v) || v.length === 0) continue;
    const size = jsonBytes(v);
    if (size > bestSize) { best = k; bestSize = size; }
  }
  if (best === null) return null;
  const key = best;
  return { path: `data.${key}`, list: obj[key] as unknown[], set: (l) => ({ ...obj, [key]: l }) };
}
