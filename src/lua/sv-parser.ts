// Parser for WoW SavedVariables files. It never executes Lua: it only understands the
// data subset the client writes (top-level `Name = value` assignments of literals and tables),
// plus a few tolerant extras (comments, long strings, hex, inf/nan spellings).
//
// Byte input is decoded as Latin-1 so every byte survives; strings are re-decoded as UTF-8
// when they contain high bytes, unless the caller asked for binary strings (some addons store
// CBOR or compressed blobs in Lua strings, and those need the exact bytes).
import type { LuaKey, LuaTable, LuaValue } from "../core/types.ts";

export class LuaParseError extends Error {
  constructor(message: string, readonly offset: number, readonly line: number, readonly column: number) {
    super(`${message} at line ${line}, column ${column}`);
    this.name = "LuaParseError";
  }
}

export interface ParseOptions {
  /** Parse only these top-level names; others are skipped without building values. */
  only?: Iterable<string>;
  /**
   * Top-level names whose strings stay "binary": one char per byte (Latin-1), no UTF-8 decoding.
   * Only meaningful for Uint8Array input. Use latin1ToBytes() to recover the bytes.
   */
  binary?: Iterable<string>;
}

const utf8 = new TextDecoder("utf-8", { fatal: false });

/** Parse a whole SavedVariables file into its top-level assignments (later assignments win). */
export function parseSavedVariables(input: string | Uint8Array, opts: ParseOptions = {}): Map<string, LuaValue> {
  const p: Parser = typeof input === "string" ? new Parser(input, false) : new Parser(bytesToLatin1(input), true);
  const only = opts.only ? new Set(opts.only) : null;
  const binary = opts.binary ? new Set(opts.binary) : null;
  const out = new Map<string, LuaValue>();
  p.skipBom();
  for (;;) {
    p.skipSpace();
    if (p.i >= p.n) break;
    if (p.s.charCodeAt(p.i) === SEMI) { p.i++; continue; }
    const name = p.readName();
    if (name === null) p.fail("expected a top-level name");
    p.skipSpace();
    p.expect(EQ, "=");
    if (only === null || only.has(name)) {
      p.raw = binary !== null && binary.has(name);
      out.set(name, p.parseValue());
    } else p.skipValue();
  }
  return out;
}

/** Parse a single Lua literal expression (string, number, boolean, nil or table). */
export function parseLuaValue(text: string): LuaValue {
  const p = new Parser(text, false);
  p.skipBom();
  const v = p.parseValue();
  p.skipSpace();
  if (p.i < p.n) p.fail("unexpected trailing input");
  return v;
}

export function bytesToLatin1(b: Uint8Array): string {
  return Buffer.from(b.buffer, b.byteOffset, b.byteLength).toString("latin1");
}

export function latin1ToBytes(s: string): Uint8Array {
  return new Uint8Array(Buffer.from(s, "latin1"));
}

const SPACE = 32, TAB = 9, LF = 10, VT = 11, FF = 12, CR = 13, SEMI = 59, COMMA = 44, EQ = 61;
const DQUOTE = 34, SQUOTE = 39, BSLASH = 92, LBRACKET = 91, RBRACKET = 93, LBRACE = 123, RBRACE = 125;
const MINUS = 45, PLUS = 43, DOT = 46, HASH = 35;

function isNameStart(c: number): boolean {
  return (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || c === 95;
}
function isNameChar(c: number): boolean {
  return isNameStart(c) || (c >= 48 && c <= 57);
}
function isDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}
function isSpace(c: number): boolean {
  return c === SPACE || c === LF || c === CR || c === TAB || c === VT || c === FF;
}
function hexVal(c: number): number {
  if (c >= 48 && c <= 57) return c - 48;
  if (c >= 97 && c <= 102) return c - 87;
  if (c >= 65 && c <= 70) return c - 55;
  return -1;
}
function hasHigh(s: string): boolean {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 127) return true;
  return false;
}

class Parser {
  i = 0;
  readonly n: number;
  /** Current value keeps strings as Latin-1 byte strings. */
  raw = false;
  /** s holds Latin-1 decoded bytes (true) or real Unicode text (false). */
  constructor(readonly s: string, readonly bytes: boolean) { this.n = s.length; }

