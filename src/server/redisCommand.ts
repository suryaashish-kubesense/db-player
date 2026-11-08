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

const BLOCKING = new Set([
  'BLPOP',
  'BRPOP',
  'BLMOVE',
  'BRPOPLPUSH',
  'BLMPOP',
  'BZPOPMIN',
  'BZPOPMAX',
  'BZMPOP',
  'WAIT',
  'WAITAOF',
])

const SESSION_STATE = new Set([
  'SELECT',
  'AUTH',
  'HELLO',
  'MULTI',
  'EXEC',
  'DISCARD',
  'WATCH',
  'UNWATCH',
  'SUBSCRIBE',
  'PSUBSCRIBE',
  'SSUBSCRIBE',
  'UNSUBSCRIBE',
  'PUNSUBSCRIBE',
  'SUNSUBSCRIBE',
  'MONITOR',
  'RESET',
  'QUIT',
  'SYNC',
  'PSYNC',
  'READONLY',
  'READWRITE',
  'ASKING',
])

/**
 * The connection behind a tab is shared by every call, so a command that changes what the
 * connection is (its db, a transaction, a subscription) or parks it until a timeout is refused,
 * writes or not. Returns the reason, or `null` when the command is safe to send.
 */
export function sessionViolation(argv: Buffer[]): string | null {
  const name = word(argv[0])
  if (name === 'SELECT')
    return 'SELECT would leak into later calls. Pick the database in the tab instead.'
  if (SESSION_STATE.has(name)) return `${name} changes the shared connection's state.`
  if (BLOCKING.has(name)) return `${name} blocks the shared connection.`
  if (name === 'CLIENT' && !['ID', 'INFO', 'LIST', 'GETNAME'].includes(word(argv[1]))) {
    return 'CLIENT subcommands other than ID, INFO, LIST and GETNAME change the shared connection.'
  }
  if (name === 'XREAD' || name === 'XREADGROUP') {
    const streams = argv.findIndex((a, i) => i > 0 && word(a) === 'STREAMS')
    const options = streams === -1 ? argv.slice(1) : argv.slice(1, streams)
    if (options.some((a) => word(a) === 'BLOCK'))
      return `${name} BLOCK blocks the shared connection.`
  }
  return null
}
