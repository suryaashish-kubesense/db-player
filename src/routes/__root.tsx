import type { QueryClient } from '@tanstack/react-query'
import { HeadContent, Outlet, Scripts, createRootRouteWithContext } from '@tanstack/react-router'
import * as stylex from '@stylexjs/stylex'
import { useEffect } from 'react'
import { Sidebar } from '~/components/Sidebar'
import { TopBar } from '~/components/TopBar'
import { TooltipProvider } from '~/components/ui/Tooltip'
import { LayoutProvider, getLayout } from '~/lib/layout'
import { TopProgress } from '~/components/TopProgress'
import { connectionsQuery, foldersQuery } from '~/lib/queries'
import { getTheme } from '~/lib/theme'
import appCss from '../styles.css?url'
import { color, darkTheme, font, lightTheme } from '../tokens.stylex'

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
  loader: async ({ context }) => {
    const [theme, layout] = await Promise.all([
      getTheme(),
      getLayout(),
      context.queryClient.ensureQueryData(foldersQuery()),
      context.queryClient.ensureQueryData(connectionsQuery()),
    ])
    return { theme, layout }
  },
  component: RootComponent,
})

const styles = stylex.create({
  body: { fontFamily: font.sans, backgroundColor: color.bg, color: color.text },
  shell: { display: 'flex', flexDirection: 'column', height: '100vh', overflow: 'hidden' },
  content: { flex: 1, minHeight: 0, display: 'flex' },
  main: { flex: 1, minWidth: 0, display: 'flex', height: '100%' },
})

function RootComponent() {
  const { theme, layout } = Route.useLoaderData()
  useEffect(() => {
    if (import.meta.env.DEV) void import('virtual:stylex:runtime')
  }, [])
  return (
    <html
      lang="en"
      data-theme={theme === 'system' ? undefined : theme}
      {...stylex.props(theme === 'light' && lightTheme, theme === 'dark' && darkTheme)}
    >
      <head>
        <HeadContent />
      </head>
      <body {...stylex.props(styles.body)}>
        <LayoutProvider initial={layout}>
          <TooltipProvider>
            <TopProgress />
            <div {...stylex.props(styles.shell)}>
              <TopBar />
              <div {...stylex.props(styles.content)}>
                <Sidebar />
                <main {...stylex.props(styles.main)}>
                  <Outlet />
                </main>
              </div>
            </div>
          </TooltipProvider>
        </LayoutProvider>
        <Scripts />
      </body>
    </html>
  )
}
