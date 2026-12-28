// Safe resolution of wowRoot-relative paths. Used by the local source and the rpc server.
import { realpathSync } from "node:fs";
import { isAbsolute, join, relative, sep } from "node:path";

export class PathError extends Error {
  override name = "PathError";
  constructor(message: string, readonly code: "bad_path" | "outside_root" = "bad_path") {
    super(message);
  }
}

/** Validate a "/"-separated relative path: no absolute paths, drive letters, "..", NUL or backslashes. */
export function normalizeRel(rel: string): string[] {
  if (typeof rel !== "string") throw new PathError("path must be a string");
  if (rel.includes("\0")) throw new PathError("path contains NUL");
  if (rel.includes("\\")) throw new PathError("path must use / separators");
  if (rel.startsWith("/") || /^[A-Za-z]:/.test(rel) || isAbsolute(rel)) throw new PathError("absolute paths are not allowed");
  const parts = rel.split("/").filter((p) => p !== "" && p !== ".");
  if (parts.some((p) => p === "..")) throw new PathError("\"..\" is not allowed");
  return parts;
}

/**
 * Resolve rel under root and verify via realpath that the target (or, if it does not exist,
 * its nearest existing ancestor) stays inside the real root. Returns null if nothing exists.
 */
export function resolveUnderRoot(root: string, rel: string): { path: string; exists: boolean } {
  const parts = normalizeRel(rel);
  const realRoot = realpathSync(root);
  const target = join(realRoot, ...parts);
  let probe = target;
  let exists = true;
  for (;;) {
    try {
      const real = realpathSync(probe);
      if (!isInside(realRoot, real)) throw new PathError("path escapes the root", "outside_root");
      return { path: exists ? real : target, exists };
    } catch (e) {
      if (e instanceof PathError) throw e;
      const code = (e as NodeJS.ErrnoException).code;
      if (code !== "ENOENT" && code !== "ENOTDIR") throw e;
      exists = false;
      const parent = join(probe, "..");
      if (parent === probe || !isInside(realRoot, parent)) return { path: target, exists: false };
      probe = parent;
    }
  }
}

function isInside(root: string, p: string): boolean {
  const r = relative(root, p);
  return r === "" || (!r.startsWith(".." + sep) && r !== ".." && !isAbsolute(r));
}
