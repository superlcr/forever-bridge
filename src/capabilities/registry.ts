// Typed capability registry and the single entry point used by CLI, HTTP and MCP.
import type { Bridge, CharacterRow, Config, Envelope, ErrorEnvelope, Freshness, StoreReader } from "../core/types.ts";
import {
  buildEnvelope, CapError, capEnvelope, DEFAULT_LIMIT, errorEnvelope, gameStatus, MAX_LIMIT,
  type Page, type SourceRef, type UnknownField,
} from "./envelope.ts";
import { objectJsonSchema, validateParams, type ParamSpec, type ParamSpecs, type ParamValue } from "./schema.ts";

export const GROUPS = [
  "system", "character", "inventory", "quests", "professions", "instances",
  "economy", "activity", "world", "items", "thirdparty", "raw",
] as const;
export type Group = (typeof GROUPS)[number];

export interface Text { zh: string; en: string }

export interface CapContext {
  bridge: Bridge;
  store: StoreReader;
  config: Config;
  registry: Registry;
  /** Epoch seconds at the start of the call. */
  now: number;
  /** Resolved character for scope "character"; null for global capabilities without a char param. */
  char: CharacterRow | null;
  /** The source param, if given. */
  sourceId: string | null;
}

export interface CapResult {
  data: unknown;
  sources?: SourceRef[];
  unknown?: UnknownField[];
  page?: Page;
  asOf?: number | null;
  freshness?: Freshness;
}

export type Params = Record<string, ParamValue | undefined>;

export interface Capability {
  name: string;
  group: Group;
  title: Text;
  description: Text;
  /** character: needs a resolved character (char param optional, defaults to latest). global: char is optional. */
  scope: "character" | "global";
  /** Adds limit/offset params. */
  paged?: boolean;
  /** false: do not call bridge.ensureFresh first (system.sync, system.capabilities). */
  refresh?: boolean;
  params?: ParamSpecs;
  required?: string[];
  version?: number;
  handler: (ctx: CapContext, params: Params) => CapResult | Promise<CapResult>;
}

export const COMMON_PARAMS: ParamSpecs = {
  char: { type: "string", description: "角色：GUID、名字或 名字-服务器；省略=最近登录 / character: GUID, Name or Name-Realm; default = last played" },
  source: { type: "string", description: "数据源 id（配置中的 sources[].id）/ source id from config" },
};
export const PAGE_PARAMS: ParamSpecs = {
  limit: { type: "integer", description: `每页条数 / page size (max ${MAX_LIMIT})`, default: DEFAULT_LIMIT, minimum: 1, maximum: MAX_LIMIT },
  offset: { type: "integer", description: "跳过条数 / items to skip", default: 0, minimum: 0 },
};

export interface Registry {
  list(): Capability[];
  get(name: string): Capability | undefined;
  groups(): Group[];
  /** Full param specs including char/source/limit/offset. */
  paramsOf(cap: Capability): ParamSpecs;
}

export function createRegistry(caps: Capability[]): Registry {
  const byName = new Map<string, Capability>();
  for (const c of caps) {
    if (byName.has(c.name)) throw new Error(`duplicate capability ${c.name}`);
    if (!c.name.startsWith(c.group + ".") && !(c.group === "items" && c.name.startsWith("spells."))) {
      throw new Error(`capability ${c.name} is not in group ${c.group}`);
    }
    byName.set(c.name, c);
  }
  const paramsCache = new Map<string, ParamSpecs>();
  return {
    list: () => [...byName.values()],
    get: (name) => byName.get(name),
    groups: () => GROUPS.filter((g) => caps.some((c) => c.group === g)),
    paramsOf(cap) {
      let specs = paramsCache.get(cap.name);
      if (!specs) {
        specs = { ...COMMON_PARAMS, ...(cap.paged ? PAGE_PARAMS : {}), ...(cap.params ?? {}) };
        paramsCache.set(cap.name, specs);
      }
      return specs;
    },
  };
}

