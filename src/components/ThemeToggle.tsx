import * as stylex from '@stylexjs/stylex'
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { THEMES, setTheme, type Theme } from '~/lib/theme'
import { color, radius } from '../tokens.stylex'

const rootRoute = getRouteApi('__root__')

const LABELS: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' }

const styles = stylex.create({
  group: {
    display: 'flex',
    padding: 2,
    gap: 2,
    borderRadius: radius.md,
    backgroundColor: color.raised,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.border,
  },
  option: {
    height: 20,
    paddingInline: 7,
    fontSize: 11,
    borderWidth: 0,
    borderRadius: radius.sm,
    cursor: 'pointer',
    color: { default: color.muted, ':hover': color.text },
    backgroundColor: 'transparent',
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
  },
  selected: { backgroundColor: color.active, color: color.text },
})

export function ThemeToggle() {
  const { theme } = rootRoute.useLoaderData()
  const router = useRouter()
  const choose = async (next: Theme) => {
    await setTheme({ data: next })
    await router.invalidate()
  }
  return (
    <div role="group" aria-label="Theme" {...stylex.props(styles.group)}>
      {THEMES.map((t) => (
        <button
          key={t}
          type="button"
          aria-pressed={theme === t}
          onClick={() => void choose(t)}
          {...stylex.props(styles.option, theme === t && styles.selected)}
        >
          {LABELS[t]}
        </button>
      ))}
    </div>
  )
}
