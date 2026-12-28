// Offline path: decide which SavedVariables files changed, read them through the source, ingest them.
import { createHash } from "node:crypto";
import type { BridgeEvent, FileEntry, Source } from "../core/types.ts";
import { parseSavedVariables } from "../lua/sv-parser.ts";
import { luaToJs } from "../lua/to-js.ts";
import { readAll } from "../source/read-all.ts";
import type { Store } from "../store/db.ts";
import { matchCharDir, type Layout } from "../wow/layout.ts";
import { ingestAddonDb, type IngestCounts } from "./addon.ts";
import { READERS } from "./readers/index.ts";
import type { ReaderContext, ThirdPartyReader } from "./readers/types.ts";

export const ADDON_FILE = "ForeverBridge.lua";
export const ADDON_VAR = "ForeverBridgeDB";

export interface SvFile {
  rel: string;
  account: string;
  char?: { realmDir: string; dir: string };
  /** null = ForeverBridge itself */
  reader: ThirdPartyReader | null;
  size: number;
  mtimeMs: number;
}

export interface SavedResult extends IngestCounts { filesRead: string[]; thirdParty: number }

/** Known save files that exist, using one directory listing per SavedVariables folder. */
export async function collectSvFiles(source: Source, layout: Layout): Promise<SvFile[]> {
  const out: SvFile[] = [];
  const pick = (entries: FileEntry[], dir: string, account: string, scope: "account" | "character", char?: SvFile["char"]) => {
    const byName = new Map(entries.filter((e) => !e.dir).map((e) => [e.name.toLowerCase(), e]));
    const addonFile = byName.get(ADDON_FILE.toLowerCase());
    if (addonFile) out.push({ rel: `${dir}/${addonFile.name}`, account, char, reader: null, size: addonFile.size, mtimeMs: addonFile.mtimeMs });
    for (const r of READERS) {
      if (r.scope !== scope) continue;
      const e = byName.get(r.file.toLowerCase());
      if (e) out.push({ rel: `${dir}/${e.name}`, account, char, reader: r, size: e.size, mtimeMs: e.mtimeMs });
    }
  };
  for (const acct of layout.accounts) {
    pick(await source.list(acct.svDir), acct.svDir, acct.name, "account");
    for (const c of acct.chars) {
      pick(await source.list(c.svDir), c.svDir, acct.name, "character", { realmDir: c.realmDir, dir: c.dir });
    }
  }
  return out;
}

export interface SavedContext {
  store: Store;
  sourceId: string;
  layout: Layout;
  force: boolean;
  stripOtherPlayers: boolean;
  emit?: (e: BridgeEvent) => void;
}

/** Read and ingest every file whose size or mtime changed (all files when force). */
export async function ingestChangedFiles(source: Source, files: SvFile[], ctx: SavedContext): Promise<SavedResult> {
  const res: SavedResult = { characters: 0, snapshots: 0, events: 0, items: 0, spells: 0, thirdParty: 0, warnings: [], filesRead: [] };
  for (const f of files) {
    const known = ctx.store.getFile(ctx.sourceId, f.rel);
    if (!ctx.force && known && known.size === f.size && known.mtimeMs === f.mtimeMs) continue;
    let bytes: Uint8Array;
    try {
      bytes = await readAll(source, f.rel, f.size);
    } catch (e) {
      res.warnings.push(`${f.rel}: read failed: ${(e as Error).message}`);
      continue;
    }
    res.filesRead.push(f.rel);
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const fileRow = { source: ctx.sourceId, path: f.rel, size: bytes.length, mtimeMs: f.mtimeMs, sha256, readAt: Math.floor(Date.now() / 1000) };
    if (!ctx.force && known && known.sha256 === sha256) {
      ctx.store.putFile(fileRow);
      continue;
    }
    try {
      if (f.reader === null) ingestAddonFile(bytes, f, ctx, res);
      else res.thirdParty += ingestThirdPartyFile(bytes, f, f.reader, ctx);
      ctx.store.putFile(fileRow);
    } catch (e) {
      // Leave the file row untouched so the next sync retries (e.g. a save written half-way).
      res.warnings.push(`${f.rel}: ${(e as Error).message}`);
    }
  }
  return res;
}

function ingestAddonFile(bytes: Uint8Array, f: SvFile, ctx: SavedContext, res: SavedResult): void {
  const values = parseSavedVariables(bytes, { only: [ADDON_VAR] });
  const db = values.get(ADDON_VAR);
  if (db === undefined || db === null) return;
  const chars = ctx.layout.accounts.find((a) => a.name === f.account)?.chars ?? [];
  const counts = ingestAddonDb(luaToJs(db), {
    store: ctx.store,
    source: ctx.sourceId,
    account: f.account,
    origin: "saved",
    savedAt: Math.floor(f.mtimeMs / 1000),
    realmDirFor: (name, realm) => f.char?.realmDir ?? matchCharDir(chars, name, realm)?.realmDir ?? null,
    emit: ctx.emit,
  });
  res.characters += counts.characters;
  res.snapshots += counts.snapshots;
  res.events += counts.events;
  res.items += counts.items;
  res.spells += counts.spells;
  res.warnings.push(...counts.warnings.map((w) => `${f.rel}: ${w}`));
}

function ingestThirdPartyFile(bytes: Uint8Array, f: SvFile, reader: ThirdPartyReader, ctx: SavedContext): number {
  const values = parseSavedVariables(bytes, { only: reader.names, binary: reader.binary });
  const rctx: ReaderContext = {
    source: ctx.sourceId, account: f.account, char: f.char, capturedAt: Math.floor(f.mtimeMs / 1000), stripOtherPlayers: ctx.stripOtherPlayers,
  };
  const rows = reader.read(values, rctx).map((o) => ({ source: ctx.sourceId, addon: reader.addon, key: o.key, capturedAt: rctx.capturedAt, data: o.data }));
  ctx.store.transaction(() => ctx.store.replaceThirdParty(ctx.sourceId, reader.addon, reader.keyPrefix(rctx), rows));
  return rows.length;
}
