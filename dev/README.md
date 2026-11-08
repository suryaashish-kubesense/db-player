# Dev databases and e2e

`pnpm db:up` (or `bash dev/db-up.sh`) starts MySQL 8 on 33306 (root/root) and ClickHouse on 18123 (default/ch) in docker and loads `dev/seed/*.sql`. It is safe to rerun and resets the seed data.

With the dev server running (`vp dev`, port 3700) and the databases up, `pnpm e2e` drives the app headless with Playwright, checks results directly in both databases, and writes screenshots to `dev/screenshots/`.
