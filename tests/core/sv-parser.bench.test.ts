import { expect, test } from "bun:test";
import { parseSavedVariables } from "../../src/lua/sv-parser.ts";
import { luaToJs } from "../../src/lua/to-js.ts";

/** Synthetic save shaped like real addon data: nested records, Chinese text, numbers, escapes. */
function syntheticSave(targetBytes: number): Uint8Array {
  const NL = String.fromCharCode(10);
  const esc = String.fromCharCode(92, 34);
  const parts: string[] = ["BigDB = {" + NL];
  let size = 0, i = 1;
  while (size < targetBytes) {
    const row = [
      `[${i}] = {`, `["n"] = "物品名称${i}",`, `["q"] = ${i % 5},`, `["p"] = ${i * 37},`, `["f"] = -${i}.25e-1,`,
      `["s"] = "item:${i}::::::::60${esc}x${esc}",`, `["list"] = {`, `${i},`, `${i + 1},`, "nil,", "true,", "},", "},", "",
    ].join(NL);
    parts.push(row);
    size += Buffer.byteLength(row);
    i++;
  }
  parts.push("}" + NL + "Other = { [\"x\"] = 1 }" + NL);
  return new TextEncoder().encode(parts.join(""));
}

test("parses a 50 MB save in under 2 s", () => {
  const bytes = syntheticSave(50 * 1024 * 1024);
  expect(bytes.length).toBeGreaterThanOrEqual(50 * 1024 * 1024);
  const t0 = performance.now();
  const m = parseSavedVariables(bytes);
  const ms = performance.now() - t0;
  const big = luaToJs(m.get("BigDB")!);
  expect(Array.isArray(big) ? big.length : 0).toBeGreaterThan(100_000);
  console.log(`sv-parser: ${(bytes.length / 1048576).toFixed(1)} MB in ${ms.toFixed(0)} ms`);
  expect(ms).toBeLessThan(2000);
  // Lazy mode skips the big table without building values.
  const t1 = performance.now();
  const only = parseSavedVariables(bytes, { only: ["Other"] });
  const lazyMs = performance.now() - t1;
  console.log(`sv-parser lazy skip: ${lazyMs.toFixed(0)} ms`);
  expect([...only.keys()]).toEqual(["Other"]);
  expect(lazyMs).toBeLessThan(ms);
}, 60_000);
