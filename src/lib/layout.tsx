import { createServerFn } from '@tanstack/react-start'
import { getCookie } from '@tanstack/react-start/server'
import { createContext, use, useState, type ReactNode } from 'react'
import { z } from 'zod'

export const WIDTH_MIN = 180
export const WIDTH_MAX = 480
export const SIDEBAR_DEFAULT = 264
export const EXPLORER_DEFAULT = 248

const width = z.number().min(WIDTH_MIN).max(WIDTH_MAX)

const layoutSchema = z.object({
  sidebarOpen: z.boolean(),
  sidebarWidth: width,
  explorerWidth: width,
})
export type Layout = z.infer<typeof layoutSchema>

export const DEFAULT_LAYOUT: Layout = {
  sidebarOpen: true,
  sidebarWidth: SIDEBAR_DEFAULT,
  explorerWidth: EXPLORER_DEFAULT,
}

const COOKIE = 'dbp-layout'

export const getLayout = createServerFn({ method: 'GET' }).handler((): Layout => {
  const raw = getCookie(COOKIE)
  if (!raw) return DEFAULT_LAYOUT
  try {
    const parsed = layoutSchema.safeParse(JSON.parse(raw))
    return parsed.success ? parsed.data : DEFAULT_LAYOUT
  } catch {
    return DEFAULT_LAYOUT
  }
})

function writeCookie(layout: Layout) {
  document.cookie = `${COOKIE}=${encodeURIComponent(JSON.stringify(layout))}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
}

type Ctx = {
  layout: Layout
  /** `persist: false` is for the live frames of a drag; the cookie is written once it ends. */
  update: (patch: Partial<Layout>, persist?: boolean) => void
}

const LayoutContext = createContext<Ctx | null>(null)

export function LayoutProvider({ initial, children }: { initial: Layout; children: ReactNode }) {
  const [layout, setLayout] = useState(initial)
  const update = (patch: Partial<Layout>, persist = true) => {
    const next = { ...layout, ...patch }
    setLayout(next)
    if (persist) writeCookie(next)
  }
  return <LayoutContext value={{ layout, update }}>{children}</LayoutContext>
}

export function useLayout(): Ctx {
  const ctx = use(LayoutContext)
  if (!ctx) throw new Error('useLayout needs a LayoutProvider')
  return ctx
}
