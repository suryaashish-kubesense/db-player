import { word } from './redisCommand'

export class RedisReadOnlyViolation extends Error {}

/**
 * Every size limit the allowlist enforces. No allowed command returns more than `maxItems` items.
 * `maxBytes` bounds a whole string or JSON value (GET, HGET, GETRANGE, MGET/HMGET, JSON reads).
 * Elements inside lists, sets, hashes, sorted sets and streams are counted, not measured.
 */
export const REDIS_LIMITS = {
  /** Items (array elements, keys, members, entries) in one reply. */
  maxItems: 1000,
  /** Bytes in one string or JSON value of a reply. */
  maxBytes: 1024 * 1024,
} as const
const { maxItems: MAX_ITEMS, maxBytes: MAX_BYTES } = REDIS_LIMITS

/**
 * A size the driver reads before it sends the command. `argv` answers with a number (an array is
 * summed, nil is 0). `fallback` runs instead when `argv` fails, for a module command that may be
 * missing. `cardinality` asks for the element count of a list, set or sorted set, whichever it is.
 */
export type Probe = { argv: Buffer[]; fallback?: Buffer[] } | { cardinality: Buffer }

/**
 * What a rule decides from `argv` alone. `measure` needs the sizes of `probes`, in order, and
 * `verdict` turns them into a refusal reason, or `null` to allow. A rule never touches Redis, so
 * the list can be tested without it.
 */
export type Plan =
  | { kind: 'allow' }
  | { kind: 'measure'; probes: Probe[]; verdict: (sizes: number[]) => string | null }

type Rule = (argv: Buffer[]) => Plan | string

const allow: Plan = { kind: 'allow' }
const measure = (probes: Probe[], verdict: (sizes: number[]) => string | null): Plan => ({
  kind: 'measure',
  probes,
  verdict,
})
const probe = (...argv: (string | Buffer)[]): Probe => ({
  argv: argv.map((a) => (typeof a === 'string' ? Buffer.from(a) : a)),
})
const sum = (sizes: number[]) => sizes.reduce((a, b) => a + b, 0)

/** A missing key reaches Redis as an empty one, which then fails there with its own arity error. */
const key = (argv: Buffer[]) => argv[1] ?? Buffer.alloc(0)

/** A whole number as Redis reads one, else `null`. */
const int = (arg: Buffer | undefined): number | null => {
  const text = arg?.toString('latin1') ?? ''
  return /^-?\d+$/.test(text) ? Number(text) : null
}

/** The `width` arguments after the first `name` at or past `from`, or `null`. */
function option(argv: Buffer[], from: number, name: string, width: number): Buffer[] | null {
  for (let i = from; i < argv.length; i++)
    if (word(argv[i]) === name)
      return argv.length - i > width ? argv.slice(i + 1, i + 1 + width) : null
  return null
}

const flag = (argv: Buffer[], from: number, name: string) =>
  argv.slice(from).some((a) => word(a) === name)

/** How many elements `LRANGE start stop` covers in a list of `length`; the same math as a `GETRANGE` byte range. */
export function rangeCount(start: number, stop: number, length: number): number {
  const from = start < 0 ? Math.max(start + length, 0) : start
  const to = Math.min(stop < 0 ? stop + length : stop, length - 1)
  return from > to || from >= length ? 0 : to - from + 1
}

const n = (value: number) => value.toLocaleString('en-US')

const tooMany = (command: string, count: number, instead: string) =>
  `${command} would return ${n(count)} items and the limit is ${n(MAX_ITEMS)}. ${instead}`

const tooBig = (command: string, size: number, instead: string) =>
  `${command} would return about ${n(size)} bytes and the limit is ${n(MAX_BYTES)}. ${instead}`

const name = (argv: Buffer[]) => word(argv[0])

const always: Rule = () => allow

const withSubcommand =
  (...allowed: string[]): Rule =>
  (argv) => {
    const sub = word(argv[1])
    return allowed.includes(sub)
      ? allow
      : `${name(argv)} ${sub || '(none)'} is not allowed. Allowed: ${allowed.join(', ')}.`
  }

/** SCAN, HSCAN, SSCAN and ZSCAN: COUNT is how many entries one call may return. */
const scan =
  (optionsFrom: number): Rule =>
  (argv) => {
    for (let i = optionsFrom; i < argv.length;) {
      const opt = word(argv[i])
      const count = opt === 'COUNT' ? int(argv[i + 1]) : null
      if (count !== null && count > MAX_ITEMS)
        return `${name(argv)} COUNT ${n(count)} is above ${n(MAX_ITEMS)}. Use COUNT ${MAX_ITEMS} or less and page with the returned cursor.`
      i += opt === 'NOVALUES' ? 1 : 2
    }
    return allow
  }

