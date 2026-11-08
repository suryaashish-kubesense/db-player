# Dev databases and e2e

`pnpm db:up` (or `bash dev/db-up.sh`) starts MySQL 8 on 33306 (root/root), ClickHouse on 18123 (default/ch) and Redis Stack on 16380 (password `redis`) in docker and loads `dev/seed/*`. It is safe to rerun and resets the seed data. `bash dev/db-up.sh redis` starts only Redis. Redis uses 16380, not 16379, because other local stacks often publish 16379. The seed (`dev/seed/redis.mjs`) fills db0 with every key type (a 5,000-field hash, a 1,000-item list, a 300-entry stream, a JSON document, a 1 MB string, binary values and keys, keys with TTLs) and 20,000 `bulk:*` keys so SCAN paging matters, plus three keys in db1.

With the dev server running (`vp dev`, port 3700) and the databases up, `pnpm e2e` drives the app headless with Playwright, checks results directly in both databases, and writes screenshots to `dev/screenshots/`.

`node dev/redesign-shots.mjs` captures the main screens in both themes to `dev/screenshots/redesign-*.png` and checks that the theme and sidebar layout are server-rendered and survive a reload. Run `pnpm e2e` against a throwaway server (`DB_PLAYER_DATA=/tmp/scratch.sqlite vp dev --port 3701`, then `BASE_URL=http://localhost:3701 DB_PLAYER_DATA=/tmp/scratch.sqlite pnpm e2e`) so it does not delete saved connections.

`node dev/tabs-check.mjs` covers the tab workspace (open and focus rules, state kept across switches, per-tab database, reload restore, reorder, close variants, shortcuts, connection delete, old URLs) and writes `dev/screenshots/tabs-*.png`. Run it against the throwaway server like the other checks (`DB_PLAYER_DATA=/tmp/dbp-scratch/db.sqlite vp dev --port 3701`). It creates a probe database `tabs_probe` in both docker databases and drops it at the end.

`node dev/mcp-check.mjs` checks the `/mcp` endpoint with the MCP SDK's client against the throwaway server: token auth, `list_connections` leaks no credentials, row and cell caps, name and id resolution, a long list of write attempts that must be refused on both databases with the data proven unchanged, the drivers' read-only path refusing writes with the pre-check bypassed, and the Settings section (reveal, copy, regenerate). It creates a probe database `mcp_probe` in both docker databases and drops it at the end.

`node dev/redis-check.mjs` drives the Redis connection dialog, key browser (pattern filter, paging past the first SCAN page, every value type, binary values and keys, a 1 MB string, TTLs) and console against the throwaway server, and writes dark and light screenshots to `dev/screenshots/redis-*.png`.

`node dev/redis-mcp-check.mjs` checks the `/mcp` endpoint for Redis connections: reads for every type, about 190 write, dangerous and malformed commands (quoting, case and whitespace tricks included) that must be refused, and a digest of every key in db0 and db1 taken before and after that must not change. It also calls the driver directly with the pre-check bypassed. Seed first with `bash dev/db-up.sh redis`.
