<img src="public/favicon.svg" width="64" alt="">

# db-player

Browse and edit MySQL and ClickHouse databases locally.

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

Connections, saved passwords and the MCP token live in the `--data` file, so back it up and keep it private. db-player prints a line when a newer version exists. Set `DB_PLAYER_NO_UPDATE_CHECK=1` to turn that off.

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

A SQL tab has its own database picker; its queries and autocomplete use that database.

## Connect an agent (MCP)

db-player serves its saved connections to AI agents over MCP at `<origin>/mcp` (Streamable HTTP). Open Settings, copy the command under "Agent access (MCP)" and run it, for example:

```
claude mcp add --transport http db-player http://localhost:3700/mcp --header "Authorization: Bearer <token>"
```

Every request needs `Authorization: Bearer <token>`, localhost included. The token is generated on first use and stored in the SQLite store. "Regenerate token" in Settings replaces it and cuts off existing clients.

Two tools:

- `list_connections` returns each connection's id, name, kind, folder and default database. Hosts, ports, users and passwords are never returned.
- `run_query` takes `connection` (id or exact name), optional `database` and `sql`. It returns column names and types, then up to 200 rows as tab-separated text, with a note when more rows exist. Cells over 500 characters are cut.

MCP is read-only. A query must be one statement starting with SELECT, WITH, SHOW, DESCRIBE, DESC or EXPLAIN, and the database enforces it as well: ClickHouse runs it with `readonly = 2`, and MySQL runs it in a read-only session and transaction that is always rolled back. The pre-check also rejects `INTO OUTFILE/DUMPFILE`, `SET` and executable comments. The database layer does not stop everything the pre-check does, for example MySQL still lets a `FILE`-privileged user write files, so point production connections at a database user with read-only grants (`SELECT` only, no `FILE`, no `SUPER`). The editor and table view in the app can still write; only MCP is restricted.