/** SRANDMEMBER, HRANDFIELD and ZRANDMEMBER: a negative count repeats members, so its size counts. */
const randomCount: Rule = (argv) => {
  const count = int(argv[2])
  return count !== null && Math.abs(count) > MAX_ITEMS
    ? `${name(argv)} count ${n(count)} is outside -${n(MAX_ITEMS)} to ${n(MAX_ITEMS)}.`
    : allow
}

/** Reads a whole collection, so the reply is as big as its element count. */
const wholeCollection =
  (count: string, instead: string): Rule =>
  (argv) =>
    measure([probe(count, key(argv))], ([size = 0]) =>
      size > MAX_ITEMS ? tooMany(name(argv), size, instead) : null,
    )

/** SINTER, SUNION and SDIFF can return as many members as their sets hold together. */
const setAlgebra: Rule = (argv) => {
  const keys = argv.slice(1)
  if (keys.length > MAX_ITEMS)
    return `${name(argv)} of ${n(keys.length)} sets is above the limit of ${n(MAX_ITEMS)} keys.`
  return measure(
    keys.map((k) => probe('SCARD', k)),
    (sizes) =>
      sum(sizes) > MAX_ITEMS
        ? tooMany(
            name(argv),
            sum(sizes),
            'The sets hold that many members together. Page one with SSCAN key 0 COUNT 100, or test members with SISMEMBER.',
          )
        : null,
  )
}

/** LRANGE key start stop, and the index form of the sorted set ranges. */
const indexRange =
  (count: string): Rule =>
  (argv) => {
    const [start, stop] = [int(argv[2]), int(argv[3])]
    if (start === null || stop === null) return allow
    if (start >= 0 && stop >= 0 && stop - start + 1 <= MAX_ITEMS) return allow
    return measure([probe(count, key(argv))], ([size = 0]) => {
      const covered = rangeCount(start, stop, size)
      return covered > MAX_ITEMS
        ? tooMany(
            `${name(argv)} ${start} ${stop}`,
            covered,
            `Ask for ${MAX_ITEMS} or fewer, such as 0 ${MAX_ITEMS - 1}.`,
          )
        : null
    })
  }

/** An explicit bound that fits lets the command through unmeasured, else the probes decide. */
const bounded = (
  explicit: number | null,
  probes: Probe[],
  verdict: (sizes: number[]) => string | null,
): Plan =>
  explicit !== null && explicit >= 0 && explicit <= MAX_ITEMS ? allow : measure(probes, verdict)

/** ZRANGEBYSCORE, ZRANGEBYLEX and their REV forms; ZRANGE with BYSCORE or BYLEX is the same read. */
function byValue(argv: Buffer[], count: 'ZCOUNT' | 'ZLEXCOUNT', reversed: boolean): Plan {
  const [min = '', max = ''] = reversed ? [argv[3], argv[2]] : [argv[2], argv[3]]
  const limit = int(option(argv, 4, 'LIMIT', 2)?.[1])
  return bounded(limit, [probe(count, key(argv), min, max)], ([size = 0]) =>
    size > MAX_ITEMS
      ? tooMany(name(argv), size, `Add LIMIT 0 ${MAX_ITEMS} (or less), or narrow the range.`)
      : null,
  )
}

const zrange: Rule = (argv) => {
  const reversed = flag(argv, 4, 'REV')
  if (flag(argv, 4, 'BYSCORE')) return byValue(argv, 'ZCOUNT', reversed)
  if (flag(argv, 4, 'BYLEX')) return byValue(argv, 'ZLEXCOUNT', reversed)
  return indexRange('ZCARD')(argv)
}

/** XRANGE and XREVRANGE: COUNT bounds the entries, else the stream's length does. */
const xrange: Rule = (argv) =>
  bounded(int(option(argv, 4, 'COUNT', 1)?.[0]), [probe('XLEN', key(argv))], ([size = 0]) =>
    size > MAX_ITEMS
      ? tooMany(
          name(argv),
          size,
          `Add COUNT ${MAX_ITEMS} (or less) and continue from the last id with "(id".`,
        )
      : null,
  )

