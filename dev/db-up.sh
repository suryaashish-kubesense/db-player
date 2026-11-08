#!/usr/bin/env bash
# Starts MySQL 8 (33306) and ClickHouse (18123) in docker and loads dev/seed/*.sql. Safe to rerun.
set -euo pipefail
cd "$(dirname "$0")"

docker rm -f dbp-mysql dbp-ch >/dev/null 2>&1 || true
docker run -d --name dbp-mysql -e MYSQL_ROOT_PASSWORD=root -e MYSQL_DATABASE=shop -p 127.0.0.1:33306:3306 mysql:8 >/dev/null
docker run -d --name dbp-ch -e CLICKHOUSE_USER=default -e CLICKHOUSE_PASSWORD=ch -p 127.0.0.1:18123:8123 clickhouse/clickhouse-server >/dev/null

echo "waiting for MySQL..."
until docker exec dbp-mysql mysql -uroot -proot --protocol=TCP -h127.0.0.1 -e 'select 1' >/dev/null 2>&1; do sleep 2; done
docker exec -i dbp-mysql mysql -uroot -proot < seed/mysql.sql

echo "waiting for ClickHouse..."
until docker exec dbp-ch clickhouse-client --password ch -q 'select 1' >/dev/null 2>&1; do sleep 2; done
docker exec -i dbp-ch clickhouse-client --password ch --multiquery < seed/clickhouse.sql
echo "ready: mysql root/root @127.0.0.1:33306, clickhouse default/ch @127.0.0.1:18123"
