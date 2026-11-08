# Dev databases and e2e

`pnpm db:up` (or `bash dev/db-up.sh`) starts MySQL 8 on 33306 (root/root) and ClickHouse on 18123 (default/ch) in docker and loads `dev/seed/*.sql`. It is safe to rerun and resets the seed data.

With the dev server running (`vp dev`, port 3700) and the databases up, `pnpm e2e` drives the app headless with Playwright, checks results directly in both databases, and writes screenshots to `dev/screenshots/`.

`node dev/redesign-shots.mjs` captures the main screens in both themes to `dev/screenshots/redesign-*.png` and checks that the theme and sidebar layout are server-rendered and survive a reload. Run `pnpm e2e` against a throwaway server (`DB_PLAYER_DATA=/tmp/scratch.sqlite vp dev --port 3701`, then `BASE_URL=http://localhost:3701 DB_PLAYER_DATA=/tmp/scratch.sqlite pnpm e2e`) so it does not delete saved connections.

`node dev/tabs-check.mjs` covers the tab workspace (open and focus rules, state kept across switches, per-tab database, reload restore, reorder, close variants, shortcuts, connection delete, old URLs) and writes `dev/screenshots/tabs-*.png`. Run it against the throwaway server like the other checks (`DB_PLAYER_DATA=/tmp/dbp-scratch/db.sqlite vp dev --port 3701`). It creates a probe database `tabs_probe` in both docker databases and drops it at the end.

`node dev/mcp-check.mjs` checks the `/mcp` endpoint with the MCP SDK's client against the throwaway server: token auth, `list_connections` leaks no credentials, row and cell caps, name and id resolution, a long list of write attempts that must be refused on both databases with the data proven unchanged, the drivers' read-only path refusing writes with the pre-check bypassed, and the Settings section (reveal, copy, regenerate). It creates a probe database `mcp_probe` in both docker databases and drops it at the end.