/** XREAD without BLOCK. COUNT applies to each stream, so the replies add up. */
const xread: Rule = (argv) => {
  const streams = argv.findIndex((a, i) => i > 0 && word(a) === 'STREAMS')
  if (streams === -1) return 'XREAD needs a STREAMS clause.'
  let count: number | null = null
  for (let i = 1; i < streams; i++) {
    const opt = word(argv[i])
    if (opt !== 'COUNT')
      return opt === 'BLOCK'
        ? 'XREAD BLOCK would hold the connection.'
        : `XREAD option ${opt} is not allowed.`
    count = int(argv[++i])
  }
  const keys = argv.slice(streams + 1, streams + 1 + Math.floor((argv.length - streams - 1) / 2))
  const explicit = count !== null && count >= 1 ? count * keys.length : null
  return bounded(
    explicit,
    keys.map((k) => probe('XLEN', k)),
    (sizes) =>
      sum(sizes) > MAX_ITEMS
        ? tooMany(
            'XREAD',
            sum(sizes),
            `Add COUNT ${Math.max(1, Math.floor(MAX_ITEMS / Math.max(keys.length, 1)))} (or less).`,
          )
        : null,
  )
}

/** XINFO STREAM ... FULL returns every entry for COUNT 0 and as many as COUNT says otherwise. */
const xinfo: Rule = (argv) => {
  const sub = withSubcommand('STREAM', 'GROUPS', 'CONSUMERS')(argv)
  if (typeof sub === 'string' || word(argv[1]) !== 'STREAM' || !flag(argv, 3, 'FULL')) return sub
  const count = int(option(argv, 3, 'COUNT', 1)?.[0])
  return count !== null && (count === 0 || count > MAX_ITEMS)
    ? `XINFO STREAM FULL COUNT ${n(count)} is outside 1 to ${n(MAX_ITEMS)}; 0 means every entry.`
    : allow
}

/** LPOS returns every match for COUNT 0, so that and a large COUNT depend on the list's length. */
const lpos: Rule = (argv) => {
  const count = int(option(argv, 3, 'COUNT', 1)?.[0])
  return count === null || (count >= 1 && count <= MAX_ITEMS)
    ? allow
    : measure([probe('LLEN', key(argv))], ([size = 0]) =>
        size > MAX_ITEMS ? tooMany(name(argv), size, `Use COUNT ${MAX_ITEMS} or less.`) : null,
      )
}

/** SORT_RO returns LIMIT count elements (all of them without LIMIT), once per GET pattern. */
const sortRo: Rule = (argv) => {
  let gets = 0
  for (let i = 2; i < argv.length;) {
    const opt = word(argv[i])
    if (opt === 'GET') gets++
    i += opt === 'LIMIT' ? 3 : opt === 'BY' || opt === 'GET' ? 2 : 1
  }
  const per = Math.max(gets, 1)
  const limit = int(option(argv, 2, 'LIMIT', 2)?.[1])
  const limited = limit !== null && limit >= 0 ? limit : null
  return bounded(
    limited === null ? null : limited * per,
    [{ cardinality: key(argv) }],
    ([size = 0]) => {
      const rows = (limited === null ? size : Math.min(size, limited)) * per
      return rows > MAX_ITEMS
        ? tooMany(name(argv), rows, `Add LIMIT 0 ${Math.floor(MAX_ITEMS / per)} (or less).`)
        : null
    },
  )
}

const geosearch: Rule = (argv) =>
  bounded(int(option(argv, 2, 'COUNT', 1)?.[0]), [probe('ZCARD', key(argv))], ([size = 0]) =>
    size > MAX_ITEMS ? tooMany(name(argv), size, `Add COUNT ${MAX_ITEMS} (or less).`) : null,
  )

/** MGET-style reads: the argument count bounds the items, and `size` bounds the bytes of each. */
const manyValues =
  (args: (argv: Buffer[]) => Buffer[], size?: (argv: Buffer[], arg: Buffer) => Probe): Rule =>
  (argv) => {
    const asked = args(argv)
    if (asked.length > MAX_ITEMS)
      return tooMany(
        `${name(argv)} of ${n(asked.length)} arguments`,
        asked.length,
        `Ask for ${MAX_ITEMS} or fewer at a time.`,
      )
    return size === undefined
      ? allow
      : measure(
          asked.map((a) => size(argv, a)),
          (sizes) =>
            sum(sizes) > MAX_BYTES
              ? tooBig(name(argv), sum(sizes), 'Read fewer at a time, or read one value in parts.')
              : null,
        )
  }