/** Catalog entry as exposed by system.capabilities, GET /v1 and `fb list`. */
export function describeCapability(reg: Registry, cap: Capability) {
  const specs = reg.paramsOf(cap);
  return {
    name: cap.name, group: cap.group, title: cap.title, description: cap.description,
    scope: cap.scope, paged: cap.paged ?? false,
    params: objectJsonSchema(specs, cap.required ?? []),
  };
}

export interface RunOptions {
  /** Convert string values (CLI, query strings) to declared types. */
  coerce?: boolean;
  /** Override the clock (epoch seconds); tests. */
  now?: number;
  /** Max age passed to bridge.ensureFresh. */
  freshSeconds?: number;
}

export interface RunDeps { bridge: Bridge; registry: Registry }

/** Validate, refresh, resolve the character, run the handler, wrap and cap the envelope. Never throws. */
export async function runCapability(deps: RunDeps, name: string, raw: Record<string, unknown>, opts: RunOptions = {}): Promise<Envelope | ErrorEnvelope> {
  const cap = deps.registry.get(name);
  if (!cap) return errorEnvelope(name, "unknown_capability", `没有这个能力 / unknown capability: ${name}（用 system.capabilities 查看目录）`);
  const v = validateParams(deps.registry.paramsOf(cap), cap.required ?? [], raw ?? {}, opts.coerce ?? false);
  if (!v.ok) return errorEnvelope(name, "bad_params", v.message);
  const params = v.value;
  const extraUnknown: UnknownField[] = [];
  const { bridge } = deps;
  try {
    if (cap.refresh !== false) {
      try {
        await bridge.ensureFresh(opts.freshSeconds ?? 30);
      } catch (e) {
        extraUnknown.push({ field: "sync", why: `同步失败，返回的是已入库数据：${errText(e)}` });
      }
    }
    const store = bridge.store;
    const sourceId = typeof params.source === "string" ? params.source : null;
    if (sourceId && !bridge.config.sources.some((s) => s.id === sourceId)) {
      return errorEnvelope(name, "bad_params", `没有这个数据源 / unknown source: ${sourceId}`);
    }
    const charSel = typeof params.char === "string" ? params.char : undefined;
    let char: CharacterRow | null = null;
    if (cap.scope === "character" || charSel !== undefined) {
      char = resolveCharacter(store, charSel, sourceId);
      if (!char) {
        const msg = charSel
          ? `找不到角色 ${charSel}（用 system.characters 查看已知角色） / no such character`
          : "还没有任何角色数据：先在游戏里登录并 /reload，退出后执行 fb sync / no character data yet";
        return errorEnvelope(name, "no_character", msg);
      }
    }
    const now = opts.now ?? Math.floor(Date.now() / 1000);
    const ctx: CapContext = { bridge, store, config: bridge.config, registry: deps.registry, now, char, sourceId };
    const result = await cap.handler(ctx, params);
    const fallbackCapture = bridge.config.sources[0]?.capture ?? "offline";
    const env = buildEnvelope({
      capability: cap.name,
      version: cap.version ?? 1,
      character: char,
      data: result.data,
      sources: result.sources ?? [],
      unknown: [...extraUnknown, ...(result.unknown ?? [])],
      page: result.page,
      asOf: result.asOf,
      freshness: result.freshness,
      game: gameStatus(store.sourceStates(), char?.source ?? sourceId, fallbackCapture),
      now,
    });
    return capEnvelope(env);
  } catch (e) {
    if (e instanceof CapError) return errorEnvelope(name, e.code, e.message);
    return errorEnvelope(name, "internal", `内部错误 / internal error: ${errText(e)}`);
  }
}

function resolveCharacter(store: StoreReader, sel: string | undefined, sourceId: string | null): CharacterRow | null {
  if (!sourceId) return store.resolveCharacter(sel);
  const found = store.resolveCharacter(sel);
  if (found && found.source === sourceId) return found;
  const pool = store.characters().filter((c) => c.source === sourceId);
  const matches = sel === undefined
    ? pool
    : pool.filter((c) => c.key === sel || c.name === sel || `${c.name}-${c.realm ?? ""}` === sel);
  return matches.sort((a, b) => b.lastSeen - a.lastSeen)[0] ?? null;
}

export function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export type { ParamSpec };
