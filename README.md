# db-player

Browse and edit MySQL and ClickHouse databases locally.

- `pnpm install`, then `vp dev` serves the app on http://localhost:3700
- Connections and folders live in `./data/db-player.sqlite` (gitignored). Passwords stay on the server.
- `vp check`, `vp build`, `pnpm typecheck` verify the project. See `dev/README.md` for the docker databases and the e2e script.
