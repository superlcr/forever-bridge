// Trial-run patrol: one read-only health check of a running `fb serve` (default http://127.0.0.1:47321).
// Reports what an operator needs to spot bugs: service and game state, live tail health, collector errors,
// stale or missing data, odd history patterns. Usage: bun scripts/patrol.ts [--url U] [--json]
export {};

const args = process.argv.slice(2);
const url = (args[args.indexOf("--url") + 1] && args.includes("--url")) ? args[args.indexOf("--url") + 1]! : "http://127.0.0.1:47321";
const asJson = args.includes("--json");

type Finding = { level: "bug" | "warn" | "info"; area: string; text: string };
const findings: Finding[] = [];
const note = (level: Finding["level"], area: string, text: string) => findings.push({ level, area, text });

async function get(cap: string, q: Record<string, string> = {}): Promise<any> {
  const qs = new URLSearchParams(q).toString();
  const r = await fetch(`${url}/v1/${cap}${qs ? "?" + qs : ""}`, { signal: AbortSignal.timeout(60_000) });
  return r.json();
}

let status: any;
try { status = await get("system.status"); } catch (e) {
  console.log(`fb serve not reachable at ${url}: ${(e as Error).message}`);
  process.exit(2);
}
const now = Date.now() / 1000;
const age = (iso: string | null | undefined) => (iso ? Math.round(now - Date.parse(iso) / 1000) : null);

const summary: Record<string, unknown> = { at: new Date().toISOString(), version: status.data?.version };
for (const s of status.data?.sources ?? []) {
  summary[`source ${s.id}`] = { capture: s.capture, gameRunning: s.gameRunning, error: s.error, lastSync: s.lastSync?.skipped ?? "read" };
  if (s.error) note("bug", "source", `${s.id}: ${s.error}`);
  if (s.gameError) note("warn", "source", `${s.id}: game check failed: ${s.gameError}`);
  for (const w of s.lastSync?.warnings ?? []) note("warn", "sync", `${s.id}: ${w}`);
  const l = s.live;
  if (s.capture === "live") {
    if (!l) note("bug", "live", `${s.id}: live capture configured but no tail running`);
    else {
      summary[`live ${s.id}`] = { lines: l.lines, records: l.records, droppedParts: l.droppedParts, resets: l.resets, lastRecordAgo: age(l.lastRecordAt), lastPollAgo: age(l.lastPollAt) };
      if (l.lastError) note("bug", "live", `${s.id}: ${l.lastError}`);
      if (l.droppedParts > 0) note("warn", "live", `${s.id}: ${l.droppedParts} multi-part records never completed`);
      for (const w of l.warnings ?? []) note("warn", "live", `${s.id}: ${w}`);
      const pollAgo = age(l.lastPollAt);
      if (pollAgo !== null && pollAgo > 30) note("bug", "live", `${s.id}: tail has not polled for ${pollAgo} s`);
      const recAgo = age(l.lastRecordAt);
      if (s.gameRunning && recAgo !== null && recAgo > 300) note("warn", "live", `${s.id}: game runs but no live record for ${recAgo} s (beat is 120 s)`);
      if (s.gameRunning && l.records === 0 && l.polls > 60) note("warn", "live", `${s.id}: game runs, no live record since serve start (addon live off?)`);
    }
  }
}

