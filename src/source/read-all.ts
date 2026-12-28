// Read a whole file through a Source, in chunks no larger than the per-call limit.
import type { Source } from "../core/types.ts";
import { MAX_READ } from "./fs-ops.ts";

/** Upper bound for a whole-file read; SavedVariables beyond this are refused rather than loaded. */
export const MAX_FILE = 256 * 1024 * 1024;

export async function readAll(source: Source, rel: string, size?: number): Promise<Uint8Array> {
  const expected = size ?? (await source.stat(rel))?.size ?? 0;
  if (expected > MAX_FILE) throw new Error(`${rel} is larger than ${MAX_FILE} bytes`);
  const chunks: Uint8Array[] = [];
  let offset = 0;
  for (;;) {
    const chunk = await source.read(rel, offset, MAX_READ);
    if (chunk.length === 0) break;
    chunks.push(chunk);
    offset += chunk.length;
    if (offset > MAX_FILE) throw new Error(`${rel} is larger than ${MAX_FILE} bytes`);
    // The file may grow while we read; stop at the size seen at stat time once a short read happens.
    if (chunk.length < MAX_READ && offset >= expected) break;
  }
  if (chunks.length === 1) return chunks[0]!;
  const out = new Uint8Array(offset);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out;
}
