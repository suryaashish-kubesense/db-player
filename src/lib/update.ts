export type UpdateStatus =
  | { kind: 'unsupported' }
  | { kind: 'current'; version: string }
  | { kind: 'available'; current: string; latest: string }

/** The version the server is running, or null when it cannot update. */
export function runningVersion(status: UpdateStatus): string | null {
  if (status.kind === 'current') return status.version
  if (status.kind === 'available') return status.current
  return null
}
