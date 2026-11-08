const WRAPPER = /^(?:nullable|lowcardinality)\((.*)\)$/i
const NUMERIC =
  /^(?:u?int(?:8|16|32|64|128|256)?|tinyint|smallint|mediumint|bigint|integer|decimal(?:32|64|128|256)?|dec|numeric|fixed|float(?:32|64)?|double(?: precision)?|real|bit|year|long|longlong|newdecimal|tiny|short|int24)(?:\([^)]*\))?(?:\s+(?:unsigned|signed|zerofill))*$/i

/** Covers MySQL column types, mysql2 result-field names and ClickHouse types, wrappers included. */
export function isNumericType(type: string): boolean {
  let t = type.trim()
  for (let m = WRAPPER.exec(t); m; m = WRAPPER.exec(t)) t = (m[1] ?? '').trim()
  return NUMERIC.test(t)
}
