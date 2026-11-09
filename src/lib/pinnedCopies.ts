import type { Cell } from './types'

/** A copy the database accepted, held under the row it was copied from until the view changes. */
export type SavedCopy = { kind: 'saved'; key: string; cells: Cell[] }

/** A draft is `new` until a save is attempted. `conflicts` names the columns of the unique key a refused save hit. */
export type DraftStatus =
  | { kind: 'new' }
  | { kind: 'failed'; error: string; conflicts: readonly string[] }

/** An unsaved copy shown under its source for the user to edit and save or discard. */
export type DraftCopy = { kind: 'draft'; id: string; cells: Cell[]; status: DraftStatus }

export type PinnedCopy = SavedCopy | DraftCopy

/** Source row key to the copies pinned directly below it, newest first. */
export type Pinned = ReadonlyMap<string, readonly PinnedCopy[]>

export const NO_PINNED: Pinned = new Map()

/** `id` names a row in the grid: its key, with `#n` for the nth row that shares it (ClickHouse keys repeat). */
export type DisplayRow = { id: string; cells: Cell[]; draft: DraftCopy | null }

export function pin(pinned: Pinned, sourceKey: string, added: PinnedCopy[]): Pinned {
  return new Map(pinned).set(sourceKey, [...added, ...(pinned.get(sourceKey) ?? [])])
}

const isSaved = (c: PinnedCopy, key: string) => c.kind === 'saved' && c.key === key

/** The ids the copies get in the grid, for selecting and highlighting them right after the insert. */
export function copyIds(pinned: Pinned, sourceKey: string, added: SavedCopy[]): string[] {
  let repeats = (pinned.get(sourceKey) ?? []).filter((c) => isSaved(c, sourceKey)).length
  return added.map((c) => (c.key === sourceKey ? `${c.key}#${++repeats}` : c.key))
}

/** Drops copies with a deleted key, and every group whose source was deleted. Drafts have no key to delete. */
export function unpinKeys(pinned: Pinned, keys: ReadonlySet<string>): Pinned {
  const next = new Map<string, readonly PinnedCopy[]>()
  for (const [source, copies] of pinned) {
    const kept = copies.filter((c) => c.kind === 'draft' || !keys.has(c.key))
    if (!keys.has(source) && kept.length > 0) next.set(source, kept)
  }
  return next
}

export function patchPinned(pinned: Pinned, key: string, column: number, value: Cell): Pinned {
  const next = new Map<string, readonly PinnedCopy[]>()
  for (const [source, copies] of pinned) {
    next.set(
      source,
      copies.map((c) =>
        isSaved(c, key) ? { ...c, cells: c.cells.map((v, i) => (i === column ? value : v)) } : c,
      ),
    )
  }
  return next
}

/** Replaces the draft with `id` in place, or removes it when `change` returns null. */
export function changeDraft(
  pinned: Pinned,
  id: string,
  change: (draft: DraftCopy) => PinnedCopy | null,
): Pinned {
  const next = new Map<string, readonly PinnedCopy[]>()
  for (const [source, copies] of pinned) {
    const changed = copies.flatMap((c) => {
      if (c.kind !== 'draft' || c.id !== id) return [c]
      const replacement = change(c)
      return replacement ? [replacement] : []
    })
    if (changed.length > 0) next.set(source, changed)
  }
  return next
}

/** Turns a saved draft into a saved copy where it stood, and returns the id the copy gets in the grid. */
export function saveDraft(
  pinned: Pinned,
  id: string,
  saved: SavedCopy,
): { pinned: Pinned; id: string } {
  const source = [...pinned].find(([, copies]) =>
    copies.some((c) => c.kind === 'draft' && c.id === id),
  )?.[0]
  const [copyId = saved.key] = source === undefined ? [] : copyIds(pinned, source, [saved])
  return { pinned: changeDraft(pinned, id, () => saved), id: copyId }
}

/**
 * Lays the pinned copies out under their sources in the server's rows. A copy the server already
 * returned moves out of its server position, and one it has not returned yet shows from the overlay,
 * so a refetch never duplicates or loses a copy. A copy whose source is not on the page stays where
 * the server put it.
 */
export function mergePinned(
  server: Cell[][],
  pinned: Pinned,
  keyOf: (row: Cell[]) => string,
): DisplayRow[] {
  const keys = server.map(keyOf)
  const byKey = new Map<string, Cell[][]>()
  server.forEach((row, i) => {
    const key = keys[i] ?? ''
    const rows = byKey.get(key)
    if (rows) rows.push(row)
    else byKey.set(key, [row])
  })

  const pulled = new Set<string>()
  for (let grew = true; grew;) {
    grew = false
    for (const [source, copies] of pinned) {
      if (!byKey.has(source) && !pulled.has(source)) continue
      for (const c of copies) {
        if (c.kind === 'saved' && c.key !== source && !pulled.has(c.key)) {
          pulled.add(c.key)
          grew = true
        }
      }
    }
  }

  const repeated = new Set<string>()
  for (const [source, copies] of pinned) {
    if (copies.some((c) => isSaved(c, source))) repeated.add(source)
  }

  const out: DisplayRow[] = []
  const seen = new Map<string, number>()
  const emitted = new Set<string>()
  const push = (key: string, cells: Cell[]) => {
    const n = seen.get(key) ?? 0
    seen.set(key, n + 1)
    out.push({ id: n === 0 ? key : `${key}#${n}`, cells, draft: null })
  }
  const emit = (key: string, cells: Cell[]) => {
    push(key, cells)
    const copies = pinned.get(key) ?? []
    for (const c of copies) {
      if (c.kind === 'draft') {
        out.push({ id: c.id, cells: c.cells, draft: c })
        continue
      }
      if (c.key === key || emitted.has(c.key)) continue
      emitted.add(c.key)
      emit(c.key, byKey.get(c.key)?.[0] ?? c.cells)
    }
    const same = copies.filter((c) => isSaved(c, key))
    if (same.length === 0) return
    const extras = (byKey.get(key) ?? []).slice(1)
    for (let i = 0; i < Math.max(same.length, extras.length); i++) {
      push(key, extras[i] ?? same[Math.min(i, same.length - 1)]?.cells ?? cells)
    }
  }

  const walked = new Set<string>()
  server.forEach((row, i) => {
    const key = keys[i] ?? ''
    if (pulled.has(key)) return
    if (repeated.has(key)) {
      if (walked.has(key)) return
      walked.add(key)
    }
    emit(key, row)
  })
  return out
}
