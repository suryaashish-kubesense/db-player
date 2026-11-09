<img src="public/favicon.svg" width="64" alt="">

# db-player

Browse and edit MySQL and ClickHouse databases locally, and browse Redis keys and run read-only Redis commands.

## Run it

```
npx db-player@latest
```

This downloads the newest release, starts it on http://127.0.0.1:3700 and opens your browser. It needs Node 22.13 or newer.

| Flag               | Default                                              | Meaning                               |
| ------------------ | ---------------------------------------------------- | ------------------------------------- |
| `-p`, `--port <n>` | `$PORT` or `3700`                                    | Port to listen on                     |
| `--host <addr>`    | `127.0.0.1`                                          | Address to bind. Keep it on loopback. |
| `--data <file>`    | `$DB_PLAYER_DATA` or `~/.db-player/db-player.sqlite` | SQLite store for connections and tabs |
| `--no-open`        |                                                      | Do not open the browser               |
| `-v`, `--version`  |                                                      | Print the version                     |

Connections, saved passwords and the MCP token live in the `--data` file, so back it up and keep it private. db-player prints a line when a newer version exists, and shows an "Update to x.y.z" button in the top bar. The button asks to confirm, then restarts db-player on the same address with the same data file and reloads the page. It appears only when db-player was started with `npx`, not under `vp dev`. Set `DB_PLAYER_NO_UPDATE_CHECK=1` to turn the check and the button off.

## Develop

- `pnpm install`, then `vp dev` serves the app on http://localhost:3700
- Connections and folders live in `./data/db-player.sqlite` (gitignored). Passwords stay on the server.
- `vp check`, `vp build`, `pnpm typecheck` verify the project. See `dev/README.md` for the docker databases and the e2e script.

## Tabs

Tables and SQL editors open in tabs, each bound to its own connection, so several databases stay open at once. Open tabs, their order, the active tab and SQL drafts live in the server store and come back after a reload. The URL of the active tab is `/t/<tabId>`; the old `/c/<connection>/...` URLs open or focus the matching tab.

| Shortcut           | Action                                    |
| ------------------ | ----------------------------------------- |
| `Alt+T`            | New SQL tab for the Explorer's connection |
| `Alt+W`            | Close the active tab                      |
| `Alt+]` / `Alt+[`  | Next / previous tab                       |
| `Alt+1` to `Alt+9` | Jump to that tab                          |

A SQL tab has its own database picker; its queries and autocomplete use that database. A table tab keeps its row filter (the WHERE box) with the tab, so it comes back after a reload.

## Foreign keys

In a MySQL table, each cell of a column that belongs to a declared foreign key shows a faint arrow. It opens the referenced table in a tab, filtered to the row the value points at, whether that table is another one, the same one or in another database. A composite key is one arrow per column that opens the row matching every part. A NULL value, or a composite key with a NULL part, has no arrow, and neither does an unsaved copy. If the referenced table is already open, its filter changes to the new row. Only keys the database declares are followed; db-player does not guess from column names.

## Redis

A Redis connection takes a host, a port (6379), an optional ACL username, a password, TLS and a default database index. It is standalone Redis only (no cluster or sentinel). Redis Stack's JSON type shows too.

- The Explorer lists the databases that hold keys, as `db0 · 1,234 keys`, plus the default one. "Open db" opens any other index.
- A database opens a key browser tab. It scans with `SCAN` (never `KEYS`) in pages of 200, filtered by a glob pattern, and shows each key's type and TTL. Selecting a key shows its value: strings (JSON pretty-printed, binary as a hex dump), hashes, lists, sets, sorted sets, streams and JSON documents, in pages of 200. Strings and JSON documents over 256 KB are cut with a note. Keys and values that are not UTF-8 are shown escaped or as hex.
- The Console tab (`Alt+T`) runs one command at a time, parsed like redis-cli (quotes, `\xHH` escapes) with command-name completion, and prints the reply the way redis-cli does. It is read-only and runs the same allowlist as MCP (see Redis over MCP below), so `SET`, `DEL`, `FLUSHALL`, `SELECT`, `MULTI` and the like are refused; pick the database in the tab.
- Redis here is browse and view only. Nothing in the app or over MCP writes to it.

## Connect an agent (MCP)

db-player serves its saved connections to AI agents over MCP at `<origin>/mcp` (Streamable HTTP). Open Settings, copy the command under "Agent access (MCP)" and run it, for example:

```
claude mcp add --transport http db-player http://localhost:3700/mcp --header "Authorization: Bearer <token>"
```

Every request needs `Authorization: Bearer <token>`, localhost included. The token is generated on first use and stored in the SQLite store. "Regenerate token" in Settings replaces it and cuts off existing clients.

