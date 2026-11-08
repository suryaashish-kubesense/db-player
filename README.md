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
