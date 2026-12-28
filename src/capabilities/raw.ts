import { CapError, iso, type UnknownField } from "./envelope.ts";
import { eventBase, missingWhy, ORDER_PARAM, pagedEvents, readSnap, requireChar, snapRef, streamRef, TIME_PARAMS } from "./helpers.ts";
import type { Capability } from "./registry.ts";
import { jsonDiff } from "./diff.ts";

const KIND_PARAM = { kind: { type: "string" as const, description: "快照种类，如 player、bags、prof.裁缝（见 system.freshness）/ snapshot kind" } };

export const rawCapabilities: Capability[] = [
  {
    name: "raw.snapshot", group: "raw", scope: "character", required: ["kind"],
    title: { zh: "原始快照", en: "Raw snapshot" },
    description: {
      zh: "按种类返回插件快照的原始数据（未规范化）。只在专门能力缺字段时兜底使用。",
      en: "Raw addon snapshot data of one kind, not normalized. Fallback when a dedicated capability lacks a field.",
    },
    params: KIND_PARAM,
    handler(ctx, p) {
      const kind = String(p.kind);
      const s = readSnap(ctx, kind);
      if (!s.row) throw new CapError("no_data", `没有快照 ${kind}：${missingWhy(kind)}`);
      return { data: { kind, capturedAt: iso(s.row.capturedAt), changedAt: iso(s.row.changedAt), origin: s.row.origin, data: s.row.data }, sources: [s.ref!] };
    },
  },
  {
    name: "raw.events", group: "raw", scope: "character", paged: true,
    title: { zh: "原始历史事件", en: "Raw history events" },
    description: {
      zh: "按流返回原始历史事件行（seq、时间、字段）；不给 stream 则列出各流的条数。兜底用。",
      en: "Raw history rows (seq, time, fields) of a stream; without stream, lists streams with counts. Fallback.",
    },
    params: { stream: { type: "string", description: "历史流名，如 money、loot、xp / stream name" }, ...TIME_PARAMS, ...ORDER_PARAM },
    handler(ctx, p) {
      const char = requireChar(ctx);
      if (!p.stream) {
        const streams = ctx.store.streams(char.key);
        return { data: streams.map((s) => ({ stream: s.stream, count: s.count, first: iso(s.first), last: iso(s.last) })), sources: streamRef(ctx, streams.map((s) => s.stream)) };
      }
      const stream = String(p.stream);
      const r = pagedEvents(ctx, stream, p);
      return { data: r.rows.map((e) => ({ ...e.data, ...eventBase(e), install: e.install })), page: r.page, sources: streamRef(ctx, [stream]) };
    },
  },
  {
    name: "raw.versions", group: "raw", scope: "character", required: ["kind"],
    title: { zh: "快照历史与差异", en: "Snapshot versions and diff" },
    description: {
      zh: "某种快照的历史版本（每次变化一份，最多 50 份）。给 from/to（版本序号，0=最新）返回两份之间的结构化差异；只给 diff=true 则比较最新两份。用于“上次以来变了什么”。",
      en: "History of one snapshot kind (one version per change, up to 50). With from/to (version index, 0 = newest) returns a structural diff; diff=true alone compares the newest two. For 'what changed since last time'.",
    },
    params: {
      ...KIND_PARAM,
      diff: { type: "boolean", default: false, description: "返回差异而不是版本列表 / return a diff" },
      from: { type: "integer", minimum: 0, maximum: 49, description: "旧版本序号（0=最新）/ older version index" },
      to: { type: "integer", minimum: 0, maximum: 49, description: "新版本序号，默认 0 / newer version index" },
      data: { type: "boolean", default: false, description: "版本列表里包含完整数据 / include full data in the list" },
    },
    handler(ctx, p) {
      const kind = String(p.kind);
      const versions = ctx.store.versions(requireChar(ctx).key, kind, 50);
      if (versions.length === 0) throw new CapError("no_data", `没有快照 ${kind} 的历史版本：${missingWhy(kind)}`);
      // Store returns newest first; normalise in case it does not.
      versions.sort((a, b) => b.changedAt - a.changedAt);
      const wantDiff = p.diff === true || p.from !== undefined || p.to !== undefined;
      const unknown: UnknownField[] = [];
      if (!wantDiff) {
        return {
          data: versions.map((v, i) => ({ index: i, changedAt: iso(v.changedAt), capturedAt: iso(v.capturedAt), origin: v.origin, ...(p.data === true ? { data: v.data } : {}) })),
          sources: [snapRef(versions[0]!)],
        };
      }
      const to = (p.to as number | undefined) ?? 0;
      const from = (p.from as number | undefined) ?? to + 1;
      const a = versions[from];
      const b = versions[to];
      if (!a || !b) throw new CapError("bad_params", `只有 ${versions.length} 个版本（0..${versions.length - 1}）/ version index out of range`);
      const { changes, truncated } = jsonDiff(a.data, b.data);
      if (truncated) unknown.push({ field: "changes", why: "差异超过 500 条，只返回前 500 条" });
      return {
        data: { kind, from: { index: from, changedAt: iso(a.changedAt) }, to: { index: to, changedAt: iso(b.changedAt) }, changes, count: changes.length, truncated },
        sources: [snapRef(b)], unknown,
      };
    },
  },
];
