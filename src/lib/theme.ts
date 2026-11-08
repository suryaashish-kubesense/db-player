import { createServerFn } from '@tanstack/react-start'
import { getCookie, setCookie } from '@tanstack/react-start/server'
import { z } from 'zod'

export const THEMES = ['system', 'light', 'dark'] as const
export type Theme = (typeof THEMES)[number]

const themeSchema = z.enum(THEMES)
const COOKIE = 'dbp-theme'

export const getTheme = createServerFn({ method: 'GET' }).handler((): Theme => {
  const parsed = themeSchema.safeParse(getCookie(COOKIE))
  return parsed.success ? parsed.data : 'system'
})

export const setTheme = createServerFn({ method: 'POST' })
  .validator(themeSchema)
  .handler(({ data }) => {
    setCookie(COOKIE, data, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' })
  })
