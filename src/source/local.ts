// Source backed by the local filesystem and local process list.
import { release } from "node:os";
import type { FileEntry, FileStat, GameRunning, Source, SourceConfig, SourceHello } from "../core/types.ts";
import { VERSION } from "../util/version.ts";
import { fsFlavors, fsList, fsRead, fsStat } from "./fs-ops.ts";
import { checkGameRunning, type ProcessLister } from "./process.ts";

export class LocalSource implements Source {
  readonly kind = "local" as const;
  readonly id: string;
  private readonly root: string;
  private readonly processNames: string[];

  constructor(cfg: Pick<SourceConfig, "id" | "wowRoot" | "processNames">, private readonly lister?: ProcessLister) {
    this.id = cfg.id;
    this.root = cfg.wowRoot;
    this.processNames = cfg.processNames;
  }

  async hello(): Promise<SourceHello> {
    return { os: `${process.platform} ${release()}`, version: VERSION, wowRoot: this.root, flavors: fsFlavors(this.root) };
  }

  gameRunning(): Promise<GameRunning> {
    return checkGameRunning(this.processNames, this.lister);
  }

  async list(rel: string): Promise<FileEntry[]> {
    return fsList(this.root, rel);
  }

  async stat(rel: string): Promise<FileStat | null> {
    return fsStat(this.root, rel);
  }

  async read(rel: string, offset?: number, length?: number): Promise<Uint8Array> {
    return fsRead(this.root, rel, offset, length);
  }

  async close(): Promise<void> {}
}
