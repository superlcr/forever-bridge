// Build a Source for a configured source entry.
import type { Source, SourceConfig } from "../core/types.ts";
import { LocalSource } from "./local.ts";
import { SshSource, type SshSourceOptions } from "./ssh.ts";

export function createSource(cfg: SourceConfig, opts: { ssh?: SshSourceOptions } = {}): Source {
  return cfg.kind === "ssh" ? new SshSource(cfg, opts.ssh) : new LocalSource(cfg);
}
