import { word } from './redisCommand'

export class RedisReadOnlyViolation extends Error {}

/** `null` allows the command, a string refuses it with that reason. */
type Rule = (argv: Buffer[]) => string | null

const always: Rule = () => null

const withSubcommand =
  (...allowed: string[]): Rule =>
  (argv) => {
    const sub = word(argv[1])
    return allowed.includes(sub)
      ? null
      : `${word(argv[0])} ${sub || '(none)'} is not allowed. Allowed: ${allowed.join(', ')}.`
  }

const xread: Rule = (argv) => {
  const streams = argv.findIndex((a, i) => i > 0 && word(a) === 'STREAMS')
  if (streams === -1) return 'XREAD needs a STREAMS clause.'
  for (let i = 1; i < streams; i++) {
    const option = word(argv[i])
    if (option === 'COUNT') i++
    else
      return option === 'BLOCK'
        ? 'XREAD BLOCK would hold the connection.'
        : `XREAD option ${option} is not allowed.`
  }
  return null
}

const SECRET_PARAMETERS = [
  'requirepass',
  'masterauth',
  'masteruser',
  'tls-key-file-pass',
  'tls-client-key-file-pass',
]

const globToRegExp = (glob: string): RegExp | null =>
  /[[\\]/.test(glob)
    ? null
    : new RegExp(
        `^${glob
          .replace(/[.+^${}()|]/g, '\\$&')
          .replace(/\*/g, '.*')
          .replace(/\?/g, '.')}$`,
        'i',
      )

/** CONFIG GET can read the server's own passwords, which a read-only caller has no business seeing. */
const configGet: Rule = (argv) => {
  const sub = withSubcommand('GET')(argv)
  if (sub) return sub
  for (const arg of argv.slice(2)) {
    const pattern = globToRegExp(arg.toString('latin1'))
    if (pattern === null) return 'CONFIG GET patterns with [ ] or \\ are not allowed.'
    if (SECRET_PARAMETERS.some((p) => pattern.test(p)))
      return 'CONFIG GET of a parameter that holds a password is not allowed.'
  }
  return null
}

const names = (list: string): string[] => list.split(/\s+/).filter(Boolean)

/**
 * Redis has no read-only session, so this list is the only thing between a caller and a write.
 * It is a whitelist of commands, with sub-command rules where one name mixes reads and writes.
 * Everything else is refused: KEYS (use SCAN), SELECT, MULTI and EXEC, scripts of every kind
 * (EVAL_RO and FCALL_RO included), blocking and pub/sub commands, DUMP, SORT (it can STORE; use
 * SORT_RO), PFCOUNT (it can rewrite the sketch) and CLIENT.
 */
const RULES = new Map<string, Rule>([
  ...names(
    `GET MGET STRLEN GETRANGE SUBSTR EXISTS TYPE TTL PTTL EXPIRETIME PEXPIRETIME
     HGET HMGET HGETALL HKEYS HVALS HLEN HEXISTS HSTRLEN HSCAN HRANDFIELD
     LRANGE LINDEX LLEN LPOS
     SMEMBERS SISMEMBER SMISMEMBER SCARD SSCAN SRANDMEMBER SINTER SUNION SDIFF SINTERCARD
     ZRANGE ZRANGEBYSCORE ZRANGEBYLEX ZREVRANGE ZREVRANGEBYSCORE ZREVRANGEBYLEX
     ZSCORE ZMSCORE ZRANK ZREVRANK ZCARD ZCOUNT ZLEXCOUNT ZSCAN ZRANDMEMBER
     XRANGE XREVRANGE XLEN
     SCAN DBSIZE RANDOMKEY INFO PING ECHO TIME LASTSAVE
     BITCOUNT BITPOS GETBIT GEOPOS GEODIST GEOHASH GEOSEARCH SORT_RO
     JSON.GET JSON.MGET JSON.TYPE JSON.STRLEN JSON.ARRLEN JSON.OBJKEYS JSON.OBJLEN
     TS.GET TS.RANGE TS.REVRANGE TS.INFO`,
  ).map((name): [string, Rule] => [name, always]),
  ['OBJECT', withSubcommand('ENCODING', 'FREQ', 'IDLETIME', 'REFCOUNT')],
  ['MEMORY', withSubcommand('USAGE')],
  ['XINFO', withSubcommand('STREAM', 'GROUPS', 'CONSUMERS')],
  ['CONFIG', configGet],
  ['COMMAND', withSubcommand('COUNT', 'INFO', 'DOCS')],
  ['XREAD', xread],
])

/** Throws a `RedisReadOnlyViolation` unless `argv` is a command on the read-only list. */
export function assertRedisReadOnly(argv: Buffer[]): void {
  const name = word(argv[0])
  if (name === '') throw new RedisReadOnlyViolation('The command is empty.')
  const rule = RULES.get(name)
  if (!rule) {
    throw new RedisReadOnlyViolation(
      `${/^[A-Z][A-Z0-9._-]*$/.test(name) ? name : 'This command'} is not on the read-only list.${name === 'KEYS' ? ' Use SCAN instead.' : ''}`,
    )
  }
  const reason = rule(argv)
  if (reason) throw new RedisReadOnlyViolation(reason)
}
