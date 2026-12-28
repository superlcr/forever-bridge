// Journalator account save. Its logs live in Archivist blobs (LibDeflate + LibSerialize).
// Only an allowlist of fields is kept, so names of trade partners, buyers and mail recipients
// never reach the store, whatever new fields a Journalator update adds.
import { luaToJs } from "../../lua/to-js.ts";
import { decodeArchivist, lsToJs } from "../../util/archivist.ts";
import { entriesOf, int, isObj, str } from "../addon.ts";
import type { JournalatorLogs, JournalatorRow, ThirdPartyReader } from "./types.ts";

const KEEP_FIELDS = new Set([
  "time", "itemName", "itemLink", "count", "value", "buyout", "bid", "deposit", "consignment", "invoiceType",
  "failedType", "unitPrice", "vendorType", "money", "map", "zone", "origin", "target", "questID", "questName",
  "state", "experience", "rewardMoney", "requiredMoney", "rewardItems", "rewardCurrencies", "reputationChanges",
  "items", "currencies", "name", "type", "npcID", "objectID", "moneyIn", "moneyOut", "itemsIn", "itemsOut",
  "item", "group", "requirements", "trainer", "sendCost", "cod",
]);

/** Log kinds that describe the player's own economy. Unknown kinds are skipped. */
const KEEP_KINDS = new Set([
  "Invoices", "Posting", "Failures", "Vendoring", "VendorRepairs", "Questing", "TrainingCosts", "Taxis",
  "LootContainers", "Trades", "BasicMailSent", "BasicMailReceived", "TradingPostVendoring", "WoWTokens",
  "CraftingOrdersPlaced", "CraftingOrdersSucceeded", "CraftingOrdersFailed", "Fulfilling",
]);

export const journalatorReader: ThirdPartyReader = {
  addon: "journalator",
  file: "Journalator.lua",
  scope: "account",
  names: ["JOURNALATOR_LOGS", "JOURNALATOR_ARCHIVE"],
  keyPrefix: (ctx) => `${ctx.account}/`,
  read(values, ctx) {
    const kinds: Record<string, Map<string, JournalatorRow>> = {};
    let archives = 0;
    const add = (logs: unknown) => {
      if (!isObj(logs)) return;
      for (const [kind, rows] of Object.entries(logs)) {
        if (!KEEP_KINDS.has(kind)) continue;
        const bucket = (kinds[kind] ??= new Map());
        for (const [, row] of entriesOf(rows)) {
          const clean = cleanRow(row);
          if (clean) bucket.set(JSON.stringify(clean), clean);
        }
      }
    };
    const archive = values.get("JOURNALATOR_ARCHIVE");
    const arch = archive === undefined ? null : luaToJs(archive, { emptyAs: "object" });
    if (isObj(arch) && isObj(arch.stores)) {
      for (const store of Object.values(arch.stores)) {
        if (!isObj(store)) continue;
        for (const [, entry] of Object.entries(store)) {
          if (!isObj(entry) || typeof entry.data !== "string") continue;
          try {
            add(lsToJs(decodeArchivist(entry.data)));
            archives++;
          } catch {
            // unreadable archive: skip it, keep the rest
          }
        }
      }
    }
    const current = values.get("JOURNALATOR_LOGS");
    if (current !== undefined && current !== null) add(luaToJs(current, { emptyAs: "object" }));
    const out: JournalatorLogs = { kinds: {}, archives };
    for (const [kind, rows] of Object.entries(kinds)) {
      out.kinds[kind] = [...rows.values()].sort((a, b) => a.time - b.time);
    }
    return [{ key: `${ctx.account}/logs`, data: out }];
  },
};

function cleanRow(row: unknown): JournalatorRow | null {
  if (!isObj(row)) return null;
  const time = int(row.time);
  if (time === null) return null;
  const src = isObj(row.source) ? row.source : {};
  const out: JournalatorRow = { time, character: str(src.character), realm: str(src.realm), faction: str(src.faction) };
  for (const [k, v] of Object.entries(row)) {
    if (KEEP_FIELDS.has(k) && v !== null && v !== undefined) out[k] = v;
  }
  return out;
}
