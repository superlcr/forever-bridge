// Compile `fb` into single-file executables: dist/fb-<target>[.exe].
// Usage: bun scripts/build.ts [--targets windows-x64,darwin-arm64,...|host]
// Cross targets need Bun's runtime for that platform; Bun downloads it on first use unless already cached.
import { mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { binaryName, TARGETS, type Target } from "../src/cli/remote.ts";
import { VERSION } from "../src/util/version.ts";

const ROOT = join(import.meta.dir, "..");
const DIST = join(ROOT, "dist");

export function hostTarget(): Target | null {
  const arch = process.arch === "arm64" ? "arm64" : process.arch === "x64" ? "x64" : null;
  const os = process.platform === "win32" ? "windows" : process.platform === "darwin" ? "darwin" : process.platform === "linux" ? "linux" : null;
  const t = os && arch ? (`${os}-${arch}` as Target) : null;
  return t && TARGETS.includes(t) ? t : null;
}

function parseTargets(argv: string[]): Target[] {
  const i = argv.indexOf("--targets");
  if (i < 0) return [...TARGETS];
  const list = (argv[i + 1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const out: Target[] = [];
  for (const t of list) {
    const resolved = t === "host" ? hostTarget() : (t as Target);
    if (!resolved || !TARGETS.includes(resolved)) throw new Error(`unknown target ${t}; expected ${TARGETS.join(", ")} or host`);
    out.push(resolved);
  }
  return out;
}

async function run(argv: string[]): Promise<{ code: number; out: string }> {
  const p = Bun.spawn(argv, { cwd: ROOT, stdout: "pipe", stderr: "pipe" });
  const [o, e, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: (o + e).trim() };
}

async function main(): Promise<number> {
  const targets = parseTargets(process.argv.slice(2));
  mkdirSync(DIST, { recursive: true });
  let failed = 0;
  for (const target of targets) {
    const outfile = join(DIST, binaryName(target));
    const r = await run([process.execPath, "build", "--compile", "--minify", `--target=bun-${target}`, "src/cli.ts", "--outfile", outfile]);
    if (r.code !== 0) { console.error(`✗ ${target}\n${r.out}`); failed++; continue; }
    console.log(`✓ ${target} → ${outfile} (${(statSync(outfile).size / 1048576).toFixed(1)} MiB)`);
  }
  const host = hostTarget();
  if (host && targets.includes(host)) {
    const r = await run([join(DIST, binaryName(host)), "--version"]);
    if (r.code !== 0 || r.out !== `fb ${VERSION}`) { console.error(`✗ host binary --version: ${r.out}`); failed++; }
    else console.log(`✓ host binary runs: ${r.out}`);
  }
  return failed ? 1 : 0;
}

if (import.meta.main) process.exit(await main());
