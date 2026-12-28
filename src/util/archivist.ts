// Decoder for the Archivist format used by Journalator: LibDeflate "printable" encoding,
// raw DEFLATE, then a LibSerialize (v1/v2) byte image. Read-only; bounded output size.
import { inflateRawSync } from "node:zlib";

export type LsValue = null | boolean | number | string | LsTable;
/** LibSerialize tables keep Lua semantics: integer keys 1..n for the array part, any literal key otherwise. */
export type LsTable = Map<string | number | boolean, LsValue>;

export class ArchiveError extends Error {
  override name = "ArchiveError";
}

const ALPHABET = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789()";
const ALPHA_INDEX = new Int8Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i++) ALPHA_INDEX[ALPHABET.charCodeAt(i)] = i;

export const MAX_ARCHIVE_IMAGE = 32 * 1024 * 1024;

/** LibDeflate:DecodeForPrint: 6 bits per character, little-endian bit packing. */
export function decodePrintable(text: string): Uint8Array {
  const s = text.trim();
  const out = new Uint8Array(Math.floor((s.length * 6) / 8));
  let bits = 0, width = 0, o = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    const v = c < 128 ? ALPHA_INDEX[c]! : -1;
    if (v < 0) throw new ArchiveError("invalid printable character");
    bits |= v << width;
    width += 6;
    if (width >= 8) { out[o++] = bits & 255; bits >>>= 8; width -= 8; }
  }
  return out.subarray(0, o);
}

export function decodeArchivist(text: string): LsValue {
  const packed = decodePrintable(text);
  let image: Uint8Array;
  try {
    image = inflateRawSync(packed, { maxOutputLength: MAX_ARCHIVE_IMAGE });
  } catch (e) {
    throw new ArchiveError(`inflate failed: ${(e as Error).message}`);
  }
  return deserialize(image);
}

const latin1 = new TextDecoder("latin1");
const utf8 = new TextDecoder("utf-8", { fatal: false });

/** LibSerialize image -> values. Strings are decoded as UTF-8 (WoW text is UTF-8). */
export function deserialize(image: Uint8Array): LsValue {
  const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
  let pos = 0;
  const strings: string[] = [];
  const tables: LsTable[] = [];
  const need = (n: number) => { if (pos + n > image.length) throw new ArchiveError("truncated LibSerialize image"); };
  const uint = (n: number): number => {
    need(n);
    let v = 0;
    for (let i = 0; i < n; i++) v = v * 256 + image[pos++]!;
    return v;
  };
  const str = (n: number): string => {
    need(n);
    const bytes = image.subarray(pos, pos + n);
    pos += n;
    let s = utf8.decode(bytes);
    if (s.includes("\uFFFD")) s = latin1.decode(bytes);
    if (n > 2) strings.push(s);
    return s;
  };
  const table = (arrayCount: number, mapCount: number, depth: number): LsTable => {
    if (arrayCount + mapCount > image.length - pos) throw new ArchiveError("table larger than image");
    const t: LsTable = new Map();
    tables.push(t);
    for (let i = 1; i <= arrayCount; i++) t.set(i, value(depth + 1));
    for (let i = 0; i < mapCount; i++) {
      const k = value(depth + 1);
      const v = value(depth + 1);
      if (typeof k === "string" || typeof k === "number" || typeof k === "boolean") t.set(k, v);
    }
    return t;
  };
  const ref = <T>(list: T[], width: number): T => {
    const idx = uint(width);
    if (idx < 1 || idx > list.length) throw new ArchiveError("invalid LibSerialize reference");
    return list[idx - 1]!;
  };
  const value = (depth: number): LsValue => {
    if (depth > 100) throw new ArchiveError("LibSerialize nesting too deep");
    const tag = uint(1);
    if (tag & 1) return tag >> 1;
    if (tag & 2) {
      const kind = (tag >> 2) & 3, count = tag >> 4;
      if (kind === 0) return str(count);
      if (kind === 1) return table(0, count, depth);
      if (kind === 2) return table(count, 0, depth);
      return table((count % 4) + 1, Math.floor(count / 4) + 1, depth);
    }
    if (tag & 4) {
      const n = uint(1) * 16 + (tag >> 4);
      return tag & 8 ? -n : n;
    }
    const kind = tag >> 3;
    if (kind === 0) return null;
    if (kind <= 8) {
      const n = uint([2, 3, 4, 7][(kind - 1) >> 1]!);
      return kind % 2 ? n : -n;
    }
    if (kind === 9) { need(8); const f = view.getFloat64(pos); pos += 8; return f; }
    if (kind === 10 || kind === 11) {
      const len = uint(1);
      need(len);
      const f = Number(latin1.decode(image.subarray(pos, pos + len)));
      pos += len;
      return kind === 10 ? f : -f;
    }
    if (kind === 12 || kind === 13) return kind === 12;
    const group = Math.floor((kind - 14) / 3), width = ((kind - 14) % 3) + 1;
    switch (group) {
      case 0: return str(uint(width));
      case 1: return table(0, uint(width), depth);
      case 2: return table(uint(width), 0, depth);
      case 3: { const a = uint(width), m = uint(width); return table(a, m, depth); }
      case 4: return ref(strings, width);
      case 5: return ref(tables, width);
    }
    throw new ArchiveError(`unknown LibSerialize tag ${tag}`);
  };
  const version = uint(1);
  if (version !== 1 && version !== 2) throw new ArchiveError("unsupported LibSerialize version");
  const result = value(0);
  if (pos !== image.length) throw new ArchiveError("trailing LibSerialize data");
  return result;
}

/** Plain-JS view of a LibSerialize value: dense 1..n tables become arrays. */
export function lsToJs(v: LsValue): unknown {
  if (!(v instanceof Map)) return v;
  const n = v.size;
  let dense = n > 0;
  for (let i = 1; dense && i <= n; i++) if (!v.has(i)) dense = false;
  if (dense) {
    const arr: unknown[] = [];
    for (let i = 1; i <= n; i++) arr.push(lsToJs(v.get(i)!));
    return arr;
  }
  const obj: Record<string, unknown> = {};
  for (const [k, val] of v) obj[String(k)] = lsToJs(val);
  return obj;
}
