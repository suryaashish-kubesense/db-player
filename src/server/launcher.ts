/**
 * What `bin/db-player.mjs` hands the bundled server. It owns the process, so only it can replace
 * it. Absent under `vp dev` and anywhere else the server is not started by the launcher.
 */
export type Launcher = {
  version: string
  /** The newest published version when newer than `version`, else null. Cached by the launcher. */
  newerVersion(): Promise<string | null>
  /** Verifies the new version runs, answers, then restarts on the same host, port and data file. */
  update(): Promise<{ version: string }>
}

declare global {
  var __dbPlayerLauncher: Launcher | undefined
}

export const launcher = (): Launcher | undefined => globalThis.__dbPlayerLauncher
