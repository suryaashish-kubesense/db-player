// Fills the Redis Stack container from dev/db-up.sh with one key of every type in db0 and a few in db1.
// Run by db-up.sh as `node dev/seed/redis.mjs`; REDIS_PORT overrides the published port.
import { Redis } from 'ioredis'

const port = Number(process.env.REDIS_PORT ?? 16380)
const redis = new Redis({ host: '127.0.0.1', port, password: 'redis', db: 0 })
const db1 = new Redis({ host: '127.0.0.1', port, password: 'redis', db: 1 })

const DAY = 86_400

/** `exec()` resolves with [error, result] pairs and never rejects, so a failed command needs this. */
function throwOnFirstError(results) {
  for (const [err] of results ?? []) if (err) throw err
}
await redis.flushall()

const pipe = redis.pipeline()
pipe.set('str:plain', 'hello redis')
pipe.set('str:json', JSON.stringify({ id: 7, name: 'Ada', tags: ['a', 'b'], nested: { ok: true } }))
pipe.set(Buffer.from('str:binary'), Buffer.from([0x00, 0xff, 0xfe, 0x80, 0x41, 0x42, 0xc3]))
pipe.set('str:unicode', 'héllo wörld, 日本語')
pipe.set('str:1mb', 'x'.repeat(1024 * 1024))
pipe.set('key with spaces ünïcode 日本', 'value of the odd key')
pipe.set(Buffer.from([0x62, 0x69, 0x6e, 0x00, 0xff, 0x6b]), 'value of a binary key')
pipe.set('ttl:day', 'expires in a day', 'EX', DAY)
pipe.set('ttl:week', 'expires in a week', 'EX', 7 * DAY)
pipe.set('ttl:short', 'expires in an hour', 'EX', 3600 * 3)

const hash = []
for (let i = 0; i < 5000; i++) hash.push(`field:${String(i).padStart(4, '0')}`, `value ${i}`)
pipe.hset('hash:big', ...hash)
pipe.hset(
  'hash:small',
  'name',
  'Ada',
  'role',
  'admin',
  'bin',
  Buffer.from([0xde, 0xad, 0xbe, 0xef]),
)

const list = Array.from({ length: 1000 }, (_, i) => `item ${i}`)
pipe.rpush('list:big', ...list)
pipe.sadd('set:colors', 'red', 'green', 'blue', 'cyan', 'magenta')
pipe.zadd('zset:scores', 10, 'alice', 25.5, 'bob', 7, 'carol', 99, 'dave')

for (let i = 0; i < 300; i++)
  pipe.xadd('stream:events', '*', 'n', String(i), 'kind', i % 2 ? 'odd' : 'even')

pipe.call(
  'JSON.SET',
  'json:doc',
  '$',
  JSON.stringify({ user: { id: 1, emails: ['a@x.io', 'b@x.io'] }, active: true }),
)

for (let i = 0; i < 20_000; i++) pipe.set(`bulk:${String(i).padStart(5, '0')}`, String(i))
throwOnFirstError(await pipe.exec())

await db1.flushdb()
throwOnFirstError(
  await db1
    .pipeline()
    .set('other:one', '1')
    .set('other:two', '2')
    .hset('other:hash', 'a', 'b')
    .exec(),
)

console.log(`seeded ${await redis.dbsize()} keys in db0 and ${await db1.dbsize()} in db1`)
redis.disconnect()
db1.disconnect()