/** The size of a JSON value: JSON.DEBUG MEMORY where the module has it, else the whole key's memory. */
const jsonSize = (k: Buffer, path?: Buffer): Probe => ({
  argv: [Buffer.from('JSON.DEBUG'), Buffer.from('MEMORY'), k, ...(path ? [path] : [])],
  fallback: [Buffer.from('MEMORY'), Buffer.from('USAGE'), k],
})

/** JSON.GET key [INDENT x] [NEWLINE x] [SPACE x] [path ...]: the paths asked for, or the whole document. */
const jsonGet: Rule = (argv) => {
  const paths: Buffer[] = []
  for (let i = 2; i < argv.length;) {
    const opt = word(argv[i])
    if (opt === 'INDENT' || opt === 'NEWLINE' || opt === 'SPACE') i += 2
    else paths.push(argv[i++]!)
  }
  return measure(
    paths.length === 0 ? [jsonSize(key(argv))] : paths.map((p) => jsonSize(key(argv), p)),
    (sizes) =>
      sum(sizes) > MAX_BYTES
        ? tooBig(name(argv), sum(sizes), 'Ask for a smaller path, such as JSON.GET key $.field.')
        : null,
  )
}

const jsonObjkeys: Rule = (argv) =>
  measure([probe('JSON.OBJLEN', key(argv), ...(argv[2] ? [argv[2]] : []))], ([size = 0]) =>
    size > MAX_ITEMS ? tooMany(name(argv), size, 'Ask for a narrower path.') : null,
  )

/** GET: one value, as big as it is. */
const get: Rule = (argv) =>
  measure([probe('STRLEN', key(argv))], ([size = 0]) =>
    size > MAX_BYTES
      ? tooBig(name(argv), size, `Read it in parts with GETRANGE key 0 ${MAX_BYTES - 1}.`)
      : null,
  )

const hget: Rule = (argv) =>
  measure([probe('HSTRLEN', key(argv), argv[2] ?? '')], ([size = 0]) =>
    size > MAX_BYTES ? tooBig(name(argv), size, 'Page the hash with HSCAN key 0 COUNT 100.') : null,
  )

/** GETRANGE key start end returns at most end - start + 1 bytes, fewer when the string is shorter. */
const getrange: Rule = (argv) => {
  const [start, stop] = [int(argv[2]), int(argv[3])]
  if (start === null || stop === null) return allow
  if (start >= 0 && stop >= 0 && stop - start + 1 <= MAX_BYTES) return allow
  return measure([probe('STRLEN', key(argv))], ([size = 0]) => {
    const covered = rangeCount(start, stop, size)
    return covered > MAX_BYTES
      ? tooBig(
          `${name(argv)} ${start} ${stop}`,
          covered,
          `Ask for ${MAX_BYTES} bytes or fewer at a time, such as 0 ${MAX_BYTES - 1}.`,
        )
      : null
  })
}

/** TS.RANGE and TS.REVRANGE cannot be sized beforehand, so COUNT must say how many samples. */
const tsRange: Rule = (argv) => {
  const count = int(option(argv, 4, 'COUNT', 1)?.[0])
  return count !== null && count >= 1 && count <= MAX_ITEMS
    ? allow
    : `${name(argv)} needs COUNT ${n(MAX_ITEMS)} or less.`
}

const names = (list: string): string[] => list.split(/\s+/).filter(Boolean)

const rest = (from: number) => (argv: Buffer[]) => argv.slice(from)

/**
 * Redis has no read-only session, so this list is the only thing between a caller and a write. It
 * is a whitelist of commands, with a sub-command rule where one name mixes reads and writes and a
 * size rule on every command whose reply is not small. Everything else is refused: KEYS (use
 * SCAN), SELECT, MULTI and EXEC, scripts of every kind (EVAL_RO and FCALL_RO included), blocking
 * and pub/sub commands, DUMP, SORT (it can STORE; use SORT_RO), PFCOUNT (it can rewrite the
 * sketch), CLIENT, and CONFIG (GET reads passwords, and a Valkey server names them primaryauth and
 * primaryuser). The console and MCP both run through it.
 */
