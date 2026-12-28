// Conversion of parsed Lua values into plain JSON-compatible JS values.
import type { LuaKey, LuaTable, LuaValue } from "../core/types.ts";

export type JsValue = null | boolean | number | string | JsValue[] | { [key: string]: JsValue };

export interface ToJsOptions {
  /** Lua cannot tell an empty array from an empty map. Default "array" (safe for iteration). */
  emptyAs?: "array" | "object";
  /** Non-finite numbers are not JSON; default maps them to null. */
  nonFinite?: "null" | "keep";
}

export function isLuaTable(v: unknown): v is LuaTable {
  return typeof v === "object" && v !== null && (v as LuaTable).kind === "table" && Array.isArray((v as LuaTable).entries);
}

/** Convert a Lua value. Tables whose keys are exactly 1..n become arrays (nil slots become null). */
export function luaToJs(v: LuaValue, opts: ToJsOptions = {}): JsValue {
  const emptyArray = (opts.emptyAs ?? "array") === "array";
  const keepNonFinite = opts.nonFinite === "keep";
  const conv = (x: LuaValue): JsValue => {
    if (x === null || typeof x === "string" || typeof x === "boolean") return x;
    if (typeof x === "number") return Number.isFinite(x) || keepNonFinite ? x : null;
    const entries = x.entries;
    if (entries.length === 0) return emptyArray ? [] : {};
    if (isDenseArray(entries)) {
      const arr: JsValue[] = new Array(entries.length).fill(null);
      for (const [k, val] of entries) arr[(k as number) - 1] = conv(val);
      return arr;
    }
    const obj: { [key: string]: JsValue } = {};
    for (const [k, val] of entries) {
      if (val === null) continue;
      obj[keyToString(k)] = conv(val);
    }
    return obj;
  };
  return conv(v);
}

function isDenseArray(entries: Array<[LuaKey, LuaValue]>): boolean {
  const n = entries.length;
  const seen = new Uint8Array(n + 1);
  for (const [k] of entries) {
    if (typeof k !== "number" || !Number.isInteger(k) || k < 1 || k > n || seen[k]) return false;
    seen[k] = 1;
  }
  return true;
}

export function keyToString(k: LuaKey): string {
  return typeof k === "string" ? k : String(k);
}

/** Look up a key in a Lua table without converting it. Later duplicates win, as in Lua. */
export function luaGet(t: LuaValue | undefined, key: LuaKey): LuaValue | undefined {
  if (!isLuaTable(t)) return undefined;
  const entries = t.entries;
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i]!;
    if (e[0] === key) return e[1];
  }
  return undefined;
}

/** Follow a path of keys through nested tables. */
export function luaPath(t: LuaValue | undefined, ...keys: LuaKey[]): LuaValue | undefined {
  let cur: LuaValue | undefined = t;
  for (const k of keys) {
    cur = luaGet(cur, k);
    if (cur === undefined) return undefined;
  }
  return cur;
}
