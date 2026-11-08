import type { RedisReply } from './redis'

/** Offered when the server refuses `COMMAND LIST`, and merged into its answer. */
export const COMMON_REDIS_COMMANDS = `
append bitcount bitop bitpos blmove blpop brpop bzpopmax bzpopmin client command config copy dbsize decr decrby del dump echo eval evalsha exists expire expireat expiretime flushall flushdb geoadd geodist geohash geopos geosearch get getbit getdel getex getrange getset hdel hexists hget hgetall hincrby hincrbyfloat hkeys hlen hmget hmset hrandfield hscan hset hsetnx hstrlen hvals incr incrby incrbyfloat info json.arrappend json.arrlen json.del json.get json.mget json.objkeys json.objlen json.set json.strlen json.type keys lastsave lindex linsert llen lmove lpop lpos lpush lpushx lrange lrem lset ltrim memory mget move mset msetnx object persist pexpire pexpireat pexpiretime ping psetex pttl publish randomkey rename renamenx rpop rpoplpush rpush rpushx sadd save scan scard sdiff sdiffstore set setbit setex setnx setrange sinter sintercard sinterstore sismember smembers smismember smove sort sort_ro spop srandmember srem sscan strlen sunion sunionstore time touch ttl type unlink xadd xdel xgroup xinfo xlen xrange xread xrevrange xtrim zadd zcard zcount zincrby zinterstore zlexcount zmscore zpopmax zpopmin zrandmember zrange zrangebylex zrangebyscore zrangestore zrank zrem zremrangebyrank zremrangebyscore zrevrange zrevrangebyscore zrevrank zscan zscore zunionstore
`
  .trim()
  .split(/\s+/)
  .map((n) => n.toUpperCase())

/** Commands that cannot change what the key browser shows, so running one needs no reload. */
export const READ_ONLY_HINT = new Set(
  `GET MGET STRLEN GETRANGE EXISTS TYPE TTL PTTL HGET HMGET HGETALL HKEYS HVALS HLEN LRANGE LINDEX LLEN SMEMBERS SISMEMBER SCARD ZRANGE ZSCORE ZCARD XRANGE XLEN SCAN HSCAN SSCAN ZSCAN DBSIZE INFO PING TIME KEYS JSON.GET`.split(
    /\s+/,
  ),
)

/** The reply the way redis-cli prints it. */
export function formatReply(reply: RedisReply): string[] {
  switch (reply.t) {
    case 'nil':
      return ['(nil)']
    case 'int':
      return [`(integer) ${reply.v}`]
    case 'error':
      return [`(error) ${reply.v}`]
    case 'text':
      return [reply.binary ? `(binary) 0x${reply.v}` : JSON.stringify(reply.v)]
    case 'array': {
      if (reply.v.length === 0) return ['(empty array)']
      const width = String(reply.v.length).length + 2
      return reply.v.flatMap((item, i) => {
        const prefix = `${i + 1}) `.padEnd(width)
        return formatReply(item).map(
          (line, n) => (n === 0 ? prefix : ' '.repeat(prefix.length)) + line,
        )
      })
    }
  }
}
