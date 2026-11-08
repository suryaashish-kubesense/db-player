export class RedisCommandError extends Error {}

const SPACE = /\s/

const SIMPLE_ESCAPES: Record<string, number> = { n: 10, r: 13, t: 9, b: 8, a: 7 }

const isHex = (c: string | undefined) => c !== undefined && /^[0-9a-fA-F]$/.test(c)

/**
 * Splits one command the way redis-cli does. Whitespace separates tokens. Double quotes accept
 * `\n \r \t \b \a \xHH` and `\\` `\"`, and any other `\c` stands for `c`. Single quotes are literal
 * except `\'`. A quoted token must be followed by whitespace or the end. Tokens are bytes, since
 * `\xHH` can write any byte.
 */
export function parseRedisCommand(input: string): Buffer[] {
  const text = input.trim()
  if (text === '') throw new RedisCommandError('The command is empty.')
  const argv: Buffer[] = []
  let i = 0
  while (i < text.length) {
    while (i < text.length && SPACE.test(text[i]!)) {
      if (text[i] === '\n' || text[i] === '\r') {
        throw new RedisCommandError('Send one command per call; a line break ended the first one.')
      }
      i++
    }
    if (i >= text.length) break
    const bytes: number[] = []
    const push = (s: string) => bytes.push(...Buffer.from(s, 'utf8'))
    const quote = text[i]
    if (quote === '"' || quote === "'") {
      i++
      let closed = false
      while (i < text.length) {
        const c = text[i]!
        if (quote === '"' && c === '\\') {
          const next = text[i + 1]
          if (next === 'x' && isHex(text[i + 2]) && isHex(text[i + 3])) {
            bytes.push(Number.parseInt(text.slice(i + 2, i + 4), 16))
            i += 4
          } else if (next !== undefined && next in SIMPLE_ESCAPES) {
            bytes.push(SIMPLE_ESCAPES[next]!)
            i += 2
          } else if (next !== undefined) {
            push(next)
            i += 2
          } else {
            i++
          }
        } else if (quote === "'" && c === '\\' && text[i + 1] === "'") {
          push("'")
          i += 2
        } else if (c === quote) {
          closed = true
          i++
          break
        } else {
          const cp = text.codePointAt(i)!
          const ch = String.fromCodePoint(cp)
          push(ch)
          i += ch.length
        }
      }
      if (!closed) throw new RedisCommandError('Unterminated quoted string.')
      if (i < text.length && !SPACE.test(text[i]!)) {
        throw new RedisCommandError('A closing quote must be followed by a space.')
      }
    } else {
      while (i < text.length && !SPACE.test(text[i]!)) {
        if (text[i] === '"' || text[i] === "'") {
          throw new RedisCommandError('A quote cannot start in the middle of a word.')
        }
        const cp = text.codePointAt(i)!
        const ch = String.fromCodePoint(cp)
        push(ch)
        i += ch.length
      }
    }
    argv.push(Buffer.from(bytes))
  }
  if (argv.length === 0) throw new RedisCommandError('The command is empty.')
  return argv
}

/** ASCII-upper-cased, as Redis matches names, so no Unicode case mapping can change a word. */
export const word = (arg: Buffer | undefined): string =>
  arg?.toString('latin1').replace(/[a-z]/g, (c) => c.toUpperCase()) ?? ''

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
 * One argument as a double-quoted token that `parseRedisCommand` reads back as the same bytes.
 * Bytes (a binary value) are escaped as `\xHH` unless they are printable ASCII. A string keeps its
 * printable characters, non-ASCII ones included, and escapes only the rest.
 */
export function quoteRedisArg(arg: Buffer | string): string {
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