  fail(msg: string): never {
    let line = 1, col = 1;
    for (let k = 0; k < this.i && k < this.n; k++) {
      if (this.s.charCodeAt(k) === LF) { line++; col = 1; } else col++;
    }
    throw new LuaParseError(msg, this.i, line, col);
  }

  skipBom(): void {
    const s = this.s;
    if (s.charCodeAt(0) === 0xfeff) this.i = 1;
    else if (this.bytes && s.charCodeAt(0) === 0xef && s.charCodeAt(1) === 0xbb && s.charCodeAt(2) === 0xbf) this.i = 3;
  }

  expect(code: number, what: string): void {
    if (this.s.charCodeAt(this.i) !== code) this.fail(`expected "${what}"`);
    this.i++;
  }

  /** Turn a string slice of the source into the value the caller sees. */
  text(str: string): string {
    return this.bytes && !this.raw && hasHigh(str) ? Buffer.from(str, "latin1").toString("utf8") : str;
  }

  /** Skip whitespace and comments. */
  skipSpace(): void {
    const s = this.s, n = this.n;
    let i = this.i;
    while (i < n) {
      const c = s.charCodeAt(i);
      if (isSpace(c)) { i++; continue; }
      if (c === MINUS && s.charCodeAt(i + 1) === MINUS) {
        i += 2;
        if (s.charCodeAt(i) === LBRACKET) {
          const level = this.longBracketLevel(i);
          if (level >= 0) { i = this.findLongClose(i + level + 2, level); continue; }
        }
        while (i < n && s.charCodeAt(i) !== LF) i++;
        continue;
      }
      break;
    }
    this.i = i;
  }

  /** If s[at] opens a long bracket `[==[`, return its level, else -1. */
  longBracketLevel(at: number): number {
    let j = at + 1, level = 0;
    while (this.s.charCodeAt(j) === EQ) { j++; level++; }
    return this.s.charCodeAt(j) === LBRACKET ? level : -1;
  }

  /** Return the index just after the matching `]==]`, starting the search at from. */
  findLongClose(from: number, level: number): number {
    const close = "]" + "=".repeat(level) + "]";
    const end = this.s.indexOf(close, from);
    if (end < 0) { this.i = from; this.fail("unterminated long bracket"); }
    return end + close.length;
  }

  readName(): string | null {
    const s = this.s, start = this.i;
    if (!isNameStart(s.charCodeAt(start))) return null;
    let i = start + 1;
    while (i < this.n && isNameChar(s.charCodeAt(i))) i++;
    this.i = i;
    return s.slice(start, i);
  }

  parseValue(): LuaValue {
    this.skipSpace();
    const c = this.s.charCodeAt(this.i);
    if (c === LBRACE) return this.parseTable();
    if (c === DQUOTE || c === SQUOTE) return this.parseQuoted(c);
    if (c === LBRACKET) {
      const level = this.longBracketLevel(this.i);
      if (level >= 0) return this.parseLongString(level);
      this.fail("unexpected \"[\"");
    }
    if (isDigit(c) || c === MINUS || c === PLUS || c === DOT) return this.parseNumber();
    if (isNameStart(c)) {
      const word = this.readName()!;
      switch (word) {
        case "true": return true;
        case "false": return false;
        case "nil": return null;
        case "inf": return Infinity;
        case "nan": return NaN;
      }
      this.i -= word.length;
      this.fail(`unexpected name "${word}"`);
    }
    if (this.i >= this.n) this.fail("unexpected end of input");
    this.fail("unexpected character");
  }

  parseTable(): LuaTable {
    const s = this.s;
    this.i++; // {
    const entries: Array<[LuaKey, LuaValue]> = [];
    let pos = 0;
    for (;;) {
      this.skipSpace();
      const c = s.charCodeAt(this.i);
      if (c === RBRACE) { this.i++; break; }
      if (this.i >= this.n) this.fail("unterminated table");
      if (c === LBRACKET && this.longBracketLevel(this.i) < 0) {
        this.i++;
        const key = this.parseValue();
        this.skipSpace();
        this.expect(RBRACKET, "]");
        this.skipSpace();
        this.expect(EQ, "=");
        if (key === null || typeof key === "object" || (typeof key === "number" && Number.isNaN(key))) {
          this.fail("invalid table key");
        }
        const value = this.parseValue();
        if (value !== null) entries.push([key, value]);
      } else if (isNameStart(c) && this.isNameAssignment()) {
        const key = this.readName()!;
        this.skipSpace();
        this.i++; // =
        const value = this.parseValue();
        if (value !== null) entries.push([key, value]);
      } else {
        // Positional values keep their slot even when nil so arrays with holes keep indices.
        entries.push([++pos, this.parseValue()]);
      }
      this.skipSpace();
      const sep = s.charCodeAt(this.i);
      if (sep === COMMA || sep === SEMI) { this.i++; continue; }
      if (sep === RBRACE) { this.i++; break; }
      this.fail("expected \",\" or \"}\" in table");
    }
    return { kind: "table", entries };
  }