const RULES = new Map<string, Rule>([
  ...names(
    `STRLEN EXISTS TYPE TTL PTTL EXPIRETIME PEXPIRETIME HEXISTS HSTRLEN HLEN LINDEX LLEN SISMEMBER
     SCARD SINTERCARD ZSCORE ZRANK ZREVRANK ZCARD ZCOUNT ZLEXCOUNT XLEN DBSIZE RANDOMKEY INFO PING
     ECHO TIME LASTSAVE BITCOUNT BITPOS GETBIT GEODIST JSON.TYPE JSON.STRLEN JSON.ARRLEN
     JSON.OBJLEN TS.GET TS.INFO`,
  ).map((command): [string, Rule] => [command, always]),
  ['OBJECT', withSubcommand('ENCODING', 'FREQ', 'IDLETIME', 'REFCOUNT')],
  ['MEMORY', withSubcommand('USAGE')],
  ['COMMAND', withSubcommand('COUNT', 'INFO', 'DOCS')],
  ['XINFO', xinfo],
  ['SCAN', scan(2)],
  ['HSCAN', scan(3)],
  ['SSCAN', scan(3)],
  ['ZSCAN', scan(3)],
  ['SRANDMEMBER', randomCount],
  ['HRANDFIELD', randomCount],
  ['ZRANDMEMBER', randomCount],
  ['SMEMBERS', wholeCollection('SCARD', 'Page with SSCAN key 0 COUNT 100.')],
  [
    'HGETALL',
    wholeCollection('HLEN', 'Page with HSCAN key 0 COUNT 100, or read fields with HMGET.'),
  ],
  ['HKEYS', wholeCollection('HLEN', 'Page with HSCAN key 0 COUNT 100 NOVALUES.')],
  ['HVALS', wholeCollection('HLEN', 'Page with HSCAN key 0 COUNT 100.')],
  ['SINTER', setAlgebra],
  ['SUNION', setAlgebra],
  ['SDIFF', setAlgebra],
  ['LRANGE', indexRange('LLEN')],
  ['ZREVRANGE', indexRange('ZCARD')],
  ['ZRANGE', zrange],
  ['ZRANGEBYSCORE', (argv) => byValue(argv, 'ZCOUNT', false)],
  ['ZREVRANGEBYSCORE', (argv) => byValue(argv, 'ZCOUNT', true)],
  ['ZRANGEBYLEX', (argv) => byValue(argv, 'ZLEXCOUNT', false)],
  ['ZREVRANGEBYLEX', (argv) => byValue(argv, 'ZLEXCOUNT', true)],
  ['XRANGE', xrange],
  ['XREVRANGE', xrange],
  ['XREAD', xread],
  ['LPOS', lpos],
  ['SORT_RO', sortRo],
  ['GEOSEARCH', geosearch],
  ['MGET', manyValues(rest(1), (_, k) => probe('STRLEN', k))],
  ['HMGET', manyValues(rest(2), (argv, field) => probe('HSTRLEN', key(argv), field))],
  ['SMISMEMBER', manyValues(rest(2))],
  ['ZMSCORE', manyValues(rest(2))],
  ['GEOPOS', manyValues(rest(2))],
  ['GEOHASH', manyValues(rest(2))],
  [
    'JSON.MGET',
    manyValues(
      (argv) => argv.slice(1, -1),
      (argv, k) => jsonSize(k, argv.at(-1)),
    ),
  ],
  ['GET', get],
  ['HGET', hget],
  ['GETRANGE', getrange],
  ['SUBSTR', getrange],
  ['JSON.GET', jsonGet],
  ['JSON.OBJKEYS', jsonObjkeys],
  ['TS.RANGE', tsRange],
  ['TS.REVRANGE', tsRange],
])

const INSTEAD: Record<string, string> = {
  KEYS: ' Use SCAN instead.',
  SELECT: ' Pick the database in the tab, or pass database, instead.',
}

/**
 * Decides from the arguments alone what the command needs: nothing, or the sizes in a `measure`
 * plan checked first. Throws a `RedisReadOnlyViolation` when the command is refused outright.
 */
export function planRedisReadOnly(argv: Buffer[]): Plan {
  const command = word(argv[0])
  if (command === '') throw new RedisReadOnlyViolation('The command is empty.')
  const rule = RULES.get(command)
  if (!rule) {
    throw new RedisReadOnlyViolation(
      `${/^[A-Z][A-Z0-9._-]*$/.test(command) ? command : 'This command'} is not on the read-only list.${INSTEAD[command] ?? ''}`,
    )
  }
  const plan = rule(argv)
  if (typeof plan === 'string') throw new RedisReadOnlyViolation(plan)
  return plan
}
