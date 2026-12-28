import { iso, type UnknownField } from "./envelope.ts";
import { arr, includesText, isObj, missingResult, num, objs, readSnap, type Obj } from "./helpers.ts";
import type { Capability } from "./registry.ts";
import { snapCap } from "./snapcap.ts";

export const worldCapabilities: Capability[] = [
  {
    name: "world.position", group: "world", scope: "character",
    title: { zh: "当前位置", en: "Current position" },
    description: {
      zh: "地图 ID、坐标 x/y（0–1）、区域与子区域。精确坐标只在实时模式采集；否则退回角色快照里的区域（无坐标）。",
      en: "Map ID, x/y (0-1), zone and subzone. Exact coordinates only in live mode; otherwise falls back to the zone from the player snapshot (no coordinates).",
    },
    handler(ctx) {
      const pos = readSnap(ctx, "position");
      if (pos.data) return { data: { ...pos.data, precise: true, changedAt: iso(pos.row!.changedAt) }, sources: [pos.ref!] };
      const player = readSnap(ctx, "player");
      if (!player.data) return missingResult("position");
      const d = player.data;
      return {
        data: { mapID: d.mapID ?? null, x: null, y: null, zone: d.zone ?? null, subzone: d.subzone ?? null, instance: d.instance ?? null, precise: false },
        sources: [player.ref!],
        unknown: [{ field: "x,y", why: "坐标只在实时模式（/fb live on 且 capture=live）采集，这里是最近一次写盘时的区域" }],
      };
    },
  },
  snapCap({
    name: "world.exploration", group: "world", kind: "exploration",
    title: { zh: "地图探索", en: "Map exploration" },
    description: {
      zh: "各地图已探索的区块（uiMapID、名称、已探索块数）。给 map 查某张地图的明细。",
      en: "Explored overlays per map (uiMapID, name, explored count). Pass map for one map's details.",
    },
    params: { map: { type: "string", description: "地图 ID 或名称子串 / map id or name substring" } },
    expect: ["maps"],
    view(d, _ctx, p) {
      const maps = isObj(d.maps) ? d.maps : {};
      const q = p.map as string | undefined;
      const list = Object.entries(maps).filter(([, v]) => isObj(v)).map(([id, v]) => {
        const m = v as Obj;
        const explored = arr(m.explored);
        return { mapID: Number(id), name: m.name ?? null, exploredCount: explored.length, seenAt: iso(num(m.t)), ...(q ? { explored } : {}) };
      }).filter((m) => !q || String(m.mapID) === q || includesText(m.name, q));
      return { maps: list.sort((a, b) => a.mapID - b.mapID), count: list.length };
    },
  }),
  snapCap({
    name: "world.travel", group: "world", kind: "travel",
    title: { zh: "炉石与飞行点", en: "Hearthstone and flight paths" },
    description: {
      zh: "炉石绑定地点、炉石冷却（按采集后经过的时间换算当前剩余）、已知飞行点（只在打开飞行地图时采集）。",
      en: "Hearthstone bind location, hearth cooldown (remaining now, adjusted by time since capture), known flight points (captured only when the flight map is opened).",
    },
    expect: ["bind", "hearthCD"],
    view(d, ctx, _p, unknown: UnknownField[]) {
      const row = ctx.store.snapshot(ctx.char!.key, "travel")!;
      const cd = isObj(d.hearthCD) ? d.hearthCD : null;
      const left = num(cd?.left);
      const leftNow = left === null ? null : Math.max(0, Math.round(left - (ctx.now - row.capturedAt)));
      const taxi = objs(d.taxi);
      if (taxi.length === 0) unknown.push({ field: "taxi", why: "飞行点只在打开飞行地图时采集" });
      return { bind: d.bind ?? null, hearthCD: cd ? { ...cd, leftNow, readyNow: leftNow === null ? null : leftNow === 0 } : null, taxi, knownTaxi: taxi.filter((t) => t.known === true).length };
    },
  }),
];
