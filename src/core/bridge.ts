// Bridge: owns sources, the store, offline sync and the live / offlineWatch loops.
import { join } from "node:path";
import type { Bridge, BridgeEvent, Config, GameRunning, LiveStatus, Source, SourceConfig, SourceHello, SyncReport } from "./types.ts";
import { LiveRunner } from "../ingest/live-runner.ts";
import { collectSvFiles, ingestChangedFiles } from "../ingest/saved.ts";
import { isUnavailable } from "../source/errors.ts";
import { createSource } from "../source/factory.ts";
import { Store } from "../store/db.ts";
import { discoverLayout, matchCharDir } from "../wow/layout.ts";

export interface BridgeOptions {
  /** Database file; default <dataDir>/fb.sqlite. ":memory:" for tests. */
  dbPath?: string;
  /** Replace the source built for a config entry (tests, or a pre-built ssh source). */
  sourceFactory?: (cfg: SourceConfig) => Source;
  livePollMs?: number;
  /** Live mode re-checks SavedVariables every this many ms. */
  liveSvCheckMs?: number;
  /** Live sources: how often (s) the game-running status is refreshed for status and SSE. Default 15. */
  liveGameCheckSeconds?: number;
  watchPollMs?: number;
}

interface SourceSlot {
  cfg: SourceConfig;
  source: Source;
  hello: SourceHello | null;
  lastGame: GameRunning | null;
  lastSyncAt: number | null;
  /** Serializes work on one source. */
  chain: Promise<unknown>;
  live: LiveRunner | null;
  /** Last error thrown by a live tick (e.g. ssh dropped), cleared by the next good tick. */
  liveError: string | null;
}

const nowS = () => Math.floor(Date.now() / 1000);

export class BridgeImpl implements Bridge {
  readonly store: Store;
  private readonly slots = new Map<string, SourceSlot>();
  private readonly listeners = new Set<(e: BridgeEvent) => void>();
  private timers: Array<ReturnType<typeof setTimeout>> = [];
  private running = false;
  private freshInFlight: Promise<void> | null = null;

  constructor(readonly config: Config, private readonly opts: BridgeOptions = {}) {
    this.store = new Store(opts.dbPath ?? join(config.dataDir, "fb.sqlite"));
    for (const cfg of config.sources) {
      const source = opts.sourceFactory ? opts.sourceFactory(cfg) : createSource(cfg);
      this.store.registerSource(cfg.id, cfg.kind, cfg.capture);
      this.slots.set(cfg.id, { cfg, source, hello: null, lastGame: null, lastSyncAt: null, chain: Promise.resolve(), live: null, liveError: null });
    }
    for (const st of this.store.sourceStates()) {
      const slot = this.slots.get(st.id);
      if (slot) slot.lastSyncAt = st.lastSyncAt;
    }
  }

