// Builds the runtime objects for CLI commands: config, bridge, registry.
import { loadConfig, resolveConfigPath } from "../config.ts";
import { defaultRegistry } from "../capabilities/index.ts";
import type { Registry } from "../capabilities/registry.ts";
import { createBridge } from "../core/bridge.ts";
import type { Bridge, Config } from "../core/types.ts";

export interface Runtime {
  configPath: string;
  config: Config;
  bridge: Bridge;
  registry: Registry;
  /** Stop loops, close sources and the database. */
  close(): Promise<void>;
}

export function loadRuntimeConfig(configFlag: string | undefined): { configPath: string; config: Config } {
  const configPath = resolveConfigPath(configFlag);
  return { configPath, config: loadConfig(configPath) };
}

export function openRuntime(configFlag: string | undefined): Runtime {
  const { configPath, config } = loadRuntimeConfig(configFlag);
  const bridge = createBridge(config);
  return { configPath, config, bridge, registry: defaultRegistry(), close: () => bridge.close() };
}
