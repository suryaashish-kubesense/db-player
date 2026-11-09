#!/usr/bin/env bash
# Starts MySQL 8 (33306), ClickHouse (18123) and Redis Stack (16380) in docker and loads dev/seed/*.
# Safe to rerun. `bash dev/db-up.sh redis` starts only Redis, `mysql` or `clickhouse` only that one.
set -euo pipefail
cd "$(dirname "$0")"

ONLY="${1:-all}"
case "$ONLY" in
  all | mysql | clickhouse | redis) ;;
  *)
    echo "usage: bash dev/db-up.sh [all|mysql|clickhouse|redis]" >&2
    exit 2
    ;;
esac

if [ "$ONLY" = all ] || [ "$ONLY" = mysql ]; then
  docker rm -f dbp-mysql >/dev/null 2>&1 || true
  docker run -d --name dbp-mysql -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=shop -p 127.0.0.1:33306:3306 mysql:8 >/dev/null
  echo "waiting for MySQL..."
  until docker exec dbp-mysql mysql -uroot -proot --protocol=TCP -h127.0.0.1 -e 'select 1' >/dev/null 2>&1; do sleep 2; done
  docker exec -i dbp-mysql mysql -uroot -proot < seed/mysql.sql
fi

if [ "$ONLY" = all ] || [ "$ONLY" = clickhouse ]; then
  docker rm -f dbp-ch >/dev/null 2>&1 || true
  docker run -d --name dbp-ch -e CLICKHOUSE_USER=default -e CLICKHOUSE_PASSWORD=ch -p 127.0.0.1:18123:8123 clickhouse/clickhouse-server >/dev/null
  echo "waiting for ClickHouse..."
  until docker exec dbp-ch clickhouse-client --password ch -q 'select 1' >/dev/null 2>&1; do sleep 2; done
  docker exec -i dbp-ch clickhouse-client --password ch --multiquery < seed/clickhouse.sql
fi

if [ "$ONLY" = all ] || [ "$ONLY" = redis ]; then
  docker rm -f dbp-redis >/dev/null 2>&1 || true
  docker run -d --name dbp-redis -e REDIS_ARGS="--requirepass redis" -p 127.0.0.1:16380:6379 redis/redis-stack-server >/dev/null
  echo "waiting for Redis..."
  until docker exec dbp-redis redis-cli -a redis --no-auth-warning ping >/dev/null 2>&1; do sleep 1; done
  node seed/redis.mjs
fi

echo "ready: mysql root/root @127.0.0.1:33306, clickhouse default/ch @127.0.0.1:18123, redis (password redis) @127.0.0.1:16380"
