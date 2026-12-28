// Where things live inside a WoW installation (paths relative to wowRoot, "/" separated).
//   <flavor>/WTF/Account/<acct>/SavedVariables/<Addon>.lua                 account-wide saves
//   <flavor>/WTF/Account/<acct>/<realmDir>/<char>/SavedVariables/<Addon>.lua  per-character saves
//   <flavor>/Logs/General.log                                              C_Log output (live channel)
import type { Source } from "../core/types.ts";

export interface CharDir { realmDir: string; dir: string; svDir: string }
export interface AccountDir { name: string; svDir: string; chars: CharDir[] }
export interface Layout { flavor: string; accounts: AccountDir[] }

/** Directory names under WTF/Account that are not accounts or realms. */
const NOT_AN_ACCOUNT = new Set(["savedvariables"]);

export function accountRoot(flavor: string): string {
  return `${flavor}/WTF/Account`;
}
export function accountSvDir(flavor: string, account: string): string {
  return `${accountRoot(flavor)}/${account}/SavedVariables`;
}
export function accountSvPath(flavor: string, account: string, file: string): string {
  return `${accountSvDir(flavor, account)}/${file}`;
}
export function charSvDir(flavor: string, account: string, realmDir: string, charDir: string): string {
  return `${accountRoot(flavor)}/${account}/${realmDir}/${charDir}/SavedVariables`;
}
export function charSvPath(flavor: string, account: string, realmDir: string, charDir: string, file: string): string {
  return `${charSvDir(flavor, account, realmDir, charDir)}/${file}`;
}
export function generalLogPath(flavor: string): string {
  return `${flavor}/Logs/General.log`;
}
export function addonTocPath(flavor: string, addon: string): string {
  return `${flavor}/Interface/AddOns/${addon}/${addon}.toc`;
}

/** Walk WTF/Account. Optional account restricts the walk to one account directory. */
export async function discoverLayout(source: Source, flavor: string, account?: string): Promise<Layout> {
  const root = accountRoot(flavor);
  const entries = await source.list(root);
  const names = entries
    .filter((e) => e.dir && !NOT_AN_ACCOUNT.has(e.name.toLowerCase()) && !e.name.startsWith("."))
    .map((e) => e.name)
    .filter((n) => account === undefined || n === account);
  const accounts: AccountDir[] = [];
  for (const name of names) {
    const chars: CharDir[] = [];
    const realms = (await source.list(`${root}/${name}`)).filter((e) => e.dir && !NOT_AN_ACCOUNT.has(e.name.toLowerCase()) && !e.name.startsWith("."));
    for (const realm of realms) {
      const charEntries = (await source.list(`${root}/${name}/${realm.name}`)).filter((e) => e.dir && !e.name.startsWith("."));
      for (const c of charEntries) {
        chars.push({ realmDir: realm.name, dir: c.name, svDir: charSvDir(flavor, name, realm.name, c.name) });
      }
    }
    accounts.push({ name, svDir: accountSvDir(flavor, name), chars });
  }
  return { flavor, accounts };
}

/**
 * Find the character directory for a character name. Forever folders are "Name" or "Name-Suffix";
 * the in-game name may itself contain a space where the folder has "-". Returns null when ambiguous.
 */
export function matchCharDir(chars: CharDir[], name: string, realm?: string | null): CharDir | null {
  const norm = (s: string) => s.toLowerCase().replace(/[\s'-]+/g, "");
  const n = norm(name);
  const candidates = [n];
  if (realm) candidates.unshift(norm(`${name}${realm}`));
  for (const want of candidates) {
    const hits = chars.filter((c) => norm(c.dir) === want);
    if (hits.length === 1) return hits[0]!;
  }
  const prefix = chars.filter((c) => norm(c.dir.split("-")[0] ?? "") === norm(name.split(/[\s-]/)[0] ?? ""));
  return prefix.length === 1 ? prefix[0]! : null;
}
