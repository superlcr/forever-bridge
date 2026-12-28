// Stand-in for the ssh client in tests. Checks the argv the ssh source builds, unquotes the remote
// command and serves it: through `bun src/cli.ts source rpc` when FAKE_SSH_USE_CLI=1, else in-process.
// FAKE_SSH_MODE=fail exits 255 like ssh does on connection errors; =hang never answers.
import { join } from "node:path";
import { runRpcServer } from "../../src/source/rpc-server.ts";

const argv = process.argv.slice(2);
const mode = process.env.FAKE_SSH_MODE ?? "";
if (mode === "fail") {
  process.stderr.write("ssh: connect to host gamepc port 22: Connection refused" + String.fromCharCode(10));
  process.exit(255);
}
if (argv[0] !== "-T" || !argv.includes("BatchMode=yes") || !argv.some((a) => a.startsWith("ConnectTimeout="))) {
  process.stderr.write(`fake ssh: unexpected options ${JSON.stringify(argv)}`);
  process.exit(2);
}
const command = argv[argv.length - 1]!;
const root = unquoteRoot(command);
if (mode === "hang") {
  await new Promise(() => undefined);
}
if (process.env.FAKE_SSH_USE_CLI === "1") {
  const cli = join(import.meta.dir, "..", "..", "src", "cli.ts");
  const p = Bun.spawn([process.execPath, cli, "source", "rpc", "--root", root], { stdin: "inherit", stdout: "inherit", stderr: "inherit" });
  process.exit(await p.exited);
}
await runRpcServer(root, Bun.stdin.stream(), process.stdout);

/** Accepts both shapes: POSIX `'bin' source rpc --root 'r'` and PowerShell `& 'bin' ...`. */
function unquoteRoot(cmd: string): string {
  const ps = /^& '((?:[^']|'')*)' source rpc --root '((?:[^']|'')*)'$/.exec(cmd);
  if (ps) return ps[2]!.replaceAll("''", "'");
  const posix = /^'((?:[^']|'"'"'|'\\'')*)' source rpc --root '(.*)'$/.exec(cmd);
  if (posix) return posix[2]!.replaceAll("'\\''", "'");
  process.stderr.write(`fake ssh: cannot parse remote command ${cmd}`);
  process.exit(3);
}
