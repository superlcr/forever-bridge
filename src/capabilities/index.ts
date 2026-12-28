// The full capability set (design.md 6.2).
import { activityCapabilities } from "./activity.ts";
import { characterCapabilities } from "./character.ts";
import { economyCapabilities } from "./economy.ts";
import { instanceCapabilities } from "./instances.ts";
import { inventoryCapabilities } from "./inventory.ts";
import { itemCapabilities } from "./items.ts";
import { professionCapabilities } from "./professions.ts";
import { questCapabilities } from "./quests.ts";
import { rawCapabilities } from "./raw.ts";
import { createRegistry, type Registry } from "./registry.ts";
import { systemCapabilities } from "./system.ts";
import { thirdPartyCapabilities } from "./thirdparty.ts";
import { worldCapabilities } from "./world.ts";

export function defaultRegistry(): Registry {
  return createRegistry([
    ...systemCapabilities, ...characterCapabilities, ...inventoryCapabilities, ...questCapabilities,
    ...professionCapabilities, ...instanceCapabilities, ...economyCapabilities, ...activityCapabilities,
    ...worldCapabilities, ...itemCapabilities, ...thirdPartyCapabilities, ...rawCapabilities,
  ]);
}
