// Small structural JSON diff: objects by key, arrays by index. Paths use dots and [i].

export interface DiffEntry { path: string; op: "add" | "remove" | "change"; before?: unknown; after?: unknown }

export function jsonDiff(before: unknown, after: unknown, maxEntries = 500): { changes: DiffEntry[]; truncated: boolean } {
  const changes: DiffEntry[] = [];
  let truncated = false;
  const push = (e: DiffEntry) => { if (changes.length >= maxEntries) truncated = true; else changes.push(e); };
  const walk = (a: unknown, b: unknown, path: string): void => {
    if (truncated) return;
    if (Object.is(a, b)) return;
    if (Array.isArray(a) && Array.isArray(b)) {
      const n = Math.max(a.length, b.length);
      for (let i = 0; i < n; i++) {
        const p = `${path}[${i}]`;
        if (i >= a.length) push({ path: p, op: "add", after: b[i] });
        else if (i >= b.length) push({ path: p, op: "remove", before: a[i] });
        else walk(a[i], b[i], p);
      }
      return;
    }
    if (isPlain(a) && isPlain(b)) {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const k of [...keys].sort()) {
        const p = path ? `${path}.${k}` : k;
        if (!(k in a)) push({ path: p, op: "add", after: b[k] });
        else if (!(k in b)) push({ path: p, op: "remove", before: a[k] });
        else walk(a[k], b[k], p);
      }
      return;
    }
    push({ path: path || "$", op: "change", before: a, after: b });
  };
  walk(before, after, "");
  return { changes, truncated };
}

function isPlain(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
