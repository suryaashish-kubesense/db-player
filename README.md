# db-player

Browse and edit MySQL and ClickHouse databases locally.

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
