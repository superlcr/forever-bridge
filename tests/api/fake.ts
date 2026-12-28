// In-memory StoreReader and Bridge for capability and interface tests.
import type {
  Bridge, BridgeEvent, CharacterRow, Config, EventQuery, EventRow, GameRunning, ItemInfo, SnapshotRow,
  SourceState, SpellInfo, StoreReader, SyncReport, ThirdPartyRow,
} from "../../src/core/types.ts";

export interface FakeData {
  characters: CharacterRow[];
  snapshots: SnapshotRow[];
  versions?: SnapshotRow[];
  events: EventRow[];
  items: ItemInfo[];
  spells: SpellInfo[];
  thirdParty: ThirdPartyRow[];
  sourceStates: SourceState[];
}

export class FakeStore implements StoreReader {
  constructor(readonly d: FakeData) {}
  characters() { return [...this.d.characters]; }
  resolveCharacter(sel?: string) {
    const chars = [...this.d.characters].sort((a, b) => b.lastSeen - a.lastSeen);
    if (sel === undefined) return chars[0] ?? null;
    return chars.find((c) => c.key === sel || c.name === sel || `${c.name}-${c.realm}` === sel) ?? null;
  }
  snapshot(char: string, kind: string) { return this.d.snapshots.find((s) => s.char === char && s.kind === kind) ?? null; }
  snapshots(char: string, prefix?: string) { return this.d.snapshots.filter((s) => s.char === char && (!prefix || s.kind.startsWith(prefix))); }
  versions(char: string, kind: string, limit = 50) {
    return (this.d.versions ?? []).filter((s) => s.char === char && s.kind === kind).sort((a, b) => b.changedAt - a.changedAt).slice(0, limit);
  }
  events(q: EventQuery) {
    const streams = q.stream === undefined ? null : Array.isArray(q.stream) ? q.stream : [q.stream];
    let rows = this.d.events.filter((e) => e.char === q.char && (!streams || streams.includes(e.stream))
      && (q.since === undefined || e.t >= q.since) && (q.until === undefined || e.t <= q.until));
    rows.sort((a, b) => a.t - b.t || a.seq - b.seq);
    if (q.order === "desc") rows = rows.reverse();
    const total = rows.length;
    const offset = q.offset ?? 0;
    return { rows: rows.slice(offset, offset + (q.limit ?? 100)), total };
  }
  streams(char: string) {
    const m = new Map<string, { stream: string; count: number; first: number; last: number }>();
    for (const e of this.d.events.filter((x) => x.char === char)) {
      const s = m.get(e.stream) ?? { stream: e.stream, count: 0, first: e.t, last: e.t };
      s.count++; s.first = Math.min(s.first, e.t); s.last = Math.max(s.last, e.t);
      m.set(e.stream, s);
    }
    return [...m.values()];
  }
  item(id: number) { return this.d.items.find((i) => i.id === id) ?? null; }
  items(ids: number[]) { const m = new Map<number, ItemInfo>(); for (const id of ids) { const i = this.item(id); if (i) m.set(id, i); } return m; }
  searchItems(text: string, limit = 50) { return this.d.items.filter((i) => i.name?.includes(text)).slice(0, limit); }
  spell(id: number) { return this.d.spells.find((s) => s.id === id) ?? null; }
  thirdParty(addon: string, key: string, source?: string) { return this.d.thirdParty.find((r) => r.addon === addon && r.key === key && (!source || r.source === source)) ?? null; }
  thirdPartyList() { return this.d.thirdParty.map(({ data: _d, ...rest }) => rest); }
  sourceStates() { return this.d.sourceStates; }
}

export class FakeBridge implements Bridge {
  readonly store: FakeStore;
  ensureFreshCalls = 0;
  syncCalls: Array<{ source?: string; force?: boolean } | undefined> = [];
  syncResult: SyncReport[] = [];
  private subs = new Set<(e: BridgeEvent) => void>();
  constructor(readonly config: Config, data: FakeData) { this.store = new FakeStore(data); }
  async sync(opts?: { source?: string; force?: boolean }) { this.syncCalls.push(opts); return this.syncResult; }
  async ensureFresh() { this.ensureFreshCalls++; }
  async gameRunning(): Promise<GameRunning[]> { return this.store.sourceStates().map((s) => s.game ?? { running: true, names: [], checkedAt: 0 }); }
  async start() {}
  async stop() {}
  subscribe(fn: (e: BridgeEvent) => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  emit(e: BridgeEvent) { for (const fn of this.subs) fn(e); }
  subscribers() { return this.subs.size; }
  liveStatus() { return []; }
}

export function testConfig(over: Partial<Config> = {}): Config {
  return {
    sources: [{ id: "pc", kind: "local", wowRoot: "/tmp/wow", flavor: "_forever_", capture: "offline", offlineWatch: false, processNames: ["Wow.exe"] }],
    http: { host: "127.0.0.1", port: 0, token: null },
    dataDir: "/tmp/fb-test-data",
    mcp: { tools: "grouped" },
    privacy: { stripOtherPlayers: true },
    ...over,
  };
}
