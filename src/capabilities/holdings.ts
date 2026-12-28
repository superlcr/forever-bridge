// Reads every container snapshot of a character into flat item holdings. Shared by inventory.* and professions.reagents.
import type { CharacterRow, SnapshotRow, StoreReader } from "../core/types.ts";
import type { SourceRef, UnknownField } from "./envelope.ts";
import { isObj, missingWhy, num, objs, snapRef, str, type Obj } from "./helpers.ts";

export const CONTAINERS = ["equipment", "bags", "bank", "mail", "guildbank"] as const;
export type Container = (typeof CONTAINERS)[number];
export const CONTAINER_ZH: Record<Container, string> = { equipment: "装备", bags: "背包", bank: "银行", mail: "邮箱", guildbank: "公会银行" };

export interface Holding {
  id: number;
  count: number;
  container: Container;
  /** Bag index, equipment slot, mail index or guild bank tab. */
  where: number | null;
  slot: number | null;
  s: string | null;
  /** Name/quality written inline by the addon (fallback when the item cache lacks the id). */
  n: string | null;
  q: number | null;
  cod?: boolean;
}

export interface CharHoldings {
  char: CharacterRow;
  items: Holding[];
  sources: SourceRef[];
  unknown: UnknownField[];
  guild: string | null;
  /** capturedAt of the guildbank snapshot (to dedupe the shared guild bank across characters). */
  guildbankAt: number | null;
}

function holding(row: Obj, container: Container, where: number | null, slot: number | null, extra?: Partial<Holding>): Holding | null {
  const id = num(row.id);
  if (id === null) return null;
  const count = num(row.count) ?? 1;
  return { id, count, container, where, slot, s: str(row.s), n: str(row.n), q: num(row.q), ...extra };
}

/** Equipment slots arrive as an array (index 0 = slot 1) or a map keyed by slot number. */
export function equipmentSlots(data: Obj): Array<{ slot: number; item: Obj }> {
  const raw = data.slots;
  const out: Array<{ slot: number; item: Obj }> = [];
  if (Array.isArray(raw)) raw.forEach((v, i) => { if (isObj(v)) out.push({ slot: num(v.slot) ?? i + 1, item: v }); });
  else if (isObj(raw)) for (const [k, v] of Object.entries(raw)) if (isObj(v) && /^\d+$/.test(k)) out.push({ slot: Number(k), item: v });
  return out.sort((a, b) => a.slot - b.slot);
}

function bagItems(data: Obj, container: Container, out: Holding[]): void {
  for (const bag of objs(data.bags)) {
    const bagId = num(bag.bag);
    for (const it of objs(bag.items)) {
      const h = holding(it, container, bagId, num(it.slot));
      if (h) out.push(h);
    }
  }
  const keyring = data.keyring;
  const keyItems = isObj(keyring) ? objs(keyring.items) : objs(keyring);
  for (const it of keyItems) {
    const h = holding(it, container, -2, num(it.slot));
    if (h) out.push(h);
  }
}

export function extractHoldings(kind: Container, data: Obj): { items: Holding[]; guild: string | null } {
  const items: Holding[] = [];
  let guild: string | null = null;
  switch (kind) {
    case "equipment":
      for (const { slot, item } of equipmentSlots(data)) {
        const h = holding(item, "equipment", slot, slot);
        if (h) items.push(h);
      }
      break;
    case "bags":
    case "bank":
      bagItems(data, kind, items);
      break;
    case "mail":
      for (const m of objs(data.mails)) {
        const idx = num(m.idx);
        const cod = (num(m.cod) ?? 0) > 0;
        for (const it of objs(m.items)) {
          const h = holding(it, "mail", idx, null, cod ? { cod } : undefined);
          if (h) items.push(h);
        }
      }
      break;
    case "guildbank":
      guild = str(data.guild) ?? (isObj(data.guild) ? str(data.guild.name) : null);
      for (const tab of objs(data.tabs)) {
        const idx = num(tab.index);
        for (const it of objs(tab.items)) {
          const h = holding(it, "guildbank", idx, num(it.slot));
          if (h) items.push(h);
        }
      }
      break;
  }
  return { items, guild };
}

export function charHoldings(store: StoreReader, char: CharacterRow, containers: readonly Container[] = CONTAINERS): CharHoldings {
  const res: CharHoldings = { char, items: [], sources: [], unknown: [], guild: null, guildbankAt: null };
  for (const kind of containers) {
    const row: SnapshotRow | null = store.snapshot(char.key, kind);
    if (!row || !isObj(row.data)) {
      res.unknown.push({ field: `${char.name}.${kind}`, why: missingWhy(kind) });
      continue;
    }
    res.sources.push({ ...snapRef(row), id: `addon:${kind}:${char.name}` });
    const { items, guild } = extractHoldings(kind, row.data);
    res.items.push(...items);
    if (kind === "guildbank") { res.guild = guild; res.guildbankAt = row.capturedAt; }
  }
  return res;
}

/** Guild banks are shared: keep only the newest guildbank snapshot per guild name across characters. */
export function dedupeGuildBanks(list: CharHoldings[]): CharHoldings[] {
  const newest = new Map<string, CharHoldings>();
  for (const h of list) {
    if (h.guildbankAt === null) continue;
    const key = `${h.char.source}/${h.char.realmDir}/${h.guild ?? h.char.key}`;
    const prev = newest.get(key);
    if (!prev || (prev.guildbankAt ?? 0) < h.guildbankAt) newest.set(key, h);
  }
  const keep = new Set(newest.values());
  return list.map((h) => (h.guildbankAt === null || keep.has(h) ? h : { ...h, items: h.items.filter((i) => i.container !== "guildbank") }));
}

export interface Location { char?: string; container: Container; where: number | null; count: number }
export interface MergedItem { id: number; total: number; byContainer: Partial<Record<Container, number>>; locations: Location[]; n: string | null; q: number | null }

/** Merge holdings into per-item totals with locations (one location per char+container+where). */
export function mergeHoldings(list: CharHoldings[], withChar: boolean): MergedItem[] {
  const byId = new Map<number, MergedItem>();
  for (const h of list) {
    for (const it of h.items) {
      let m = byId.get(it.id);
      if (!m) { m = { id: it.id, total: 0, byContainer: {}, locations: [], n: it.n, q: it.q }; byId.set(it.id, m); }
      m.total += it.count;
      m.byContainer[it.container] = (m.byContainer[it.container] ?? 0) + it.count;
      m.n ??= it.n;
      m.q ??= it.q;
      const charName = withChar ? h.char.name : undefined;
      const loc = m.locations.find((l) => l.char === charName && l.container === it.container && l.where === it.where);
      if (loc) loc.count += it.count;
      else m.locations.push({ ...(withChar ? { char: charName } : {}), container: it.container, where: it.where, count: it.count });
    }
  }
  return [...byId.values()];
}

export function countsById(list: CharHoldings[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const h of list) for (const it of h.items) m.set(it.id, (m.get(it.id) ?? 0) + it.count);
  return m;
}
