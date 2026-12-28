// Factory for capabilities that present one snapshot kind (most of the character/world groups).
import type { UnknownField } from "./envelope.ts";
import { hiddenNote, missingResult, noteMissing, readSnap, type Obj } from "./helpers.ts";
import type { CapContext, Capability, Group, Params, Text } from "./registry.ts";
import type { ParamSpecs } from "./schema.ts";
import { iso } from "./envelope.ts";

export interface SnapCapSpec {
  name: string;
  group: Group;
  kind: string;
  title: Text;
  description: Text;
  /** Top-level fields expected in snapshot data; absent ones are listed in unknown[]. */
  expect?: string[];
  params?: ParamSpecs;
  /** Shape the data; push extra notes into unknown. Default: data as stored. */
  view?: (data: Obj, ctx: CapContext, p: Params, unknown: UnknownField[]) => unknown;
}

export function snapCap(spec: SnapCapSpec): Capability {
  return {
    name: spec.name, group: spec.group, scope: "character", title: spec.title, description: spec.description, params: spec.params,
    handler(ctx, p) {
      const s = readSnap(ctx, spec.kind);
      if (!s.row) return missingResult(spec.kind);
      const unknown: UnknownField[] = [];
      if (!s.data) return { data: s.row.data ?? null, sources: [s.ref!], unknown: [{ field: spec.kind, why: "快照数据格式异常（不是表）" }] };
      hiddenNote(s.data, spec.kind, unknown);
      if (spec.expect) noteMissing(s.data, spec.expect, unknown);
      const view = spec.view ? spec.view(s.data, ctx, p, unknown) : s.data;
      const data = view && typeof view === "object" && !Array.isArray(view)
        ? { ...(view as Obj), changedAt: iso(s.row.changedAt) }
        : view;
      return { data, sources: [s.ref!], unknown };
    },
  };
}
