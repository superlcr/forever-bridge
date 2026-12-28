// Small hand-written JSON-Schema subset for capability parameters, with validation and string coercion
// (CLI key=value and HTTP query strings arrive as text).

export type ParamType = "string" | "integer" | "number" | "boolean" | "array";
export type ParamValue = string | number | boolean | string[] | number[];

export interface ParamSpec {
  type: ParamType;
  /** One line, "中文 / English". */
  description: string;
  enum?: readonly (string | number)[];
  default?: ParamValue;
  minimum?: number;
  maximum?: number;
  /** Only for type "array": element type. Arrays also accept a comma-separated string. */
  items?: { type: "string" | "integer"; enum?: readonly string[] };
}

export type ParamSpecs = Record<string, ParamSpec>;

export type ValidationResult =
  | { ok: true; value: Record<string, ParamValue | undefined> }
  | { ok: false; message: string };

/**
 * Validate raw params against specs. Unknown keys are rejected so typos surface instead of being ignored.
 * With coerce=true, strings are converted to the declared type ("5" -> 5, "true" -> true, "a,b" -> ["a","b"]).
 */
export function validateParams(specs: ParamSpecs, required: readonly string[], raw: Record<string, unknown>, coerce: boolean): ValidationResult {
  const out: Record<string, ParamValue | undefined> = {};
  for (const key of Object.keys(raw)) {
    if (!(key in specs)) return { ok: false, message: `未知参数 / unknown parameter: ${key}（可用 / allowed: ${Object.keys(specs).join(", ") || "无 / none"}）` };
  }
  for (const [key, spec] of Object.entries(specs)) {
    const rawValue = raw[key];
    if (rawValue === undefined || rawValue === null || rawValue === "") {
      if (required.includes(key)) return { ok: false, message: `缺少参数 / missing parameter: ${key}` };
      out[key] = spec.default;
      continue;
    }
    const checked = checkValue(key, spec, rawValue, coerce);
    if (typeof checked === "string") return { ok: false, message: checked };
    out[key] = checked.value;
  }
  return { ok: true, value: out };
}

function checkValue(key: string, spec: ParamSpec, value: unknown, coerce: boolean): { value: ParamValue } | string {
  const bad = (expected: string) => `参数 ${key} 应为 ${expected} / parameter ${key} must be ${expected}, got ${JSON.stringify(value)}`;
  switch (spec.type) {
    case "string": {
      const v = typeof value === "number" && coerce ? String(value) : value;
      if (typeof v !== "string") return bad("string");
      return checkEnum(key, spec, v) ?? { value: v };
    }
    case "integer":
    case "number": {
      let v = value;
      if (typeof v === "string" && coerce && v.trim() !== "") v = Number(v);
      if (typeof v !== "number" || !Number.isFinite(v)) return bad(spec.type);
      if (spec.type === "integer" && !Number.isInteger(v)) return bad("integer");
      if (spec.minimum !== undefined && v < spec.minimum) return `参数 ${key} 不能小于 ${spec.minimum} / ${key} must be >= ${spec.minimum}`;
      if (spec.maximum !== undefined && v > spec.maximum) return `参数 ${key} 不能大于 ${spec.maximum} / ${key} must be <= ${spec.maximum}`;
      return checkEnum(key, spec, v) ?? { value: v };
    }
    case "boolean": {
      let v = value;
      if (typeof v === "string" && coerce) {
        const s = v.toLowerCase();
        if (["true", "1", "yes", "on"].includes(s)) v = true;
        else if (["false", "0", "no", "off"].includes(s)) v = false;
      }
      if (typeof v !== "boolean") return bad("boolean");
      return { value: v };
    }
    case "array": {
      let list: unknown[];
      if (Array.isArray(value)) list = value;
      else if (typeof value === "string" || (typeof value === "number" && coerce)) list = String(value).split(",").map((s) => s.trim()).filter((s) => s !== "");
      else return bad("array");
      const itemType = spec.items?.type ?? "string";
      if (itemType === "integer") {
        const nums = list.map((x) => (typeof x === "string" && coerce ? Number(x) : x));
        if (!nums.every((n) => typeof n === "number" && Number.isInteger(n))) return bad("integer list");
        return { value: nums as number[] };
      }
      if (!list.every((s) => typeof s === "string")) return bad("string list");
      const strs = list as string[];
      const allowed = spec.items?.enum;
      const wrong = allowed ? strs.find((s) => !allowed.includes(s)) : undefined;
      if (wrong !== undefined) return `参数 ${key} 的取值 ${wrong} 不在 ${allowed!.join("|")} 中 / invalid value in ${key}`;
      return { value: strs };
    }
  }
}

function checkEnum(key: string, spec: ParamSpec, v: string | number): string | undefined {
  if (spec.enum && !spec.enum.includes(v)) return `参数 ${key} 只能是 ${spec.enum.join("|")} / ${key} must be one of ${spec.enum.join("|")}`;
  return undefined;
}

/** JSON Schema (draft 2020-12 subset) for one parameter, used by MCP tool definitions and the catalog. */
export function paramJsonSchema(spec: ParamSpec): Record<string, unknown> {
  const s: Record<string, unknown> = { type: spec.type, description: spec.description };
  if (spec.enum) s.enum = [...spec.enum];
  if (spec.default !== undefined) s.default = spec.default;
  if (spec.minimum !== undefined) s.minimum = spec.minimum;
  if (spec.maximum !== undefined) s.maximum = spec.maximum;
  if (spec.type === "array") {
    const items: Record<string, unknown> = { type: spec.items?.type ?? "string" };
    if (spec.items?.enum) items.enum = [...spec.items.enum];
    s.items = items;
  }
  return s;
}

export function objectJsonSchema(specs: ParamSpecs, required: readonly string[]): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const [k, spec] of Object.entries(specs)) properties[k] = paramJsonSchema(spec);
  const schema: Record<string, unknown> = { type: "object", properties, additionalProperties: false };
  if (required.length) schema.required = [...required];
  return schema;
}
