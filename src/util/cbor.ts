// Minimal CBOR (RFC 8949) decoder for blobs some addons (Auctionator) store inside Lua strings.
// Supports the major types those addons emit; rejects indefinite lengths and oversize input.

export type CborValue = null | undefined | boolean | number | string | Uint8Array | CborValue[] | { [key: string]: CborValue };

export class CborError extends Error {
  override name = "CborError";
}

const utf8 = new TextDecoder("utf-8", { fatal: false });

export interface CborOptions {
  /** Decode byte strings as UTF-8 text. Lua CBOR libraries encode every Lua string as a byte string. */
  bytesAsText?: boolean;
  maxDepth?: number;
}

export function decodeCbor(bytes: Uint8Array, opts: CborOptions = {}): CborValue {
  const maxDepth = opts.maxDepth ?? 64;
  const bytesAsText = opts.bytesAsText === true;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 0;
  const need = (n: number) => { if (pos + n > bytes.length) throw new CborError("truncated CBOR"); };
  const readLen = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) { need(1); return bytes[pos++]!; }
    if (info === 25) { need(2); const v = view.getUint16(pos); pos += 2; return v; }
    if (info === 26) { need(4); const v = view.getUint32(pos); pos += 4; return v; }
    if (info === 27) { need(8); const v = Number(view.getBigUint64(pos)); pos += 8; return v; }
    throw new CborError("unsupported CBOR length");
  };
  const item = (depth: number): CborValue => {
    if (depth > maxDepth) throw new CborError("CBOR nesting too deep");
    need(1);
    const b = bytes[pos++]!;
    const major = b >> 5, info = b & 31;
    switch (major) {
      case 0: return readLen(info);
      case 1: return -1 - readLen(info);
      case 2: {
        const n = readLen(info);
        need(n);
        const v = bytesAsText ? utf8.decode(bytes.subarray(pos, pos + n)) : bytes.slice(pos, pos + n);
        pos += n;
        return v;
      }
      case 3: { const n = readLen(info); need(n); const v = utf8.decode(bytes.subarray(pos, pos + n)); pos += n; return v; }
      case 4: {
        const n = readLen(info);
        if (n > bytes.length - pos) throw new CborError("CBOR array too long");
        const arr: CborValue[] = [];
        for (let i = 0; i < n; i++) arr.push(item(depth + 1));
        return arr;
      }
      case 5: {
        const n = readLen(info);
        if (n > bytes.length - pos) throw new CborError("CBOR map too long");
        const obj: { [key: string]: CborValue } = {};
        for (let i = 0; i < n; i++) {
          const k = item(depth + 1);
          const v = item(depth + 1);
          if (typeof k === "string" || typeof k === "number" || typeof k === "boolean") obj[String(k)] = v;
        }
        return obj;
      }
      case 6: readLen(info); return item(depth + 1); // tags: ignore, keep the value
      default: {
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        if (info === 23) return undefined;
        if (info === 25) { need(2); const v = halfToFloat(view.getUint16(pos)); pos += 2; return v; }
        if (info === 26) { need(4); const v = view.getFloat32(pos); pos += 4; return v; }
        if (info === 27) { need(8); const v = view.getFloat64(pos); pos += 8; return v; }
        throw new CborError("unsupported CBOR simple value");
      }
    }
  };
  const v = item(0);
  if (pos !== bytes.length) throw new CborError("trailing CBOR data");
  return v;
}

function halfToFloat(h: number): number {
  const sign = h & 0x8000 ? -1 : 1, exp = (h >> 10) & 31, frac = h & 1023;
  if (exp === 0) return sign * 2 ** -14 * (frac / 1024);
  if (exp === 31) return frac ? NaN : sign * Infinity;
  return sign * 2 ** (exp - 15) * (1 + frac / 1024);
}
