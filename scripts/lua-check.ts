// Lua checks for the addon: syntax of every addon and harness file with luajit, Lua 5.1 rules the client enforces,
// then the harness (which also regenerates tests/fixtures/generated/). Exits non-zero on any failure.
// Usage: bun scripts/lua-check.ts [--no-fixtures]
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = join(import.meta.dir, "..");
const addonDir = join(root, "addon", "ForeverBridge");
const testDir = join(root, "tests", "lua");

function findLuajit(): string {
  const fromEnv = process.env.LUAJIT;
  if (fromEnv) return fromEnv;
  const found = Bun.which("luajit");
  if (found) return found;
  for (const candidate of ["/opt/homebrew/bin/luajit", "/usr/local/bin/luajit", "/usr/bin/luajit"]) {
    if (Bun.file(candidate).size > 0) return candidate;
  }
  throw new Error("luajit not found; set LUAJIT or put it on PATH");
}

function luaFiles(dir: string): string[] {
  return readdirSync(dir).filter((name) => name.endsWith(".lua")).sort().map((name) => join(dir, name));
}

// Constructs the WoW client (Lua 5.1) rejects although luajit or newer Lua accept them.
const FORBIDDEN: Array<[RegExp, string]> = [
  [/\bgoto\b/, "goto"],
  [/::[A-Za-z_]\w*::/, "label"],
  [/[^/\-]\/\/[^/]/, "integer division //"],
  [/<const>|<close>/, "attribute"],
  [/[^~=<>]~[^=]/, "bitwise ~"],
  [/<<|>>/, "shift operator"],
];
// Escapes Lua 5.1 does not know, checked inside string literals.
const BAD_ESCAPES: Array<[RegExp, string]> = [
  [/\\u\{/, "\\u{} escape"],
  [/\\x[0-9a-fA-F]/, "\\x escape"],
  [/\\z/, "\\z escape"],
];

// Splits a line into code (comments and strings removed) and the raw text of its string literals.
function scan(line: string): { code: string; strings: string } {
  let code = "";
  let strings = "";
  let quote: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quote) {
      if (ch === "\\") { strings += ch + (line[i + 1] ?? ""); i++; }
      else if (ch === quote) { quote = null; code += "S"; }
      else strings += ch;
      continue;
    }
    if (ch === "-" && line[i + 1] === "-") break;
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    code += ch;
  }
  return { code, strings };
}

function lint(file: string): string[] {
  const problems: string[] = [];
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  lines.forEach((line, index) => {
    const { code, strings } = scan(line);
    const where = relative(root, file) + ":" + (index + 1);
    for (const [pattern, name] of FORBIDDEN) if (pattern.test(code)) problems.push(where + ": " + name + " is not Lua 5.1");
    for (const [pattern, name] of BAD_ESCAPES) if (pattern.test(strings)) problems.push(where + ": " + name + " is not Lua 5.1");
  });
  if (lines.length > 1500) problems.push(relative(root, file) + ": " + lines.length + " lines (limit about 1500)");
  return problems;
}

async function run(cmd: string[]): Promise<{ code: number; out: string }> {
  const proc = Bun.spawn(cmd, { cwd: root, stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  return { code: await proc.exited, out: out + err };
}

async function main(): Promise<number> {
  const luajit = findLuajit();
  const files = [...luaFiles(addonDir), ...luaFiles(testDir)];
  const problems: string[] = [];
  for (const file of files) {
    const result = await run([luajit, "-bl", file]);
    if (result.code !== 0) problems.push(relative(root, file) + ": " + (result.out.trim().split("\n")[0] ?? ""));
    if (file.startsWith(addonDir)) problems.push(...lint(file));
  }
  const toc = readFileSync(join(addonDir, "ForeverBridge.toc"), "utf8");
  for (const line of toc.split(/\r?\n/)) {
    const name = line.trim();
    if (name && !name.startsWith("#") && !files.includes(join(addonDir, name))) problems.push("TOC lists missing file " + name);
  }
  console.log("syntax: " + files.length + " files checked, " + problems.length + " problems");
  for (const p of problems) console.log("  " + p);

  const outDir = process.argv.includes("--no-fixtures") ? "-" : join(root, "tests", "fixtures", "generated");
  const harness = await run([luajit, join(testDir, "harness.lua"), outDir]);
  process.stdout.write(harness.out);
  if (harness.code !== 0) console.log("harness failed");
  return problems.length === 0 && harness.code === 0 ? 0 : 1;
}

process.exit(await main());
