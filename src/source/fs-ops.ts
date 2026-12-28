// Filesystem operations behind the Source interface, shared by the local source and the rpc server.
import { closeSync, fstatSync, openSync, readSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import type { FileEntry, FileStat } from "../core/types.ts";
import { PathError, resolveUnderRoot } from "../util/paths.ts";

/** Hard cap for one read call; larger files are read in several calls (see read-all.ts). */
export const MAX_READ = 8 * 1024 * 1024;

export function fsList(root: string, rel: string): FileEntry[] {
  const { path, exists } = resolveUnderRoot(root, rel);
  if (!exists) return [];
  const out: FileEntry[] = [];
  for (const d of readdirSync(path, { withFileTypes: true })) {
    try {
      // stat follows links; entries that escape the root are skipped rather than reported.
      const full = resolveUnderRoot(root, rel ? `${rel}/${d.name}` : d.name);
      if (!full.exists) continue;
      const st = statSync(full.path);
      out.push({ name: d.name, dir: st.isDirectory(), size: st.isDirectory() ? 0 : st.size, mtimeMs: Math.floor(st.mtimeMs) });
    } catch {
      continue;
    }
  }
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export function fsStat(root: string, rel: string): FileStat | null {
  const { path, exists } = resolveUnderRoot(root, rel);
  if (!exists) return null;
  const st = statSync(path);
  if (!st.isFile()) return null;
  return { size: st.size, mtimeMs: Math.floor(st.mtimeMs) };
}

export function fsRead(root: string, rel: string, offset = 0, length?: number): Uint8Array {
  if (!Number.isInteger(offset) || offset < 0) throw new PathError("offset must be a non-negative integer");
  if (length !== undefined && (!Number.isInteger(length) || length < 0)) throw new PathError("length must be a non-negative integer");
  const { path, exists } = resolveUnderRoot(root, rel);
  if (!exists) throw Object.assign(new Error(`not found: ${rel}`), { code: "ENOENT" });
  const fd = openSync(path, "r");
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) throw new PathError("not a regular file");
    const want = Math.min(length ?? MAX_READ, MAX_READ, Math.max(0, st.size - offset));
    const buf = new Uint8Array(want);
    let got = 0;
    while (got < want) {
      const n = readSync(fd, buf, got, want - got, offset + got);
      if (n === 0) break;
      got += n;
    }
    return got === want ? buf : buf.subarray(0, got);
  } finally {
    closeSync(fd);
  }
}

/** Flavor directories ("_forever_", "_classic_", ...) present under the root. */
export function fsFlavors(root: string): string[] {
  try {
    return readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && /^_[a-z0-9_]+_$/.test(d.name))
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
}

export function joinRel(...parts: string[]): string {
  return join(...parts).split(/[\\/]+/).filter(Boolean).join("/");
}
