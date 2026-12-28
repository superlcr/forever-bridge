import { describe, expect, test } from "bun:test";
import { LuaParseError, latin1ToBytes, parseLuaValue, parseSavedVariables } from "../../src/lua/sv-parser.ts";
import { luaGet, luaPath, luaToJs } from "../../src/lua/to-js.ts";

const js = (src: string) => luaToJs(parseLuaValue(src));
// Lua sources below are written with B for a backslash, Q for a double quote and N for a newline,
// so the escapes under test stay readable.
const B = String.fromCharCode(92);
const lua = (s: string) => s.replaceAll("B", B).replaceAll("Q", String.fromCharCode(34));

describe("sv-parser values", () => {
  test("scalars", () => {
    expect(js("true")).toBe(true);
    expect(js("false")).toBe(false);
    expect(js("nil")).toBe(null);
    expect(js("42")).toBe(42);
    expect(js("-42")).toBe(-42);
    expect(js("- 7")).toBe(-7);
    expect(js("3.25")).toBe(3.25);
    expect(js(".5")).toBe(0.5);
    expect(js("1e3")).toBe(1000);
    expect(js("-1.5E-2")).toBe(-0.015);
    expect(js("0x1F")).toBe(31);
    expect(js("-0XfF")).toBe(-255);
  });

  test("non-finite spellings", () => {
    expect(luaToJs(parseLuaValue("inf"), { nonFinite: "keep" })).toBe(Infinity);
    expect(luaToJs(parseLuaValue("-inf"), { nonFinite: "keep" })).toBe(-Infinity);
    expect(Number.isNaN(parseLuaValue("nan"))).toBe(true);
    expect(Number.isNaN(parseLuaValue("-nan"))).toBe(true);
    expect(parseLuaValue("1.#INF")).toBe(Infinity);
    expect(parseLuaValue("-1.#INF")).toBe(-Infinity);
    expect(Number.isNaN(parseLuaValue("-1.#IND"))).toBe(true);
    expect(js("inf")).toBe(null); // default: not JSON, becomes null
  });

  test("string escapes", () => {
    expect(js(lua("QaBQbBBcBndBreBtfQ"))).toBe("a" + String.fromCharCode(34) + "b" + B + "c" + String.fromCharCode(10) + "d" + String.fromCharCode(13) + "e" + String.fromCharCode(9) + "f");
    expect(js(lua("QB65B066B0677Q"))).toBe("ABC7");
    expect(js("'single \"q\"'")).toBe("single \"q\"");
    // UTF-8 written as decimal escapes is reassembled: E4 B8 AD
    expect(js(lua("QB228B184B173文Q"))).toBe("中文");
    expect(js(lua("QBx41Bu{4E2D}Q"))).toBe("A中");
    expect(js(lua("QlineB") + String.fromCharCode(10) + lua("nextQ"))).toBe("line" + String.fromCharCode(10) + "next");
  });

  test("long strings", () => {
    const nl = String.fromCharCode(10), cr = String.fromCharCode(13);
    expect(js("[[abc]]")).toBe("abc");
    expect(js("[[" + nl + "first" + cr + nl + "second]]")).toBe("first" + nl + "second");
    expect(js("[==[a]]b]=]c]==]")).toBe("a]]b]=]c");
  });

  test("tables: arrays, maps, nesting, trailing separators", () => {
    expect(js("{1, 2, 3,}")).toEqual([1, 2, 3]);
    expect(js(lua("{[1] = QaQ, [2] = QbQ; }"))).toEqual(["a", "b"]);
    expect(js(lua("{[QkQ] = 1, x = { y = { true } }}"))).toEqual({ k: 1, x: { y: [true] } });
    expect(js("{[3] = 1, [1] = 2}")).toEqual({ "3": 1, "1": 2 });
    expect(js("{}")).toEqual([]);
    expect(luaToJs(parseLuaValue("{}"), { emptyAs: "object" })).toEqual({});
    expect(js("{[true] = 1, [-2] = 3, [1.5] = 4}")).toEqual({ true: 1, "-2": 3, "1.5": 4 });
  });

  test("positional nils keep array indices", () => {
    expect(js("{1, nil, 3}")).toEqual([1, null, 3]);
    expect(js("{nil, nil}")).toEqual([null, null]);
    expect(js(lua("{[QaQ] = nil}"))).toEqual([]);
  });

  test("comments", () => {
    const nl = String.fromCharCode(10);
    expect(js("{ -- c" + nl + " 1, --[[ block" + nl + " ]] 2, --[==[ x ]] ]==] 3 }")).toEqual([1, 2, 3]);
  });

  test("errors carry a position; code is never executed", () => {
    expect(() => parseLuaValue("{1, 2")).toThrow(LuaParseError);
    expect(() => parseLuaValue(lua("Qabc"))).toThrow(/unterminated string/);
    expect(() => parseLuaValue("{ os.exit() }")).toThrow(LuaParseError);
    expect(() => parseSavedVariables("X = loadstring(1)")).toThrow(LuaParseError);
    const nl = String.fromCharCode(10);
    let line = 0;
    try {
      parseLuaValue("{" + nl + nl + "  @ }");
    } catch (e) {
      line = (e as LuaParseError).line;
    }
    expect(line).toBe(3);
  });
});

describe("parseSavedVariables", () => {
  const CRLF = String.fromCharCode(13, 10);
  const file = [
    String.fromCharCode(0xfeff),
    lua("AddonA = {") + CRLF + lua("[QkQ] = QvQ,") + CRLF + "}" + CRLF,
    "AddonB = nil" + CRLF,
    "-- comment" + CRLF,
    lua("AddonC = { { [QsQ] = Q}{BQ--[[Q }, [[ } ]] } --[[ x ]]") + CRLF,
    "AddonD = 5;" + CRLF,
    "AddonA = { 9 }" + CRLF,
  ].join("");

  test("all names, later assignment wins, CRLF and BOM", () => {
    const m = parseSavedVariables(file);
    expect([...m.keys()]).toEqual(["AddonA", "AddonB", "AddonC", "AddonD"]);
    expect(luaToJs(m.get("AddonA")!)).toEqual([9]);
    expect(m.get("AddonB")).toBe(null);
    expect(luaToJs(m.get("AddonC")!)).toEqual([{ s: "}{" + String.fromCharCode(34) + "--[[" }, " } "]);
    expect(m.get("AddonD")).toBe(5);
  });

  test("only: skips other names, including tricky strings inside them", () => {
    const m = parseSavedVariables(new TextEncoder().encode(file), { only: ["AddonD"] });
    expect([...m.keys()]).toEqual(["AddonD"]);
  });

  test("bytes: UTF-8 decoded, invalid bytes replaced, binary mode keeps bytes", () => {
    const enc = (s: string) => [...new TextEncoder().encode(lua(s))];
    const bad = [0xff, 0xfe, 0x41];
    const all = new Uint8Array([...enc("A = { Q开心Q, Q"), ...bad, ...enc("Q }  Raw = Q"), ...bad, ...enc("Q")]);
    const m = parseSavedVariables(all, { binary: ["Raw"] });
    expect(luaToJs(m.get("A")!)).toEqual(["开心", String.fromCharCode(0xfffd, 0xfffd) + "A"]);
    expect([...latin1ToBytes(m.get("Raw") as string)]).toEqual(bad);
  });

  test("luaGet / luaPath", () => {
    const v = parseLuaValue("{ a = { [2] = { b = 7 } } }");
    expect(luaPath(v, "a", 2, "b")).toBe(7);
    expect(luaGet(v, "zzz")).toBeUndefined();
  });
});
