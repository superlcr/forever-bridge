// Is a WoW client running on this machine? Conservative: any failure counts as running.
import type { GameRunning } from "../core/types.ts";

export type ProcessLister = () => Promise<string[]>;

/** Running process image names (Windows: "Wow.exe"; POSIX: command basename, e.g. "World of Warcraft"). */
export async function listProcessNames(platform: string = process.platform): Promise<string[]> {
  if (platform === "win32") {
    const out = await run(["tasklist", "/FO", "CSV", "/NH"]);
    return parseTasklistCsv(out);
  }
  const out = await run(["ps", "-A", "-o", "comm="]);
  return parsePsComm(out);
}

async function run(cmd: string[]): Promise<string> {
  const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe", stdin: "ignore", windowsHide: true });
  const timer = setTimeout(() => p.kill(), 10_000);
  try {
    const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
    if (code !== 0) throw new Error(`${cmd[0]} exited with ${code}: ${err.trim().slice(0, 200)}`);
    return out;
  } finally {
    clearTimeout(timer);
  }
}

/** tasklist /FO CSV /NH: "Image Name","PID","Session Name","Session#","Mem Usage" per line. */
export function parseTasklistCsv(text: string): string[] {
  const names: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^"([^"]*)"/.exec(line.trim());
    if (m && m[1]) names.push(m[1]);
  }
  return names;
}

/** ps -A -o comm=: one command per line; macOS prints full paths, Linux the (truncated) name. */
export function parsePsComm(text: string): string[] {
  const names: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    names.push(line);
    const slash = line.lastIndexOf("/");
    if (slash >= 0 && slash < line.length - 1) names.push(line.slice(slash + 1));
  }
  return names;
}

/** Case-insensitive exact match of process names against the configured client names. */
export function matchGameProcesses(running: string[], wanted: string[]): string[] {
  const want = new Set(wanted.map((n) => n.toLowerCase()));
  const hits = new Set<string>();
  for (const name of running) if (want.has(name.toLowerCase())) hits.add(name);
  return [...hits].sort();
}

export async function checkGameRunning(processNames: string[], lister: ProcessLister = () => listProcessNames()): Promise<GameRunning> {
  const checkedAt = Math.floor(Date.now() / 1000);
  try {
    const names = matchGameProcesses(await lister(), processNames);
    return { running: names.length > 0, names, checkedAt };
  } catch (e) {
    return { running: true, names: [], checkedAt, error: `process check failed: ${(e as Error).message}` };
  }
}
