// InstanceLog (副本记) account save: instance entries and the lockout rule it enforces.
// The addon was formerly called LainInstanceLog (LainInstanceLogDB), then renamed to InstanceLog
// (InstanceLogDB). Both files are read, so old and new installs give the same capability data.
import { luaToJs } from "../../lua/to-js.ts";
import { entriesOf, int, isObj, str } from "../addon.ts";
import type { LegacyInstanceLog, ThirdPartyReader } from "./types.ts";

function instanceLogReader(addon: string, file: string, variable: string, keyName: string): ThirdPartyReader {
  return {
  addon,
  file,
  scope: "account",
  names: [variable],
  keyPrefix: (ctx) => `${ctx.account}/${keyName}`,
  read(values, ctx) {
    const v = values.get(variable);
    const db = v === undefined ? null : luaToJs(v, { emptyAs: "object" });
    if (!isObj(db)) return [];
    const rule = isObj(db.rule)
      ? { limit: int(db.rule.limit), window: int(db.rule.window), scope: str(db.rule.scope), who: str(db.rule.who), start: str(db.rule.start) }
      : null;
    const data: LegacyInstanceLog = {
      version: int(db.v),
      ruleVersion: int(db.ruleVersion),
      rule,
      entries: entriesOf(db.entries).flatMap(([, e]) => isObj(e) ? [{
        char: str(e.char), name: str(e.name), key: typeof e.key === "number" ? e.key : str(e.key),
        t: int(e.t), left: int(e.left), seen: int(e.seen), inside: e.inside === true, why: str(e.why),
      }] : []),
      refusals: entriesOf(db.refusals).flatMap(([, r]) => isObj(r) ? [{
        t: int(r.t), rule: str(r.rule), enters: int(r.enters), holdsLeave: int(r.holdsLeave), sinceLeave: int(r.sinceLeave), predicted: r.predicted === true,
      }] : []),
    };
    return [{ key: `${ctx.account}/${keyName}`, data }];
  },
  };
}

/** Current name. */
export const instanceLogV2Reader = instanceLogReader("instancelog", "InstanceLog.lua", "InstanceLogDB", "db");
/** The addon's previous name; stored under its own key so the two files never overwrite each other. */
export const legacyInstanceLogReader = instanceLogReader("instancelog-legacy", "LainInstanceLog.lua", "LainInstanceLogDB", "db-legacy");
