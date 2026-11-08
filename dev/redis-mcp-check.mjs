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

  // reads, one or more per type
  const READS = [
    ['GET str:plain', (t) => t === 'hello redis'],
    ['GET str:unicode', (t) => t === 'héllo wörld, 日本語'],
    ['get str:plain', (t) => t === 'hello redis'],
    ['   GET   str:plain  ', (t) => t === 'hello redis'],
    ['GET "str:plain"', (t) => t === 'hello redis'],
    ['"GET" \'str:plain\'', (t) => t === 'hello redis'],
    ['GET "key with spaces ünïcode 日本"', (t) => t === 'value of the odd key'],
    ['GET "bin\\x00\\xffk"', (t) => t === 'value of a binary key'],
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
      (t) => t.includes('name') && t.includes('Ada') && t.includes('0xdeadbeef'),
    ],
    ['HLEN hash:big', (t) => t === '5000'],
    ['HSCAN hash:small 0', (t) => t.includes('items: 2')],
    ['HRANDFIELD hash:small', (t) => ['name', 'role', 'bin'].includes(t)],
    [
      'LRANGE list:big 0 2',
      (t) => t.includes('item 0') && t.includes('item 2') && t.includes('items: 3'),
    ],
    ['LLEN list:big', (t) => t === '1000'],
    ['LINDEX list:big 5', (t) => t === 'item 5'],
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
    ['CONFIG GET maxmemory', (t) => t.includes('maxmemory')],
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

  const many = await run('HGETALL hash:big')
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
  const bundleDir = `${root}node_modules/.cache/dbp-redis-mcp-check/`
  mkdirSync(bundleDir, { recursive: true })
  writeFileSync(
    `${bundleDir}entry.ts`,
    `export { redisDriver } from '${root}src/server/drivers/redis'\nexport { parseRedisCommand } from '${root}src/server/redisCommand'\n`,
  )
  const bundle = await rolldown({
    input: `${bundleDir}entry.ts`,
    platform: 'node',
    external: ['ioredis'],
  })
  await bundle.write({ file: `${bundleDir}server.mjs`, format: 'esm' })
  await bundle.close()
  const { redisDriver, parseRedisCommand } = await import(`${bundleDir}server.mjs`)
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
      await redisDriver.command(conn, 0, parseRedisCommand(c), { readOnly: true })
    } catch {
      refusedDirect.push(c)
    }
  }
  check(
    `the driver's readOnly path alone refuses all ${DIRECT.length} writes`,
    refusedDirect.length === DIRECT.length,
    `${refusedDirect.length} refused`,
  )
  check('data is unchanged after the bypass attempts', (await digest()) === before)

  const selected = await redisDriver
    .command(
      conn,
      0,
      parseRedisCommand('SELECT 1').map((b) => b),
      { readOnly: false },
    )
    .then(
      () => 'ran',
      (e) => e.message,
    )
  check('even a writable console refuses SELECT', /SELECT would leak/.test(selected), selected)
  const multi = await redisDriver
    .command(conn, 0, parseRedisCommand('BLPOP nothing 1'), { readOnly: false })
    .then(
      () => 'ran',
      (e) => e.message,
    )
  check(
    'even a writable console refuses blocking commands',
    /blocks the shared connection/.test(multi),
    multi,
  )
  const wrote = await redisDriver.command(conn, 0, parseRedisCommand('SET probe:control 1'), {
    readOnly: false,
  })
  check(
    'control: the same SET without readOnly does write',
    wrote.t === 'text' && (await admin.get('probe:control')) === '1',
  )
  await redisDriver.command(conn, 0, parseRedisCommand('DEL probe:control'), { readOnly: false })
  check('control cleanup restores the data', (await digest()) === before)
  const onDb1 = await redisDriver.command(conn, 1, parseRedisCommand('DBSIZE'), { readOnly: true })
  const onDb0 = await redisDriver.command(conn, 0, parseRedisCommand('DBSIZE'), { readOnly: true })
  check(
    'one client per db: no db selection leaks between calls',
    onDb1.v === '3' && onDb0.v === '20017',
    `${onDb1.v} / ${onDb0.v}`,
  )
  await redisDriver.dispose('bypass-redis')
  const burst = await Promise.all(
    Array.from({ length: 24 }, (_, i) =>
      redisDriver.command(conn, i % 2, parseRedisCommand('DBSIZE'), { readOnly: true }),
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
} finally {
  store.exec(`DELETE FROM connections WHERE id LIKE 'rmcp-%'`)
  await client.close()
  admin.disconnect()
  admin1.disconnect()
}
console.log(`${failures} FAILED, ${passes} passed`)
process.exit(failures ? 1 : 0)
