// Minimal argv parser: --flag value, --flag=value, boolean flags, and key=value params.

export interface ParsedArgs {
  positionals: string[];
  flags: Record<string, string | true>;
  params: Record<string, string>;
}

export class UsageError extends Error {}

const BOOLEAN_FLAGS = new Set(["json", "force", "help", "version", "h", "dry-run"]);

/** key=value tokens become params only after the first two positionals (e.g. `get <cap> k=v`). */
export function parseArgs(argv: string[]): ParsedArgs {
  const out: ParsedArgs = { positionals: [], flags: {}, params: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--") { out.positionals.push(...argv.slice(i + 1)); break; }
    if (a.startsWith("--") || (a.startsWith("-") && a.length === 2)) {
      const body = a.replace(/^--?/, "");
      const eq = body.indexOf("=");
      if (eq >= 0) { out.flags[body.slice(0, eq)] = body.slice(eq + 1); continue; }
      if (BOOLEAN_FLAGS.has(body)) { out.flags[body] = true; continue; }
      const next = argv[i + 1];
      if (next === undefined || next.startsWith("--")) throw new UsageError(`--${body} 需要一个值 / --${body} needs a value`);
      out.flags[body] = next;
      i++;
      continue;
    }
    const eq = a.indexOf("=");
    if (eq > 0 && out.positionals.length >= 2) { out.params[a.slice(0, eq)] = a.slice(eq + 1); continue; }
    out.positionals.push(a);
  }
  return out;
}

export function flagString(args: ParsedArgs, name: string): string | undefined {
  const v = args.flags[name];
  if (v === true) throw new UsageError(`--${name} 需要一个值 / --${name} needs a value`);
  return v;
}
