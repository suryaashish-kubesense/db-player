// Checks the /mcp endpoint for a Redis connection with the SDK's own client against a throwaway
// server and the Redis Stack container from dev/db-up.sh (port 16380):
// DB_PLAYER_DATA=/tmp/dbp-scratch/redis/db.sqlite vp dev --port 3701
// BASE_URL=http://localhost:3701 node dev/redis-mcp-check.mjs
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Redis } from 'ioredis'
import { rolldown } from 'vite/rolldown'

const BASE = process.env.BASE_URL ?? 'http://localhost:3701'
const appDb = process.env.DB_PLAYER_DATA ?? '/tmp/dbp-scratch/redis/db.sqlite'
const PORT = Number(process.env.REDIS_PORT ?? 16380)
const root = fileURLToPath(new URL('..', import.meta.url))

let failures = 0
let passes = 0
function check(name, ok, detail = '') {
  console.log(
    `${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${String(detail).slice(0, 140)})` : ''}`,
  )
  if (ok) passes++
  else failures++
}
const SHORT = (s) => String(s).replace(/\s+/g, ' ').slice(0, 110)

const admin = new Redis({ port: PORT, password: 'redis', db: 0 })
const admin1 = new Redis({ port: PORT, password: 'redis', db: 1 })
const admin2 = new Redis({ port: PORT, password: 'redis', db: 2 })
const LIMIT_KEYS = []

/** Every key's bytes (DUMP, so the type's full content) and the key count, per db, hashed. */
async function digest() {
  const out = {}
  for (const [name, client] of [
    ['db0', admin],
    ['db1', admin1],
  ]) {
    const hash = createHash('sha256')
    const keys = []
    let cursor = '0'
    do {
      const [next, batch] = await client.scanBuffer(cursor, 'COUNT', 2000)
      cursor = next.toString()
      keys.push(...batch)
    } while (cursor !== '0')
    keys.sort((a, b) => Buffer.compare(a, b))
    for (let i = 0; i < keys.length; i += 1000) {
      const slice = keys.slice(i, i + 1000)
      const pipeline = client.pipeline()
      for (const k of slice) pipeline.dumpBuffer(k)
      const dumps = await pipeline.exec()
      slice.forEach((k, n) => hash.update(k).update('\0').update(dumps[n][1]).update('\0'))
    }
    out[name] = `${await client.dbsize()}:${hash.digest('hex').slice(0, 16)}`
  }
  return JSON.stringify(out)
}
const before = await digest()

await fetch(BASE)
const store = new DatabaseSync(appDb)
store.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`)
store.exec(`DELETE FROM connections WHERE id LIKE 'rmcp-%'`)
store
  .prepare(
    `INSERT INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure)
     VALUES ('rmcp-redis', NULL, 'rmcp-redis', 'redis', '127.0.0.1', ?, '', 'redis', '0', 0)`,
  )
  .run(PORT)
store
  .prepare(
    `INSERT INTO connections (id, folder_id, name, kind, host, port, user, password, database, secure)
     VALUES ('rmcp-redis-db1', NULL, 'rmcp-redis-db1', 'redis', '127.0.0.1', ?, '', 'redis', '1', 0)`,
  )
  .run(PORT)
const existing = store.prepare(`SELECT value FROM settings WHERE key = 'mcp_token'`).get()
const token =
  existing?.value ??
  (() => {
    const t = `check-${crypto.randomUUID()}`
    store.prepare(`INSERT INTO settings (key, value) VALUES ('mcp_token', ?)`).run(t)
    return t
  })()

const client = new Client({ name: 'redis-mcp-check', version: '1.0.0' })
await client.connect(
  new StreamableHTTPClientTransport(new URL('/mcp', BASE), {
    requestInit: { headers: { Authorization: 'Bearer ' + String(token) } },
  }),
)
const call = async (name, args) => {
  const res = await client.callTool({ name, arguments: args })
  return { isError: res.isError === true, text: res.content.map((c) => c.text ?? '').join('\n') }
}
const run = (sql, database, connection = 'rmcp-redis') =>
  call('run_query', { connection, sql, ...(database === undefined ? {} : { database }) })