  /** At a name inside a table: is it `name = value` (not `name == ...`)? */
  isNameAssignment(): boolean {
    const s = this.s;
    let j = this.i + 1;
    while (j < this.n && isNameChar(s.charCodeAt(j))) j++;
    while (j < this.n && isSpace(s.charCodeAt(j))) j++;
    return s.charCodeAt(j) === EQ && s.charCodeAt(j + 1) !== EQ;
  }

  parseNumber(): number {
    const s = this.s, start = this.i;
    let i = start, neg = false;
    const c0 = s.charCodeAt(i);
    if (c0 === MINUS || c0 === PLUS) { neg = c0 === MINUS; i++; }
    // `- 5` style spacing is valid Lua for unary minus; tolerate it.
    while (s.charCodeAt(i) === SPACE) i++;
    if (isNameStart(s.charCodeAt(i))) {
      this.i = i;
      const word = this.readName()!.toLowerCase();
      if (word === "inf" || word === "infinity") return neg ? -Infinity : Infinity;
      if (word === "nan") return NaN;
      this.i = start;
      this.fail("malformed number");
    }
    if (s.charCodeAt(i) === 48 && (s.charCodeAt(i + 1) | 32) === 120) {
      i += 2;
      let v = 0, digits = 0;
      for (let h = hexVal(s.charCodeAt(i)); h >= 0; h = hexVal(s.charCodeAt(++i))) { v = v * 16 + h; digits++; }
      if (digits === 0) { this.i = start; this.fail("malformed hex number"); }
      this.i = i;
      return neg ? -v : v;
    }
    const numStart = i;
    while (isDigit(s.charCodeAt(i))) i++;
    if (s.charCodeAt(i) === DOT) {
      i++;
      // MSVC spellings written by some Windows builds: 1.#INF, -1.#IND, 1.#QNAN.
      if (s.charCodeAt(i) === HASH) {
        i++;
        const ws = i;
        while (isNameChar(s.charCodeAt(i))) i++;
        const tag = s.slice(ws, i).toUpperCase();
        this.i = i;
        if (tag.startsWith("INF")) return neg ? -Infinity : Infinity;
        return NaN;
      }
      while (isDigit(s.charCodeAt(i))) i++;
    }
    if ((s.charCodeAt(i) | 32) === 101) {
      i++;
      const sc = s.charCodeAt(i);
      if (sc === PLUS || sc === MINUS) i++;
      while (isDigit(s.charCodeAt(i))) i++;
    }
    const v = i === numStart ? NaN : Number(s.slice(numStart, i));
    if (Number.isNaN(v)) { this.i = start; this.fail("malformed number"); }
    this.i = i;
    return neg ? -v : v;
  }

