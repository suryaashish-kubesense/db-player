import type { QueryClient } from '@tanstack/react-query'
import { HeadContent, Outlet, Scripts, createRootRouteWithContext } from '@tanstack/react-router'
import { useEffect } from 'react'
import * as stylex from '@stylexjs/stylex'
import appCss from '../styles.css?url'
import { color, font } from '../tokens.stylex'

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: 'utf-8' },
      { name: 'viewport', content: 'width=device-width, initial-scale=1' },
      { title: 'db-player' },
    ],
    links: [
      { rel: 'stylesheet', href: appCss },
      ...(import.meta.env.DEV ? [{ rel: 'stylesheet', href: '/virtual:stylex.css' }] : []),
    ],
  }),
  component: RootComponent,
})

const styles = stylex.create({
  body: { fontFamily: font.sans, backgroundColor: color.bg, color: color.text },
})

function RootComponent() {
  useEffect(() => {
    if (import.meta.env.DEV) void import('virtual:stylex:runtime')
  }, [])
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body {...stylex.props(styles.body)}>
        <Outlet />
        <Scripts />
      </body>
    </html>
  )
}