Two tools:

- `list_connections` returns each connection's id, name, kind, folder and default database. Hosts, ports, users and passwords are never returned.
- `run_query` takes `connection` (id or exact name), optional `database` and `sql`. It returns column names and types, then up to 200 rows as tab-separated text, with a note when more rows exist. Cells over 500 characters are cut. For a Redis connection, `sql` is one Redis command and `database` is the db index.

MCP is read-only. A query must be one statement starting with SELECT, WITH, SHOW, DESCRIBE, DESC or EXPLAIN, and the database enforces it as well: ClickHouse runs it with `readonly = 2`, and MySQL runs it in a read-only session and transaction that is always rolled back. The pre-check also rejects `INTO OUTFILE/DUMPFILE`, `SET` and executable comments. The database layer does not stop everything the pre-check does, for example MySQL still lets a `FILE`-privileged user write files, so point production connections at a database user with read-only grants (`SELECT` only, no `FILE`, no `SUPER`). The editor and table view in the app can still write; only MCP is restricted.

### Redis read-only rules

Redis has no read-only session, so the only guard is a read-only allowlist in `src/server/redisReadonly.ts`, which the console and MCP both go through. It is applied after the command is parsed (so quoting, case and leading spaces change nothing). It allows reads such as `GET`, `MGET`, `HGETALL`, `LRANGE`, `SMEMBERS`, `ZRANGE`, `XRANGE`, `XREAD` without `BLOCK`, `SCAN`, `TYPE`, `TTL`, `INFO`, `DBSIZE`, `JSON.GET`, `SORT_RO` and `OBJECT ENCODING`. It refuses everything else, including `CONFIG` (`CONFIG GET` can read the server's passwords, which Valkey names `primaryauth` and `primaryuser`), `KEYS` (use `SCAN`), `SELECT`, `MULTI`/`EXEC`, scripts (`EVAL`, `EVAL_RO`, `FCALL`), `DUMP`, `SORT` (it can `STORE`), `PFCOUNT` (it can rewrite the sketch), `CLIENT`, blocking and pub/sub commands, and every write. One command per call.

Redis, and node, buffer a whole reply before the output cap can act, so the allowlist also bounds how much any allowed read can return. A reply is limited to 1,000 items and a single string or JSON value to 1 MiB (`REDIS_LIMITS` in the same file). `SCAN`, `HSCAN`, `SSCAN` and `ZSCAN` need `COUNT` of 1,000 or less, and `SRANDMEMBER`, `HRANDFIELD` and `ZRANDMEMBER` a count between -1,000 and 1,000. Reads of a whole collection (`SMEMBERS`, `HGETALL`, `HKEYS`, `HVALS`, `LRANGE`, the `ZRANGE` family, `XRANGE`, `XREAD`, `SORT_RO`, `GEOSEARCH`, `SINTER`/`SUNION`/`SDIFF`, `MGET`/`HMGET` and the like) are allowed when an explicit `COUNT` or `LIMIT` fits, else the server first asks Redis for the size (`SCARD`, `HLEN`, `LLEN`, `ZCARD`, `ZCOUNT`, `ZLEXCOUNT`, `XLEN`, `STRLEN`, `HSTRLEN`, `JSON.DEBUG MEMORY` or `MEMORY USAGE`) and refuses with what to use instead (the `SCAN` variant, a `COUNT`, a `LIMIT` or a narrower range). `GET` and `JSON.GET` refuse a value over 1 MiB and point at `GETRANGE` or a smaller path, and `TS.RANGE` needs a `COUNT`. A key can change between the size check and the command, and the limit does not cover the size of each element inside a collection, because Redis has no cheap command for it.

Over MCP a Redis value prints as it is, except that a value that is empty, not UTF-8, or has whitespace, a quote or a control character, prints in redis-cli's quoted form, such as `"\xde\xad\xbe\xef"`. `parseRedisCommand` reads that form back, so a key copied from `SCAN` output works as an argument to `TYPE` or `GET`. nil prints as `(nil)`.

An allowlist is a static list, and Redis modules and new commands change over time. For production, point the connection at an ACL user that cannot write. Plain `+@read -@write` is not enough. db-player needs `SELECT`, `INFO` and `CONFIG GET databases` to connect and list databases, and module commands such as `JSON.GET` are in no category. `PFCOUNT` is in `@read` but can write (it caches the cardinality), so `-@write` does not block it and `-pfcount` does:

```
ACL SETUSER db-player on >a-long-password ~* &* +@read +@connection +info +config|get +json.get -@write -pfcount
```

With that user, Redis itself answers `NOPERM` to any write, so a gap in the allowlist cannot become one. This rule set was run against the key browser and console (every value type and the command list) and refuses `SET`.