  parseQuoted(quote: number): string {
    const s = this.s, n = this.n;
    const start = ++this.i;
    let i = start;
    // Fast path: no escapes.
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c === quote) { this.i = i + 1; return this.text(s.slice(start, i)); }
      if (c === BSLASH || c === LF || c === CR) break;
      i++;
    }
    return this.parseQuotedSlow(quote, start, i);
  }

  private parseQuotedSlow(quote: number, start: number, from: number): string {
    const s = this.s, n = this.n;
    const parts: string[] = [s.slice(start, from)];
    // Escapes produce bytes. In byte mode the source is Latin-1 already, so bytes are chars and
    // the whole string is decoded once at the end. In text mode, runs of escaped bytes are
    // decoded together as UTF-8 so multi-byte sequences written as \ddd survive.
    let pending: number[] | null = null;
    const flush = () => { if (pending) { parts.push(utf8.decode(new Uint8Array(pending))); pending = null; } };
    const pushByte = (b: number) => {
      if (this.bytes || (b < 128 && pending === null)) parts.push(String.fromCharCode(b));
      else (pending ??= []).push(b);
    };
    let i = from;
    for (;;) {
      if (i >= n) { this.i = start - 1; this.fail("unterminated string"); }
      const c = s.charCodeAt(i);
      if (c === quote) { flush(); this.i = i + 1; return this.text(parts.join("")); }
      if (c === LF || c === CR) { this.i = i; this.fail("unescaped newline in string"); }
      if (c !== BSLASH) {
        let j = i + 1;
        while (j < n) { const d = s.charCodeAt(j); if (d === quote || d === BSLASH || d === LF || d === CR) break; j++; }
        flush();
        parts.push(s.slice(i, j));
        i = j;
        continue;
      }
      const e = s.charCodeAt(i + 1);
      i += 2;
      switch (e) {
        case 110: pushByte(10); break;  // n
        case 116: pushByte(9); break;   // t
        case 114: pushByte(13); break;  // r
        case 97: pushByte(7); break;    // a
        case 98: pushByte(8); break;    // b
        case 102: pushByte(12); break;  // f
        case 118: pushByte(11); break;  // v
        case BSLASH: case DQUOTE: case SQUOTE: pushByte(e); break;
        case LF: pushByte(10); if (s.charCodeAt(i) === CR) i++; break;
        case CR: pushByte(10); if (s.charCodeAt(i) === LF) i++; break;
        case 120: { // x
          const h1 = hexVal(s.charCodeAt(i)), h2 = hexVal(s.charCodeAt(i + 1));
          if (h1 < 0 || h2 < 0) { this.i = i; this.fail("bad hex escape"); }
          pushByte(h1 * 16 + h2);
          i += 2;
          break;
        }
        case 122: // z: skip following whitespace
          while (i < n && isSpace(s.charCodeAt(i))) i++;
          break;
        case 117: { // u{XXX}
          const close = s.charCodeAt(i) === LBRACE ? s.indexOf("}", i) : -1;
          const cp = close > 0 ? parseInt(s.slice(i + 1, close), 16) : NaN;
          if (!Number.isFinite(cp) || cp > 0x10ffff) { this.i = i; this.fail("bad unicode escape"); }
          const encoded = Buffer.from(String.fromCodePoint(cp), "utf8");
          for (const b of encoded) pushByte(b);
          i = close + 1;
          break;
        }
        default: {
          if (!isDigit(e)) { this.i = i - 2; this.fail("invalid escape"); }
          let v = e - 48;
          for (let k = 0; k < 2 && isDigit(s.charCodeAt(i)); k++) v = v * 10 + s.charCodeAt(i++) - 48;
          if (v > 255) { this.i = i; this.fail("decimal escape too large"); }
          pushByte(v);
        }
      }
    }
  }

  parseLongString(level: number): string {
    let i = this.i + level + 2;
    const s = this.s;
    // A newline right after the opening bracket is not part of the string.
    const c = s.charCodeAt(i);
    if (c === CR) { i++; if (s.charCodeAt(i) === LF) i++; }
    else if (c === LF) { i++; if (s.charCodeAt(i) === CR) i++; }
    const end = this.findLongClose(i, level);
    this.i = end;
    return this.text(s.slice(i, end - level - 2).replace(/\r\n?/g, "\n"));
  }

  /** Skip one value without building it (used for top-level names that were not requested). */
  skipValue(): void {
    this.skipSpace();
    if (this.s.charCodeAt(this.i) !== LBRACE) { this.parseValue(); return; }
    const s = this.s, n = this.n;
    let i = this.i, depth = 0;
    while (i < n) {
      const c = s.charCodeAt(i);
      if (c === LBRACE) { depth++; i++; }
      else if (c === RBRACE) { i++; if (--depth === 0) { this.i = i; return; } }
      else if (c === DQUOTE || c === SQUOTE) {
        i++;
        while (i < n) {
          const d = s.charCodeAt(i);
          if (d === BSLASH) i += 2;
          else if (d === c) { i++; break; }
          else i++;
        }
      } else if (c === MINUS && s.charCodeAt(i + 1) === MINUS) {
        this.i = i;
        this.skipSpace();
        i = this.i;
      } else if (c === LBRACKET) {
        const level = this.longBracketLevel(i);
        i = level >= 0 ? this.findLongClose(i + level + 2, level) : i + 1;
      } else i++;
    }
    this.i = n;
    this.fail("unterminated table");
  }
}