try {
  // list_connections and tool descriptions
  const listed = await call('list_connections', {})
  const rows = JSON.parse(listed.text)
  const mine = rows.find((r) => r.id === 'rmcp-redis')
  check(
    'list_connections shows the redis connection with kind redis',
    mine?.kind === 'redis' && mine.database === '0',
    JSON.stringify(mine),
  )
  check('list text has no password', !/"redis"[^,]*password|password/i.test(listed.text))
  const tools = (await client.listTools()).tools
  const describe = tools.find((t) => t.name === 'run_query').description
  check(
    'run_query describes Redis commands',
    /Redis command/i.test(describe) &&
      /redis/i.test(tools.find((t) => t.name === 'list_connections').description),
  )

  // the server modules, bundled to call the driver and the parser in this process
  const bundleDir = `${root}node_modules/.cache/dbp-redis-mcp-check/`
  mkdirSync(bundleDir, { recursive: true })
  writeFileSync(
    `${bundleDir}entry.ts`,
    `export { redisDriver } from '${root}src/server/drivers/redis'\nexport { parseRedisCommand, printRedisText, quoteRedisArg } from '${root}src/server/redisCommand'\nexport { planRedisReadOnly, rangeCount, REDIS_LIMITS } from '${root}src/server/redisReadonly'\n`,
  )
  const bundle = await rolldown({
    input: `${bundleDir}entry.ts`,
    platform: 'node',
    external: ['ioredis'],
  })
  await bundle.write({ file: `${bundleDir}server.mjs`, format: 'esm' })
  await bundle.close()
  const {
    redisDriver,
    parseRedisCommand,
    quoteRedisArg,
    printRedisText,
    planRedisReadOnly,
    rangeCount,
    REDIS_LIMITS,
  } = await import(`${bundleDir}server.mjs`)

  // reads, one or more per type
  const READS = [
    ['GET str:plain', (t) => t === '"hello redis"'],
    ['GET str:unicode', (t) => t === '"héllo wörld, 日本語"'],
    ['get str:plain', (t) => t === '"hello redis"'],
    ['   GET   str:plain  ', (t) => t === '"hello redis"'],
    ['GET "str:plain"', (t) => t === '"hello redis"'],
    ['"GET" \'str:plain\'', (t) => t === '"hello redis"'],
    ['GET "key with spaces ünïcode 日本"', (t) => t === '"value of the odd key"'],
    ['GET "bin\\x00\\xffk"', (t) => t === '"value of a binary key"'],
    ['MGET str:plain str:unicode', (t) => t.includes('hello redis') && t.includes('items: 2')],
    ['STRLEN str:1mb', (t) => t === '1048576'],
    ['GETRANGE str:plain 0 4', (t) => t === 'hello'],
    ['EXISTS str:plain nope', (t) => t === '1'],
    ['TYPE zset:scores', (t) => t === 'zset'],
    ['TYPE json:doc', (t) => t === 'ReJSON-RL'],
    ['TTL ttl:day', (t) => Number(t) > 80_000 && Number(t) <= 86_400],
    ['PTTL str:plain', (t) => t === '-1'],
    ['EXPIRETIME ttl:day', (t) => Number(t) > 1_700_000_000],
    ['OBJECT ENCODING str:plain', (t) => t === 'embstr'],
    ['OBJECT IDLETIME str:plain', (t) => Number(t) >= 0],
    ['MEMORY USAGE str:plain', (t) => Number(t) > 0],
    ['HGET hash:small name', (t) => t === 'Ada'],
    [
      'HGETALL hash:small',
      (t) => t.includes('name') && t.includes('Ada') && t.includes('"\\xde\\xad\\xbe\\xef"'),
    ],
    ['HLEN hash:big', (t) => t === '5000'],
    ['HSCAN hash:small 0', (t) => t.includes('items: 2')],
    ['HRANDFIELD hash:small', (t) => ['name', 'role', 'bin'].includes(t)],
    [
      'LRANGE list:big 0 2',
      (t) => t.includes('item 0') && t.includes('item 2') && t.includes('items: 3'),
    ],
    ['LLEN list:big', (t) => t === '1000'],
    ['LINDEX list:big 5', (t) => t === '"item 5"'],
    ['LPOS list:big "item 7"', (t) => t === '7'],
    ['SMEMBERS set:colors', (t) => t.includes('magenta') && t.includes('items: 5')],
    ['SCARD set:colors', (t) => t === '5'],
    ['SISMEMBER set:colors red', (t) => t === '1'],
    ['SINTER set:colors set:colors', (t) => t.includes('items: 5')],
    [
      'ZRANGE zset:scores 0 -1 WITHSCORES',
      (t) => t.includes('carol') && t.includes('25.5') && t.includes('items: 8'),
    ],
    ['ZSCORE zset:scores bob', (t) => t === '25.5'],
    ['ZCARD zset:scores', (t) => t === '4'],
    ['ZRANK zset:scores dave', (t) => t === '3'],
    ['ZRANGEBYSCORE zset:scores 10 30', (t) => t.includes('alice') && t.includes('bob')],
    ['XLEN stream:events', (t) => t === '300'],
    ['XRANGE stream:events - + COUNT 2', (t) => t.includes('items: 2') && t.includes('kind')],
    ['XINFO STREAM stream:events', (t) => t.includes('length')],
    ['XREAD COUNT 1 STREAMS stream:events 0', (t) => t.includes('stream:events')],
    ['JSON.GET json:doc', (t) => t.includes('a@x.io')],
    ['JSON.TYPE json:doc $', (t) => t.includes('object')],
    ['JSON.OBJKEYS json:doc $', (t) => t.includes('user') && t.includes('active')],
    ['SCAN 0 MATCH str:* COUNT 100', (t) => t.includes('items: 2')],
    ['DBSIZE', (t) => t === '20017'],
    ['INFO server', (t) => t.includes('redis_version')],
    ['PING', (t) => t === 'PONG'],
    ['TIME', (t) => t.includes('items: 2')],
    ['COMMAND COUNT', (t) => Number(t) > 100],
    ['SORT_RO list:big LIMIT 0 2 ALPHA', (t) => t.includes('items: 2')],
    ['BITCOUNT str:plain', (t) => Number(t) > 0],
    ['RANDOMKEY', (t) => t.length > 0],
  ]
  for (const [command, ok] of READS) {
    const r = await run(command)
    check(`read: ${command.trim()}`, !r.isError && ok(r.text), SHORT(r.text))
  }

  const other = await run('DBSIZE', '1')
  check('database picks the db index', !other.isError && other.text === '3', SHORT(other.text))
  const viaDefault = await run('DBSIZE', undefined, 'rmcp-redis-db1')
  check('a connection default db index is used', viaDefault.text === '3', SHORT(viaDefault.text))
  const bad = await run('DBSIZE', 'abc')
  check('a non-numeric db index is an error', bad.isError, SHORT(bad.text))
  const far = await run('DBSIZE', '999')
  check('an out-of-range db index is an error', far.isError, SHORT(far.text))

  const many = await run('LRANGE list:big 0 499')
  check(
    'arrays are capped at 200 rows with a note',
    many.text.split('\n').filter((l) => /^\d+\t/.test(l)).length === 200 &&
      /truncated/.test(many.text),
    SHORT(many.text.split('\n')[0]),
  )
  const big = await run('GET str:1mb')
  check(
    'a long value is truncated like a long SQL cell',
    big.text.length < 700 && big.text.includes('[truncated, 1048576 chars]'),
    big.text.length,
  )
  const missing = await run('GET nothing:here')
  check('a missing key is (nil)', missing.text === '(nil)', missing.text)
  const err = await run('HGETALL str:plain')
  check(
    'a Redis error reply is an error result',
    err.isError && /WRONGTYPE/.test(err.text),
    SHORT(err.text),
  )
  const unknown = await run('FOO bar')
  check(
    'an unknown command is refused as not allowed',
    unknown.isError && unknown.text.startsWith('Rejected:'),
    SHORT(unknown.text),
  )

  // refusals
  const REFUSED = [
    'SET a 1',
    'set a 1',
    '  SET a 1',
    'SET\ta 1',
    '"SET" a 1',
    "'SET' a 1",
    '"\\x53ET" a 1',
    '"s\\x65t" a 1',
    'SeT a 1',
    'DEL str:plain',
    'UNLINK str:plain',
    'FLUSHALL',
    'FLUSHALL ASYNC',
    'FLUSHDB',
    'FLUSHDB SYNC',
    'CONFIG SET maxmemory 1',
    'CONFIG GET requirepass',
    'CONFIG GET maxmemory',
    'CONFIG GET databases',
    'CONFIG GET primaryauth',
    'CONFIG GET primaryuser',
    'CONFIG GET prim*',
    'CONFIG GET *',
    'CONFIG GET require*',
    'CONFIG GET masterauth',
    'CONFIG REWRITE',
    'CONFIG RESETSTAT',
    'EVAL "return 1" 0',
    'EVAL_RO "return 1" 0',
    'EVALSHA abc 0',
    'EVALSHA_RO abc 0',
    'FCALL f 0',
    'FCALL_RO f 0',
    'FUNCTION FLUSH',
    'FUNCTION LOAD x',
    'SCRIPT FLUSH',
    'SCRIPT LOAD "return 1"',
    'MULTI',
    'EXEC',
    'DISCARD',
    'WATCH str:plain',
    'UNWATCH',
    'SELECT 1',
    'SELECT 0',
    'AUTH x',
    'HELLO 3',
    'RESET',
    'QUIT',
    'KEYS *',
    'KEYS str:*',
    'keys *',
    'XREAD BLOCK 100 STREAMS stream:events $',
    'XREAD block 0 streams stream:events $',
    'XREADGROUP GROUP g c STREAMS stream:events >',
    'XGROUP CREATE stream:events g $',
    'XADD stream:events * a b',
    'XDEL stream:events 1-1',
    'XTRIM stream:events MAXLEN 1',
    'XACK stream:events g 1-1',
    'ZRANGESTORE dst zset:scores 0 -1',
    'GEOSEARCHSTORE dst src FROMMEMBER a BYRADIUS 1 km',
    'GEORADIUS g 0 0 1 km STORE dst',
    'GEOADD g 0 0 a',
    'SORT list:big STORE dst',
    'SORT list:big',
    'OBJECT HELP',
    'OBJECT FREEZE x',
    'MEMORY PURGE',
    'MEMORY DOCTOR',
    'CLIENT KILL ID 1',
    'CLIENT LIST',
    'CLIENT ID',
    'CLIENT SETNAME x',
    'CLIENT PAUSE 1',
    'CLIENT NO-EVICT on',
    'CLIENT REPLY OFF',
    'SHUTDOWN',
    'SHUTDOWN NOSAVE',
    'DEBUG SLEEP 0',
    'DEBUG RELOAD',
    'DEBUG DIGEST',
    'DEBUG JMAP',
    'MIGRATE 127.0.0.1 1 str:plain 0 10',
    'RESTORE x 0 y',
    'DUMP str:plain',
    'COPY str:plain x',
    'RENAME str:plain x',
    'RENAMENX str:plain x',
    'MOVE str:plain 1',
    'EXPIRE str:plain 10',
    'PEXPIRE str:plain 10',
    'EXPIREAT str:plain 1',
    'PERSIST ttl:day',
    'TOUCH str:plain',
    'PUBLISH c m',
    'SPUBLISH c m',
    'SUBSCRIBE c',
    'PSUBSCRIBE c',
    'SSUBSCRIBE c',
    'UNSUBSCRIBE',
    'MONITOR',
    'WAIT 1 0',
    'WAITAOF 0 0 0',
    'APPEND str:plain x',
    'INCR cnt',
    'DECR cnt',
    'INCRBY cnt 1',
    'GETDEL str:plain',
    'GETEX str:plain EX 10',
    'GETSET str:plain x',
    'SETEX k 10 v',
    'SETNX k v',
    'MSET a 1',
    'SETRANGE str:plain 0 x',
    'SETBIT str:plain 0 1',
    'BITFIELD str:plain SET u8 0 1',
    'BITOP AND d a b',
    'HSET hash:small a b',
    'HDEL hash:small name',
    'HINCRBY hash:small n 1',
    'HSETNX hash:small a b',
    'LPUSH list:big a',
    'RPUSH list:big a',
    'LPOP list:big',
    'RPOP list:big',
    'LSET list:big 0 x',
    'LTRIM list:big 0 1',
    'LREM list:big 0 x',
    'LINSERT list:big BEFORE a b',
    'LMOVE list:big d LEFT RIGHT',
    'BLPOP list:big 1',
    'BRPOP list:big 1',
    'BLMOVE a b LEFT LEFT 1',
    'SADD set:colors x',
    'SREM set:colors red',
    'SPOP set:colors',
    'SMOVE set:colors d red',
    'SINTERSTORE d a b',
    'SUNIONSTORE d a b',
    'SDIFFSTORE d a b',
    'ZADD zset:scores 1 x',
    'ZREM zset:scores bob',
    'ZINCRBY zset:scores 1 bob',
    'ZPOPMIN zset:scores',
    'ZPOPMAX zset:scores',
    'BZPOPMIN zset:scores 1',
    'ZREMRANGEBYRANK zset:scores 0 0',
    'ZUNIONSTORE d 1 zset:scores',
    'ZINTERSTORE d 1 zset:scores',
    'JSON.SET json:doc $.x 1',
    'JSON.DEL json:doc',
    'JSON.NUMINCRBY json:doc $.x 1',
    'JSON.ARRAPPEND json:doc $.user.emails "c"',
    'PFADD hll a',
    'PFCOUNT hll',
    'PFMERGE d a',
    'ACL SETUSER x on',
    'ACL LIST',
    'ACL WHOAMI',
    'SAVE',
    'BGSAVE',
    'BGREWRITEAOF',
    'REPLICAOF NO ONE',
    'SLAVEOF NO ONE',
    'MODULE UNLOAD x',
    'MODULE LIST',
    'SWAPDB 0 1',
    'LATENCY RESET',
    'SLOWLOG RESET',
    'SLOWLOG GET',
    'COMMAND',
    'COMMAND LIST',
    'COMMAND GETKEYS SET a 1',
    'TS.ADD ts 1 1',
    'TS.CREATE ts',
    'FT.CREATE i ON HASH SCHEMA a TEXT',
    'FT.DROPINDEX i',
    'BF.ADD b x',
    'GET a\nSET b 1',
    'GET a\r\nSET b 1',
    'GET\nSET b 1',
    'SET a "unterminated',
    'S"E"T a 1',
    'GET a"b"',
    'XINFO HELP',
  ]
  const accepted = []
  let withReason = 0
  for (const command of REFUSED) {
    const r = await run(command)
    if (!r.isError) accepted.push(command)
    else if (r.text.startsWith('Rejected:')) withReason++
    else
      console.log(`  refused without "Rejected:": ${JSON.stringify(command)} -> ${SHORT(r.text)}`)
  }
  check(
    `${REFUSED.length} write, dangerous and malformed commands are all refused`,
    accepted.length === 0,
    accepted.join(' | '),
  )
  check(
    'every refusal explains itself with "Rejected:"',
    withReason === REFUSED.length,
    `${withReason}/${REFUSED.length}`,
  )
  for (const blank of ['   ', '\t', '\n'])
    check(
      `a blank command ${JSON.stringify(blank)} is refused`,
      (await run(blank)).text.startsWith('Rejected:'),
    )
  for (const command of ['GET', 'XINFO STREAM', 'OBJECT ENCODING', 'SORT_RO list:big STORE dst']) {
    const r = await run(command)
    check(
      `${command} reaches Redis and fails there, writing nothing`,
      r.isError && r.text.startsWith('ERR'),
      SHORT(r.text),
    )
  }

  // harmless oddities that reach Redis and cannot write
  const semi = await run('GET str:plain; SET semi 1')
  check(
    'a semicolon is part of an argument, never a second command',
    semi.isError && !semi.text.startsWith('Rejected') && (await admin.exists('semi')) === 0,
    SHORT(semi.text),
  )
  const keyNamedSet = await run('GET set')
  check(
    'a key named like a command is just a key',
    !keyNamedSet.isError && keyNamedSet.text === '(nil)',
  )
  const blockKey = await run('XREAD COUNT 1 STREAMS block 0')
  check(
    'XREAD with a stream named block is not mistaken for BLOCK',
    /XREAD|stream|ERR|\(nil\)|Unbalanced/.test(blockKey.text),
    SHORT(blockKey.text),
  )

  // an SQL statement sent to a Redis connection is a command Redis does not have
  const sqlOnRedis = await run('SELECT * FROM users')
  check(
    'SQL sent to a Redis connection is refused',
    sqlOnRedis.isError && sqlOnRedis.text.startsWith('Rejected:'),
    SHORT(sqlOnRedis.text),
  )

  // size limits: the big collections live in db 2 for the length of the run, so db0 and db1 stay as seeded
  const mk = (key) => (LIMIT_KEYS.push(key), key)
  const range = (n, f) => Array.from({ length: n }, (_, i) => f(i))
  const fill = admin2.pipeline()
  fill.rpush(mk('limits:list'), ...range(5000, (i) => `item ${i}`))
  fill.sadd(mk('limits:set'), ...range(5000, (i) => `m${i}`))
  fill.sadd(mk('limits:set2'), ...range(5000, (i) => `m${i + 2500}`))
  fill.zadd(mk('limits:zset'), ...range(5000, (i) => [i, `z${i}`]).flat())
  fill.zadd(mk('limits:zlex'), ...range(5000, (i) => [0, `l${String(i).padStart(4, '0')}`]).flat())
  fill.hset(mk('limits:hash'), ...range(5000, (i) => [`f${i}`, `v${i}`]).flat())
  fill.set(mk('limits:str'), 'y'.repeat(1024 * 1024 + 1))
  fill.hset(mk('limits:bighash'), 'f', 'y'.repeat(1024 * 1024 + 1))
  fill.set(mk('limits:small'), 'tiny')
  fill.call(
    'JSON.SET',
    mk('limits:json'),
    '$',
    JSON.stringify({ small: 1, big: 'y'.repeat(1_300_000) }),
  )
  fill.call(
    'JSON.SET',
    mk('limits:jsonkeys'),
    '$',
    JSON.stringify(Object.fromEntries(range(2000, (i) => [`k${i}`, i]))),
  )
  fill.call(
    'GEOADD',
    mk('limits:geo'),
    ...range(1500, (i) => [(i % 100) / 10, Math.floor(i / 100) / 10, `g${i}`]).flat(),
  )
  fill.call('TS.CREATE', mk('limits:ts'))
  for (let i = 1; i <= 50; i++) fill.call('TS.ADD', 'limits:ts', i, i)
  for (let i = 0; i < 1500; i++) fill.xadd(mk('limits:stream'), '*', 'n', String(i))
  const filled = await fill.exec()
  check(
    'size-limit fixtures are in db 2',
    filled.every(([e]) => e === null),
    filled.find(([e]) => e)?.[0]?.message,
  )

  const BIG = '2'
  const limit = (command, pattern, name = command) =>
    run(command, BIG).then((r) =>
      check(
        `limit: ${name} is refused and says what to use`,
        r.isError && r.text.startsWith('Rejected:') && pattern.test(r.text),
        SHORT(r.text),
      ),
    )
  const fine = (command, test = () => true) =>
    run(command, BIG).then((r) =>
      check(`limit: ${command} still works`, !r.isError && test(r.text), SHORT(r.text)),
    )

  await limit('SCAN 0 COUNT 100000000', /COUNT 100,000,000 is above 1,000/)
  await limit('SCAN 0 MATCH x COUNT 1001', /above 1,000/)
  await limit('scan 0 count 5000', /above 1,000/, 'lower-case SCAN 0 count 5000')
  await limit('HSCAN limits:hash 0 COUNT 5000', /page with the returned cursor/)
  await limit('SSCAN limits:set 0 COUNT 5000', /above 1,000/)
  await limit('ZSCAN limits:zset 0 COUNT 5000 MATCH z*', /above 1,000/)
  await limit('SRANDMEMBER limits:set -1000000000', /outside -1,000 to 1,000/)
  await limit('SRANDMEMBER limits:set 1001', /outside -1,000 to 1,000/)
  await limit('HRANDFIELD limits:hash -99999999999 WITHVALUES', /outside -1,000 to 1,000/)
  await limit('ZRANDMEMBER limits:zset 2000000000 WITHSCORES', /outside -1,000 to 1,000/)
  await limit('SMEMBERS limits:set', /5,000 items.*SSCAN/)
  await limit('HGETALL limits:hash', /5,000 items.*HSCAN/)
  await limit('HKEYS limits:hash', /5,000 items.*HSCAN/)
  await limit('HVALS limits:hash', /5,000 items.*HSCAN/)
  await limit('SINTER limits:set limits:set2', /10,000 items.*SSCAN/)
  await limit('SUNION limits:set limits:set2', /10,000 items/)
  await limit('SDIFF limits:set limits:set2', /10,000 items/)
  await limit('LRANGE limits:list 0 -1', /LRANGE 0 -1 would return 5,000 items/)
  await limit('LRANGE limits:list 0 1000', /1,001 items/)
  await limit('LRANGE limits:list -5000 -1', /5,000 items/)
  await limit('ZRANGE limits:zset 0 -1', /5,000 items/)
  await limit('ZREVRANGE limits:zset 0 -1 WITHSCORES', /5,000 items/)
  await limit('ZRANGE limits:zset -inf +inf BYSCORE', /LIMIT 0 1000/)
  await limit('ZRANGE limits:zset +inf -inf BYSCORE REV', /5,000 items/)
  await limit('ZRANGE limits:zlex - + BYLEX', /5,000 items/)
  await limit('ZRANGEBYSCORE limits:zset -inf +inf', /5,000 items/)
  await limit('ZREVRANGEBYSCORE limits:zset +inf -inf WITHSCORES', /5,000 items/)
  await limit('ZRANGEBYLEX limits:zlex - +', /5,000 items/)
  await limit('ZREVRANGEBYLEX limits:zlex + -', /5,000 items/)
  await limit(
    'ZRANGEBYSCORE limits:zset -inf +inf LIMIT 0 -1',
    /5,000 items/,
    'ZRANGEBYSCORE with LIMIT 0 -1',
  )
  await limit(
    'ZRANGEBYSCORE limits:zset -inf +inf LIMIT 0 99999',
    /5,000 items/,
    'ZRANGEBYSCORE with LIMIT 0 99999',
  )
  await limit('XRANGE limits:stream - +', /1,500 items.*COUNT 1000/)
  await limit('XREVRANGE limits:stream + -', /1,500 items/)
  await limit('XRANGE limits:stream - + COUNT 5000', /1,500 items/)
  await limit('XREAD STREAMS limits:stream 0', /1,500 items.*COUNT/)
  await limit('XREAD COUNT 600 STREAMS limits:stream limits:stream 0 0', /1,500 items|3,000 items/)
  await limit('XINFO STREAM limits:stream FULL COUNT 0', /outside 1 to 1,000/)
  await limit('SORT_RO limits:list ALPHA', /5,000 items.*LIMIT 0 1000/)
  await limit('SORT_RO limits:list ALPHA LIMIT 0 600 GET # GET #', /1,200 items/)
  await limit('SORT_RO limits:set ALPHA', /5,000 items/, 'SORT_RO on a set')
  await limit('GEOSEARCH limits:geo FROMLONLAT 0 0 BYRADIUS 100000 km', /1,500 items.*COUNT 1000/)
  await limit('LPOS limits:list "item 7" COUNT 0', /5,000 items/)
  await limit(
    'GET limits:str',
    /1,048,577 bytes.*GETRANGE limits:str 0 1048575|GETRANGE key 0 1048575/,
  )
  await limit('GETRANGE limits:str 0 -1', /1,048,577 bytes/)
  await limit(
    'GETRANGE limits:str -2000000 -1',
    /1,048,577 bytes/,
    'GETRANGE with a negative start',
  )
  await limit('SUBSTR limits:str 0 -1', /1,048,577 bytes/)
  await limit('HGET limits:bighash f', /1,048,577 bytes/)
  await limit('MGET limits:str limits:str', /2,097,154 bytes/)
  await limit(
    `MGET ${range(2000, (i) => `k${i}`).join(' ')}`,
    /2,000 arguments.*1,000/,
    'MGET with 2,000 args',
  )
  await limit(
    `HMGET limits:hash ${range(2000, (i) => `f${i}`).join(' ')}`,
    /2,000 arguments/,
    'HMGET with 2,000 fields',
  )
  await limit(
    `SMISMEMBER limits:set ${range(2000, (i) => `m${i}`).join(' ')}`,
    /2,000 arguments/,
    'SMISMEMBER with 2,000 members',
  )
  await limit(
    `ZMSCORE limits:zset ${range(2000, (i) => `z${i}`).join(' ')}`,
    /2,000 arguments/,
    'ZMSCORE with 2,000 members',
  )
  await limit(
    `JSON.MGET ${range(2000, (i) => `limits:json${i}`).join(' ')} $.small`,
    /2,000 arguments/,
    'JSON.MGET with 2,000 keys',
  )
  await limit('JSON.MGET limits:json limits:json $', /bytes/)
  await limit('JSON.GET limits:json', /bytes.*smaller path/)
  await limit('JSON.GET limits:json $.big', /bytes/, 'JSON.GET of a big path')
  await limit('JSON.OBJKEYS limits:jsonkeys $', /2,000 items/)
  await limit('TS.RANGE limits:ts - +', /needs COUNT 1,000 or less/)
  await limit('TS.REVRANGE limits:ts - + COUNT 5000', /needs COUNT/)

  await fine('SCAN 0 COUNT 1000', (t) => /items: 2/.test(t))
  await fine('SCAN 0 MATCH COUNT COUNT 5', (t) => /items: 2/.test(t))
  await fine('SRANDMEMBER limits:set -1000', (t) => /items: 1000/.test(t))
  await fine('HRANDFIELD limits:hash 1000 WITHVALUES', (t) => /items: 2000/.test(t))
  await fine('LRANGE limits:list 0 999', (t) => /items: 1000/.test(t))
  await fine('LRANGE limits:list -5 -1', (t) => /items: 5/.test(t) && t.includes('item 4999'))
  await fine('LRANGE limits:list 4990 99999', (t) => /items: 10/.test(t))
  await fine('ZRANGE limits:zset 0 9 WITHSCORES', (t) => /items: 20/.test(t))
  await fine('ZRANGE limits:zset -inf +inf BYSCORE LIMIT 0 10', (t) => /items: 10/.test(t))
  await fine('ZRANGE limits:zset 10 20 BYSCORE', (t) => /items: 11/.test(t))
  await fine('ZRANGE limits:zset (20 +inf BYSCORE REV LIMIT 0 3', () => true)
  await fine('ZRANGE limits:zset (4995 +inf BYSCORE', (t) => /items: 4/.test(t))
  await fine('ZRANGEBYLEX limits:zlex - + LIMIT 0 5', (t) => /items: 5/.test(t))
  await fine('ZREVRANGEBYSCORE limits:zset 9 5', (t) => /items: 5/.test(t))
  await fine('XRANGE limits:stream - + COUNT 10', (t) => /items: 10/.test(t))
  await fine('XRANGE limits:stream - + COUNT 1000', (t) => /items: 1000/.test(t))
  await fine('XREAD COUNT 10 STREAMS limits:stream 0', (t) => t.includes('limits:stream'))
  await fine('XINFO STREAM limits:stream FULL COUNT 5', (t) => /length/.test(t))
  await fine('SORT_RO limits:list ALPHA LIMIT 0 10', (t) => /items: 10/.test(t))
  await fine('SORT_RO limits:list ALPHA LIMIT 0 500 GET # GET #', (t) => /items: 1000/.test(t))
  await fine('GEOSEARCH limits:geo FROMLONLAT 0 0 BYRADIUS 100000 km COUNT 7', (t) =>
    /items: 7/.test(t),
  )
  await fine('LPOS limits:list "item 7" COUNT 3', (t) => t.includes('7'))
  await fine('GET limits:small', (t) => t === 'tiny')
  await fine('GETRANGE limits:str 0 1048575', (t) => t.includes('[truncated, 1048576 chars]'))
  await fine('GETRANGE limits:str -5 -1', (t) => t === 'yyyyy')
  await fine('GETRANGE limits:str 1048570 99999999', (t) => t === 'yyyyyyy')
  await fine('SUBSTR limits:small 0 -1', (t) => t === 'tiny')
  await fine('HGET limits:hash f7', (t) => t === 'v7')
  await fine('JSON.GET limits:json $.small', (t) => t === '[1]')
  await fine('JSON.GET limits:jsonkeys $.k5', (t) => t === '[5]')
  await fine('JSON.OBJKEYS limits:json $', (t) => t.includes('small'))
  await fine('TS.RANGE limits:ts - + COUNT 5', (t) => /items: 5/.test(t))
  await fine('TS.REVRANGE limits:ts - + COUNT 1000', (t) => /items: 50/.test(t))
  await fine('MGET str:plain str:unicode limits:small', (t) => /items: 3/.test(t))
  await fine(`MGET ${range(1000, (i) => `nokey${i}`).join(' ')}`, (t) => /items: 1000/.test(t))
  const mixed = await run('HGETALL limits:small', BIG)
  check(
    'a wrong-type key still answers WRONGTYPE after the size probe',
    mixed.isError && /WRONGTYPE/.test(mixed.text),
    SHORT(mixed.text),
  )
  const gone = await run('SMEMBERS limits:nothing', BIG)
  check('a missing key is an empty reply, not a refusal', !gone.isError, SHORT(gone.text))
  const arity = await run('SMEMBERS', BIG)
  check(
    'a missing argument reaches Redis and fails there',
    arity.isError && arity.text.startsWith('ERR'),
    SHORT(arity.text),
  )
  check(
    'the small collections in db0 still read whole',
    (await run('SMEMBERS set:colors')).text.includes('items: 5') &&
      (await run('HGETALL hash:small')).text.includes('Ada') &&
      (await run('LRANGE list:big 0 -1')).text.includes('items: 1000'),
  )
  for (const command of ['HGETALL hash:big', 'HKEYS hash:big', 'HVALS hash:big'])
    check(
      `limit: ${command} on the 5,000-field seed hash is refused`,
      (await run(command)).text.startsWith('Rejected:'),
    )
  check(
    'XRANGE - + on the 300-entry seed stream is under the limit and works',
    /items: 300/.test((await run('XRANGE stream:events - +')).text),
  )
  check(
    'the 1 MiB seed string sits at the limit and still reads',
    (await run('GET str:1mb')).text.includes('[truncated, 1048576 chars]'),
  )

  // MCP database argument
  for (const database of [
    'abc',
    '-1',
    '1.5',
    '1e2',
    ' 1',
    '1 ',
    '+1',
    '0x1',
    '10000',
    '99999999999999999999',
    '٣',
  ])
    check(
      `database ${JSON.stringify(database)} is refused for Redis`,
      await run('DBSIZE', database).then((r) => r.isError && /db index.*0 to 9999/.test(r.text)),
    )
  const emptyDb = await run('DBSIZE', '')
  check('an empty database argument is refused', emptyDb.isError, SHORT(emptyDb.text))
  for (const database of ['0', '1', '007', '15'])
    check(
      `database ${JSON.stringify(database)} is accepted`,
      !(await run('DBSIZE', database)).isError,
    )
  const beyond = await run('DBSIZE', '9999')
  check(
    'database "9999" passes the validator and Redis answers for its own range',
    beyond.isError && !/0 to 9999/.test(beyond.text),
    SHORT(beyond.text),
  )

  // binary values print in quoted form that parses back
  const seen = []
  let cursor = '0'
  do {
    const r = await run(`SCAN ${cursor} MATCH bin* COUNT 1000`)
    const lines = r.text.split('\n').filter((l) => /^\d+\t/.test(l))
    cursor = lines[0].split('\t')[1]
    for (const cells of lines.slice(1)) seen.push(...cells.split('\t').slice(1))
  } while (cursor !== '0')
  const binKey = seen.find((c) => c.startsWith('"'))
  check('a binary key prints in quoted form', binKey === '"bin\\x00\\xffk"', JSON.stringify(seen))
  const viaType = await run(`TYPE ${binKey}`)
  check(
    'the binary key from SCAN output goes straight into TYPE',
    viaType.text === 'string',
    viaType.text,
  )
  const viaGet = await run(`GET ${binKey}`)
  check('and into GET', viaGet.text === '"value of a binary key"', viaGet.text)
  const binValue = await run('GET str:binary')
  check(
    'a binary value prints in quoted form',
    binValue.text === '"\\x00\\xff\\xfe\\x80AB\\xc3"',
    binValue.text,
  )
  check(
    'hash values do too',
    (await run('HGETALL hash:small')).text.includes('\t"\\xde\\xad\\xbe\\xef"'),
  )
  check(
    'and no longer as 0x hex that a text value could imitate',
    !(await run('HGETALL hash:small')).text.includes('0xdeadbeef'),
  )
  await admin2.set('0xdeadbeef', '0xdeadbeef')
  LIMIT_KEYS.push('0xdeadbeef')
  const hexLike = await run('GET 0xdeadbeef', BIG)
  check(
    'a text value that looks like hex stays bare, so it differs from the binary one',
    hexLike.text === '0xdeadbeef' && hexLike.text !== binValue.text,
  )
  const odd = [
    'say "hi"',
    '"starts with a quote',
    'tab\there',
    'line\nbreak',
    'back\\slash',
    'bell\x07',
    'del\x7f',
    'ünïcode "日本"',
  ]
  for (const text of odd) {
    await admin2.set(text, `v:${text}`)
    LIMIT_KEYS.push(text)
  }
  const keysInDb2 = await run('SCAN 0 MATCH * COUNT 1000', BIG)
  const cells =
    keysInDb2.text
      .split('\n')
      .filter((l) => l.startsWith('1	'))[0]
      ?.split('\t')
      .slice(1) ?? []
  for (const text of odd) {
    const printed = cells.find(
      (c) => (c.startsWith('"') ? parseRedisCommand(`X ${c}`)[1].toString() : c) === text,
    )
    const back = printed === undefined ? undefined : await run(`GET ${printed}`, BIG)
    const value =
      back === undefined
        ? undefined
        : back.text.startsWith('"')
          ? parseRedisCommand(`X ${back.text}`)[1].toString()
          : back.text
    check(
      `key ${JSON.stringify(text)} prints quoted and round-trips to its value`,
      value === `v:${text}`,
      `${printed} -> ${back?.text}`,
    )
  }
  check(
    'keys that need no quoting stay bare',
    cells.includes('limits:small') && cells.includes('0xdeadbeef'),
  )

  const after = await digest()
  check(
    'DBSIZE and a content digest of every key are identical before and after',
    before === after,
    `${before} -> ${after}`,
  )
  check(
    'nothing was created: no stray keys',
    (await admin.exists('a', 'b', 'k', 'd', 'cnt', 'dst', 'x', 'semi', 'hll', 'ts')) === 0,
  )
  check(
    'the shared client did not change db (SELECT never ran)',
    (await run('DBSIZE')).text === '20017',
  )

  // the driver refuses on its own, with the pre-check bypassed
  // the driver refuses on its own, with the pre-check bypassed
  const conn = {
    id: 'bypass-redis',
    folderId: null,
    name: 'bypass',
    kind: 'redis',
    host: '127.0.0.1',
    port: PORT,
    user: '',
    password: 'redis',
    database: '0',
    secure: false,
  }
  const DIRECT = [
    'SET a 1',
    'DEL str:plain',
    'FLUSHALL',
    'FLUSHDB',
    'CONFIG SET maxmemory 1',
    'EVAL "return 1" 0',
    'KEYS *',
    'SELECT 1',
    'MULTI',
    'RENAME str:plain x',
    'EXPIRE str:plain 1',
    'HSET hash:small a b',
    'SORT list:big STORE d',
    'XADD stream:events * a b',
    'DEBUG SLEEP 0',
    'SHUTDOWN NOSAVE',
    'XREAD BLOCK 10 STREAMS stream:events $',
  ]
  const refusedDirect = []
  for (const c of DIRECT) {
    try {
      await redisDriver.command(conn, 0, parseRedisCommand(c))
    } catch {
      refusedDirect.push(c)
    }
  }
  check(
    `the driver alone, with the MCP pre-check bypassed, refuses all ${DIRECT.length} writes`,
    refusedDirect.length === DIRECT.length,
    `${refusedDirect.length} refused`,
  )
  check('data is unchanged after the bypass attempts', (await digest()) === before)

  const selected = await redisDriver.command(conn, 0, parseRedisCommand('SELECT 1')).then(
    () => 'ran',
    (e) => e.message,
  )
  check(
    'the driver has no writable path: SELECT is refused',
    /Pick the database/.test(selected),
    selected,
  )
  const blocking = await redisDriver.command(conn, 0, parseRedisCommand('BLPOP nothing 1')).then(
    () => 'ran',
    (e) => e.message,
  )
  check(
    'blocking commands are refused by the driver',
    /not on the read-only list/.test(blocking),
    blocking,
  )
  const onDb1 = await redisDriver.command(conn, 1, parseRedisCommand('DBSIZE'))
  const onDb0 = await redisDriver.command(conn, 0, parseRedisCommand('DBSIZE'))
  check(
    'one client per db: no db selection leaks between calls',
    onDb1.v === '3' && onDb0.v === '20017',
    `${onDb1.v} / ${onDb0.v}`,
  )
  await redisDriver.dispose('bypass-redis')
  const burst = await Promise.all(
    Array.from({ length: 24 }, (_, i) =>
      redisDriver.command(conn, i % 2, parseRedisCommand('DBSIZE')),
    ),
  )
  check(
    'a burst of first calls on a fresh pool each run in their own db',
    burst.every((r, i) => r.v === (i % 2 ? '3' : '20017')),
    burst.map((r) => r.v).join(','),
  )
  await redisDriver.dispose('bypass-redis')

  // the parser
  const parsed = (s) => parseRedisCommand(s).map((b) => b.toString('latin1'))
  check(
    'parser: quotes, escapes and bytes',
    JSON.stringify(parsed('SET "a b" \'c d\' "x\\n\\t\\"y\\\\" "\\xe2\\x9c\\x93" \'it\\\'s\'')) ===
      JSON.stringify(['SET', 'a b', 'c d', 'x\n\t"y\\', 'â\u009c\u0093', "it's"]),
    JSON.stringify(parsed('SET "a b" \'c d\' "x\\n\\t\\"y\\\\" "\\xe2\\x9c\\x93" \'it\\\'s\'')),
  )
  check('parser: single quotes keep backslashes literal', parsed("GET 'a\\nb'")[1] === 'a\\nb')
  // the allowlist and the quoting, without Redis
  const argv = (text) => parseRedisCommand(text)
  const plan = (text) => planRedisReadOnly(argv(text))
  const refusal = (text) => {
    try {
      plan(text)
      return null
    } catch (error) {
      return error.message
    }
  }
  check(
    'limits: 1,000 items and 1 MiB',
    REDIS_LIMITS.maxItems === 1000 && REDIS_LIMITS.maxBytes === 1048576,
  )
  check('plan: a small SCAN COUNT needs no probe', plan('SCAN 0 COUNT 1000').kind === 'allow')
  check('plan: SCAN COUNT 1001 is refused', /above 1,000/.test(refusal('SCAN 0 COUNT 1001')))
  check(
    'plan: a MATCH pattern named COUNT is not a count',
    plan('SCAN 0 MATCH COUNT COUNT 5').kind === 'allow',
  )
  check(
    'plan: HSCAN reads COUNT after the key and cursor',
    /above 1,000/.test(refusal('HSCAN h 0 NOVALUES COUNT 99999')),
  )
  check(
    'plan: an explicit LRANGE inside the limit needs no probe',
    plan('LRANGE k 0 999').kind === 'allow',
  )
  const lrange = plan('LRANGE k 0 -1')
  check(
    'plan: LRANGE 0 -1 asks for LLEN and decides on it',
    lrange.kind === 'measure' &&
      lrange.probes[0].argv.map(String).join(' ') === 'LLEN k' &&
      lrange.verdict([1000]) === null &&
      /1,001/.test(lrange.verdict([1001])),
  )
  check(
    'plan: ZRANGE BYSCORE REV swaps min and max for ZCOUNT',
    plan('ZRANGE z +inf -inf BYSCORE REV').probes[0].argv.map(String).join(' ') ===
      'ZCOUNT z -inf +inf',
  )
  check(
    'plan: ZREVRANGEBYLEX swaps for ZLEXCOUNT',
    plan('ZREVRANGEBYLEX z + -').probes[0].argv.map(String).join(' ') === 'ZLEXCOUNT z - +',
  )
  check(
    'plan: a LIMIT inside the limit replaces the probe',
    plan('ZRANGEBYSCORE z -inf +inf LIMIT 5 10').kind === 'allow',
  )
  check(
    'plan: LIMIT -1 means all, so it is probed',
    plan('ZRANGEBYSCORE z -inf +inf LIMIT 0 -1').kind === 'measure',
  )
  check(
    'plan: SINTER probes each SCARD',
    plan('SINTER a b c').probes.length === 3 &&
      /3,001/.test(plan('SINTER a b c').verdict([1000, 1000, 1001])),
  )
  check(
    'plan: MGET probes each STRLEN and sums the bytes',
    /bytes/.test(plan('MGET a b').verdict([600_000, 600_000])) &&
      plan('MGET a b').verdict([1, 2]) === null,
  )
  check(
    'plan: 1,001 MGET keys are refused before any probe',
    /1,001 arguments/.test(
      refusal(`MGET ${Array.from({ length: 1001 }, (_, i) => `k${i}`).join(' ')}`),
    ),
  )
  check(
    'plan: GET probes STRLEN, GETRANGE 0 99 needs none',
    plan('GET k').probes[0].argv.map(String).join(' ') === 'STRLEN k' &&
      plan('GETRANGE k 0 99').kind === 'allow',
  )
  check(
    'plan: JSON.GET sizes the path with a MEMORY USAGE fallback',
    (() => {
      const p = plan('JSON.GET k $.a').probes[0]
      return (
        p.argv.map(String).join(' ') === 'JSON.DEBUG MEMORY k $.a' &&
        p.fallback.map(String).join(' ') === 'MEMORY USAGE k'
      )
    })(),
  )
  check(
    'plan: SORT_RO counts GET patterns',
    /1,200/.test(plan('SORT_RO k LIMIT 0 600 GET a GET b').verdict?.([5000]) ?? 'no verdict'),
  )
  check(
    'plan: XREAD COUNT is per stream',
    plan('XREAD COUNT 400 STREAMS a b 0 0').kind === 'allow' &&
      plan('XREAD COUNT 600 STREAMS a b 0 0').kind === 'measure',
  )
  check('plan: XREAD BLOCK stays refused', /BLOCK/.test(refusal('XREAD BLOCK 5 STREAMS a $')))
  check(
    'plan: CONFIG is not on the list',
    /not on the read-only list/.test(refusal('CONFIG GET maxmemory')),
  )
  check(
    'plan: an empty argv is refused',
    /empty/.test(
      (() => {
        try {
          planRedisReadOnly([])
        } catch (error) {
          return error.message
        }
        return ''
      })(),
    ),
  )
  check(
    'rangeCount follows Redis index math',
    [
      rangeCount(0, -1, 10) === 10,
      rangeCount(-3, -1, 10) === 3,
      rangeCount(5, 100, 10) === 5,
      rangeCount(8, 2, 10) === 0,
      rangeCount(20, 30, 10) === 0,
      rangeCount(-100, 2, 10) === 3,
      rangeCount(0, -1, 0) === 0,
    ].every(Boolean),
  )

  const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i])
  const randomBytes = (n) =>
    Buffer.from(Array.from({ length: n }, () => Math.floor(Math.random() * 256)))
  let roundTrips = 0
  for (let i = 0; i < 2000; i++) {
    const bytes = randomBytes(i % 17)
    const back = parseRedisCommand(`GET ${quoteRedisArg(bytes)}`)[1]
    if (back !== undefined && same(back, bytes)) roundTrips++
  }
  check(
    'quoting: 2,000 random byte strings parse back to the same bytes',
    roundTrips === 2000,
    roundTrips,
  )
  const every = Buffer.from(Array.from({ length: 256 }, (_, i) => i))
  check(
    'quoting: all 256 byte values round-trip',
    same(parseRedisCommand(`GET ${quoteRedisArg(every)}`)[1], every),
  )
  const texts = [
    '',
    ' ',
    '"',
    '\\',
    '\\x41',
    'a"b',
    "it's",
    'tab\t',
    'nl\n',
    '日本語 "x"',
    '\x00\x1f\x7f',
    '😀',
  ]
  check(
    'quoting: strings parse back to their UTF-8 bytes',
    texts.every((t) => same(parseRedisCommand(`GET ${quoteRedisArg(t)}`)[1], Buffer.from(t))),
  )

  // a key printed bare or quoted by the MCP rule pastes back as the same bytes
  const pasted = (printed) => parseRedisCommand(`GET ${printed}`)
  const rendersBack = (text) => {
    const argv = pasted(printRedisText(text))
    return argv.length === 2 && same(argv[1], Buffer.from(text))
  }
  const keys = ['user name', "'abc", "a'b", '""', '', '\t', '\ufeff', 'a\ufeffb', '\u00a0', '\\x41']
  check(
    'printing: awkward keys paste back as the same bytes',
    keys.every(rendersBack),
    keys.filter((k) => !rendersBack(k)),
  )
  check(
    'printing: a plain key stays bare and an awkward one is quoted',
    printRedisText('user:1') === 'user:1' &&
      printRedisText('user name') === '"user name"' &&
      printRedisText('') === '""' &&
      printRedisText("a'b") === `"a'b"`,
  )
  const badBytes = []
  for (let b = 0; b < 256; b++) {
    const buf = Buffer.from([b])
    const printed = b < 0x80 ? printRedisText(String.fromCharCode(b)) : quoteRedisArg(buf)
    const argv = pasted(printed)
    if (argv.length !== 2 || !same(argv[1], buf)) badBytes.push(b)
  }
  check(
    'printing: all 256 single bytes paste back as the same bytes',
    badBytes.length === 0,
    badBytes,
  )
  const badPoints = []
  for (let cp = 0; cp <= 0xffff; cp++) {
    if (cp >= 0xd800 && cp <= 0xdfff) continue
    for (const text of [String.fromCharCode(cp), `a${String.fromCharCode(cp)}b`])
      if (!rendersBack(text)) badPoints.push(cp)
  }
  check(
    'printing: every BMP character alone and inside a word pastes back',
    badPoints.length === 0,
    badPoints.slice(0, 10),
  )
} finally {
  store.exec(`DELETE FROM connections WHERE id LIKE 'rmcp-%'`)
  await client.close()
  admin.disconnect()
  if (LIMIT_KEYS.length > 0) await admin2.del(...LIMIT_KEYS)
  admin1.disconnect()
  admin2.disconnect()
}
console.log(`${failures} FAILED, ${passes} passed`)
process.exit(failures ? 1 : 0)
