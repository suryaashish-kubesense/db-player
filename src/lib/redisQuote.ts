// Shared by the server (MCP output) and the console (client bundle), so keep it free of node APIs.

/**
 * Whether `parseRedisCommand` would not read `text` back as one identical bare argument. A bare
 * token ends at whitespace (`\s`, which includes U+FEFF and non-breaking spaces), may not be empty,
 * and may not contain `'` or `"` anywhere. A backslash is literal outside quotes. Control
 * characters and DEL are quoted so the output stays readable and one line.
 */
export function needsQuotes(text: string): boolean {
  return text === '' || /[\s'"\p{Cc}]/u.test(text)
}

const QUOTED_ESCAPES: Record<number, string> = {
  0x5c: '\\\\',
  0x22: '\\"',
  10: '\\n',
  13: '\\r',
  9: '\\t',
  8: '\\b',
  7: '\\a',
}

/**
 * One argument as a double-quoted token that `parseRedisCommand` (src/server/redisCommand.ts) reads back as the same bytes.
 * Bytes (a binary value) are escaped as `\xHH` unless they are printable ASCII. A string keeps its
 * printable characters, non-ASCII ones included, and escapes only the rest.
 */
export function quoteRedisArg(arg: Uint8Array | string): string {
  let out = '"'
  const put = (code: number, raw: string) => {
    out +=
      QUOTED_ESCAPES[code] ??
      (code < 0x20 || code === 0x7f ? `\\x${code.toString(16).padStart(2, '0')}` : raw)
  }
  if (typeof arg === 'string') for (const ch of arg) put(ch.codePointAt(0)!, ch)
  else
    for (const byte of arg)
      if (byte >= 0x80) out += `\\x${byte.toString(16).padStart(2, '0')}`
      else put(byte, String.fromCharCode(byte))
  return `${out}"`
}

/** `text` bare when `parseRedisCommand` reads it back as that one argument, else quoted. */
export const printRedisText = (text: string): string =>
  needsQuotes(text) ? quoteRedisArg(text) : text
