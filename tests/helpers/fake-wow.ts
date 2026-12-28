// Builds a throwaway WoW installation tree for tests.
import { afterAll } from "bun:test";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const FIXTURES = join(import.meta.dir, "..", "fixtures", "core");
export const ACCOUNT = "12345678#1";
export const REALM_DIR = "95";
export const CHAR_DIR = "Testchar";

const created: string[] = [];

/** A temp directory under os.tmpdir() that is removed after the test file finishes. */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

afterAll(() => {
  for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

export interface FakeWow { root: string; account: string; sv: (file: string) => string; charSv: (file: string) => string; log: string }

export function makeFakeWow(opts: { withAddon?: boolean; withThirdParty?: boolean; withLog?: boolean } = {}): FakeWow {
  const root = tempDir("fb-wow-");
  const acct = join(root, "_forever_", "WTF", "Account", ACCOUNT);
  const sv = (file: string) => join(acct, "SavedVariables", file);
  const charSv = (file: string) => join(acct, REALM_DIR, CHAR_DIR, "SavedVariables", file);
  mkdirSync(join(acct, "SavedVariables"), { recursive: true });
  mkdirSync(join(acct, REALM_DIR, CHAR_DIR, "SavedVariables"), { recursive: true });
  // The bogus account-level entry the client creates.
  mkdirSync(join(root, "_forever_", "WTF", "Account", "SavedVariables"), { recursive: true });
  mkdirSync(join(root, "_forever_", "Logs"), { recursive: true });
  if (opts.withAddon !== false) cpSync(join(FIXTURES, "ForeverBridge.lua"), sv("ForeverBridge.lua"));
  if (opts.withThirdParty) {
  cpSync(join(FIXTURES, "LegacyInstanceLog.lua"), sv("LainInstanceLog.lua"));
    cpSync(join(FIXTURES, "Questie.lua"), sv("Questie.lua"));
  }
  const log = join(root, "_forever_", "Logs", "General.log");
  if (opts.withLog) cpSync(join(FIXTURES, "General.log"), log);
  return { root, account: ACCOUNT, sv, charSv, log };
}

export function writeFile(path: string, content: string | Uint8Array): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
}
