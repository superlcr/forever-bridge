#!/usr/bin/env bun
// Entry point: fb <command>. See src/cli/commands.ts for the subcommands.
import { ConfigError } from "./config.ts";
import { parseArgs, UsageError } from "./cli/args.ts";
import { COMMANDS, HELP, type Io } from "./cli/commands.ts";
import { VERSION } from "./util/version.ts";

export async function main(argv: string[], io: Io): Promise<number> {
  try {
    const args = parseArgs(argv);
    if (args.flags.version) { io.out(`fb ${VERSION}`); return 0; }
    const name = args.positionals[0];
    if (!name || args.flags.help || args.flags.h || name === "help") { io.out(HELP); return name || args.flags.help || args.flags.h ? 0 : 2; }
    const cmd = COMMANDS[name];
    if (!cmd) { io.err(`未知命令 / unknown command: ${name}\n\n${HELP}`); return 2; }
    return await cmd(args, io);
  } catch (e) {
    if (e instanceof UsageError) { io.err(e.message); return 2; }
    if (e instanceof ConfigError) { io.err(`配置错误 / config error: ${e.message}`); return 2; }
    io.err(`错误 / error: ${e instanceof Error ? e.stack ?? e.message : String(e)}`);
    return 1;
  }
}

export function processIo(): Io {
  return {
    out: (t) => { process.stdout.write(t.endsWith("\n") ? t : t + "\n"); },
    err: (t) => { process.stderr.write(t.endsWith("\n") ? t : t + "\n"); },
    stdin: Bun.stdin.stream(),
    stdoutWrite: (chunk) => { process.stdout.write(chunk); },
  };
}

if (import.meta.main) {
  const code = await main(process.argv.slice(2), processIo());
  process.exitCode = code;
  // Pending timers (ssh idle, sqlite) must not keep a finished one-shot command alive.
  const name = process.argv[2];
  if (name !== "serve") setTimeout(() => process.exit(code), 50).unref?.();
}