  subscribe(fn: (e: BridgeEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit = (e: BridgeEvent): void => {
    for (const fn of this.listeners) {
      try { fn(e); } catch { /* a listener must not break ingest */ }
    }
  };

  private selected(source?: string): SourceSlot[] {
    if (source === undefined) return [...this.slots.values()];
    const s = this.slots.get(source);
    if (!s) throw new Error(`unknown source "${source}"`);
    return [s];
  }

  private serial<T>(slot: SourceSlot, fn: () => Promise<T>): Promise<T> {
    const next = slot.chain.then(fn, fn);
    slot.chain = next.catch(() => undefined);
    return next;
  }

  async sync(opts: { source?: string; force?: boolean } = {}): Promise<SyncReport[]> {
    const slots = this.selected(opts.source);
    return Promise.all(slots.map((s) => this.serial(s, () => this.syncSlot(s, { force: opts.force === true, checkGame: true }))));
  }

  async ensureFresh(maxAgeSeconds = 30): Promise<void> {
    if (this.freshInFlight) return this.freshInFlight;
    const stale = [...this.slots.values()].filter((s) => s.lastSyncAt === null || nowS() - s.lastSyncAt >= maxAgeSeconds);
    if (!stale.length) return;
    this.freshInFlight = Promise.all(stale.map((s) => this.serial(s, () => this.syncSlot(s, { force: false, checkGame: true }))))
      .then(() => undefined)
      .finally(() => { this.freshInFlight = null; });
    return this.freshInFlight;
  }

  async gameRunning(source?: string): Promise<GameRunning[]> {
    return Promise.all(this.selected(source).map((s) => this.checkGame(s)));
  }

  private async checkGame(slot: SourceSlot): Promise<GameRunning> {
    let g: GameRunning;
    try {
      g = await slot.source.gameRunning();
    } catch (e) {
      g = { running: true, names: [], checkedAt: nowS(), error: (e as Error).message };
    }
    if (typeof g.running !== "boolean") g = { running: true, names: [], checkedAt: nowS(), error: "invalid gameRunning reply" };
    const changed = slot.lastGame === null || slot.lastGame.running !== g.running;
    slot.lastGame = g;
    this.store.setGame(slot.cfg.id, g);
    if (changed) this.emit({ type: "game", source: slot.cfg.id, running: g.running });
    return g;
  }

  /** One sync of one source. checkGame=false only for live sources, whose capture is allowed while playing. */
  private async syncSlot(slot: SourceSlot, o: { force: boolean; checkGame: boolean }): Promise<SyncReport> {
    const { cfg, source } = slot;
    const report: SyncReport = {
      source: cfg.id, startedAt: nowS(), finishedAt: 0, skipped: null, filesRead: [], snapshots: 0, events: 0, characters: 0, thirdParty: 0, warnings: [],
    };
    let error: string | null = null;
    try {
      if (!slot.hello) {
        slot.hello = await source.hello();
        this.store.setHello(cfg.id, slot.hello);
      }
      if (o.checkGame) {
        const g = await this.checkGame(slot);
        if (g.error) report.warnings.push(g.error);
        // Offline rule: a running (or unknown) client means no game file is touched.
        if (g.running && cfg.capture !== "live") {
          report.skipped = "game_running";
          return this.finish(slot, report, null);
        }
      }
      const layout = await discoverLayout(source, cfg.flavor, cfg.account);
      const files = await collectSvFiles(source, layout);
      const r = await ingestChangedFiles(source, files, {
        store: this.store, sourceId: cfg.id, layout, force: o.force, stripOtherPlayers: this.config.privacy.stripOtherPlayers, emit: this.emit,
      });
      Object.assign(report, { filesRead: r.filesRead, snapshots: r.snapshots, events: r.events, characters: r.characters, thirdParty: r.thirdParty });
      report.warnings.push(...r.warnings);
      if (!r.filesRead.length) report.skipped = "unchanged";
    } catch (e) {
      error = (e as Error).message;
      report.warnings.push(error);
      report.skipped = "source_unavailable";
      if (!isUnavailable(e)) error = `sync failed: ${error}`;
    }
    return this.finish(slot, report, error);
  }

  private async finish(slot: SourceSlot, report: SyncReport, error: string | null): Promise<SyncReport> {
    report.finishedAt = nowS();
    slot.lastSyncAt = report.finishedAt;
    this.store.setSyncResult(slot.cfg.id, report, error);
    // Offline ssh: do not keep a connection to the game PC open between queries.
    if (slot.cfg.capture === "offline" && slot.cfg.kind === "ssh") await slot.source.close().catch(() => undefined);
    this.emit({ type: "sync", report });
    return report;
  }

  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    for (const slot of this.slots.values()) {
      if (slot.cfg.capture === "live") this.loop(slot, this.opts.livePollMs ?? 1000, () => this.liveTick(slot));
      else if (slot.cfg.offlineWatch) this.loop(slot, this.opts.watchPollMs ?? 60_000, () => this.syncSlot(slot, { force: false, checkGame: true }).then(() => false));
    }
  }

  /** Run tick repeatedly; a tick returning true (backlog) runs again immediately. */
  private loop(slot: SourceSlot, intervalMs: number, tick: () => Promise<boolean>): void {
    const run = async () => {
      if (!this.running) return;
      let again = false;
      try {
        again = await this.serial(slot, tick);
        slot.liveError = null;
      } catch (e) {
        slot.liveError = (e as Error).message;
        this.store.setSourceError(slot.cfg.id, (e as Error).message);
      }
      if (!this.running) return;
      const t = setTimeout(run, again ? 0 : intervalMs);
      this.timers = this.timers.filter((x) => x !== t).concat(t);
    };
    const t = setTimeout(run, 0);
    this.timers.push(t);
  }

  liveStatus(): LiveStatus[] {
    const out: LiveStatus[] = [];
    for (const slot of this.slots.values()) {
      const l = slot.live;
      if (!l) continue;
      out.push({
        source: slot.cfg.id, polls: l.polls, lines: l.lines, records: l.records, resets: l.resets, droppedParts: l.droppedParts,
        lastPollAt: l.lastPollAt, lastRecordAt: l.lastRecordAt, lastError: slot.liveError,
        warnings: [...l.resetReasons.map((r) => `tail reset: ${r}`), ...l.warnings].slice(-20),
      });
    }
    return out;
  }

  private lastSvCheck = new Map<string, number>();

  private async liveTick(slot: SourceSlot): Promise<boolean> {
    if (!slot.live) {
      const layout = await discoverLayout(slot.source, slot.cfg.flavor, slot.cfg.account);
      const account = slot.cfg.account ?? (layout.accounts.length === 1 ? layout.accounts[0]!.name : "");
      const chars = layout.accounts.find((a) => a.name === account)?.chars ?? [];
      slot.live = new LiveRunner(this.store, slot.source, slot.cfg.flavor, account, this.emit, undefined,
        (name, realm) => matchCharDir(chars, name, realm)?.realmDir ?? null);
    }
    // Live capture never skips on a running client, but status and SSE still report whether it runs.
    const lastGameAt = slot.lastGame?.checkedAt ?? 0;
    if (nowS() - lastGameAt >= (this.opts.liveGameCheckSeconds ?? 15)) await this.checkGame(slot);
    const r = await slot.live.poll();
    const last = this.lastSvCheck.get(slot.cfg.id) ?? 0;
    if (Date.now() - last >= (this.opts.liveSvCheckMs ?? 5000)) {
      this.lastSvCheck.set(slot.cfg.id, Date.now());
      await this.syncSlot(slot, { force: false, checkGame: false });
    }
    return r.hasMore;
  }

  async stop(): Promise<void> {
    this.running = false;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    await Promise.all([...this.slots.values()].map(async (s) => {
      await s.chain;
      s.live = null;
      await s.source.close().catch(() => undefined);
    }));
  }

  /** Stop loops, close sources and the database. */
  async close(): Promise<void> {
    await this.stop();
    this.store.close();
  }
}

export function createBridge(config: Config, opts: BridgeOptions = {}): BridgeImpl {
  return new BridgeImpl(config, opts);
}