const chars = (await get("system.characters")).data ?? [];
summary.characters = chars.map((c: any) => `${c.name}-${c.realm ?? "?"} L${c.level} dir=${c.realmDir || "(none)"} seen ${age(c.lastSeen)}s ago`);
for (const c of chars) {
  if (!c.realmDir) note("warn", "character", `${c.name}: no WTF realm folder (per-character addon saves cannot be matched)`);
  if (/^Player-/.test(c.name)) note("bug", "character", `${c.key}: still a placeholder (no hello or player snapshot)`);
  const fr = await get("system.freshness", { char: c.key });
  // Errors are kept by the addon across reloads; only those since the current UI load are news. Older ones are
  // summarised once, and repeats of one error are folded into a count.
  const sess = (await get("activity.sessions", { char: c.key, limit: "1" })).data?.[0];
  const lastLoad = Math.max(Date.parse(sess?.start ?? "") || 0,
    ...((await get("raw.events", { char: c.key, stream: "session", limit: "1" })).data?.rows ?? []).map((r: any) => Date.parse(r.t) || 0));
  const errs: any[] = fr.data?.collectorErrors ?? [];
  const fresh = new Map<string, number>(); let old = 0;
  for (const e of errs) {
    if ((Date.parse(e.t) || 0) < lastLoad) { old++; continue; }
    const k = `collector ${e.kind} failed: ${e.err}${e.combat ? " (in combat)" : ""}`;
    fresh.set(k, (fresh.get(k) ?? 0) + 1);
  }
  for (const [k, n] of fresh) note("bug", "addon", `${c.name}: ${k}${n > 1 ? ` (x${n})` : ""}`);
  if (old) note("info", "addon", `${c.name}: ${old} collector errors from before the last login/reload (already handled or stale)`);
  const snaps = fr.data?.snapshots ?? [];
  const hidden = snaps.filter((s: any) => s.hidden).map((s: any) => s.kind);
  if (hidden.length) note("info", "addon", `${c.name}: hidden by the client: ${hidden.join(", ")}`);
  summary[`snapshots ${c.name}`] = snaps.length;
  const streams: any[] = fr.data?.streams ?? [];
  summary[`streams ${c.name}`] = Object.fromEntries(streams.map((s) => [s.stream, s.count]));
  // Odd history patterns worth a look.
  const zones = (await get("activity.zones", { char: c.key, limit: "200" })).data ?? [];
  const recent = zones.filter((z: any) => (age(z.t) ?? 1e9) < 1800);
  if (recent.length > 30) note("warn", "history", `${c.name}: ${recent.length} zone rows in 30 min (flapping?)`);
  const sessions = (await get("activity.sessions", { char: c.key, limit: "5" })).data ?? [];
  for (const s of sessions) {
    if (s.endedBy === "logout" && s.moneyChange && Math.abs(s.moneyChange.copper) > 0 && s.income?.copper === 0 && s.net?.copper === 0 && Math.abs(s.moneyChange.copper) > 1e6)
      note("warn", "history", `${c.name}: session ${s.start} money changed ${s.moneyChange.gold} with no money rows`);
    if (!s.zone) note("info", "history", `${c.name}: session ${s.start} has no zone`);
  }
  const loot = (await get("economy.loot", { char: c.key, limit: "50" })).data ?? [];
  const unnamed = loot.filter((l: any) => !l.name);
  if (unnamed.length) note("warn", "items", `${c.name}: ${unnamed.length}/${loot.length} recent loot rows have no item name in the cache`);
}

// Every capability must answer without an internal error.
const catalog = (await (await fetch(`${url}/v1`)).json()) as any;
const list: any[] = Array.isArray(catalog.data) ? catalog.data : (catalog.capabilities ?? []);
const counts = { ok: 0, missing: 0, error: 0 };
const needs: Record<string, Record<string, string>> = { "inventory.search": { q: "药" }, "items.search": { q: "药" }, "items.info": { ids: "6948" }, "spells.info": { ids: "133" }, "raw.snapshot": { kind: "player" }, "raw.versions": { kind: "player" } };
const missing: string[] = [];
for (const c of list) {
  if (c.name === "system.sync" || c.name === "professions.reagents") continue;
  const r = await get(c.name, needs[c.name] ?? {});
  if (!r.ok) { counts.error++; if (r.error?.code === "internal") note("bug", "capability", `${c.name}: ${r.error.message}`); else missing.push(`${c.name} (${r.error?.code})`); }
  else if (r.freshness === "missing") { counts.missing++; missing.push(c.name); }
  else counts.ok++;
}
summary.capabilities = { total: list.length, ...counts };
summary.noData = missing;

if (asJson) { console.log(JSON.stringify({ summary, findings }, null, 2)); process.exit(0); }
for (const [k, v] of Object.entries(summary)) console.log(`${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`);
const order = { bug: 0, warn: 1, info: 2 } as const;
findings.sort((a, b) => order[a.level] - order[b.level]);
console.log(findings.length ? "\nfindings:" : "\nfindings: none");
for (const f of findings) console.log(`  [${f.level}] ${f.area}: ${f.text}`);
