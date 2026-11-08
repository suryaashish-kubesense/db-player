import * as stylex from '@stylexjs/stylex'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { getRouteApi, useRouter } from '@tanstack/react-router'
import { THEMES, setTheme, type Theme } from '~/lib/theme'
import {
  color,
  darkTheme,
  duration,
  ease,
  fontSize,
  lightTheme,
  media,
  radius,
  space,
} from '../tokens.stylex'
import { McpSettings } from './McpSettings'
import { Button } from './ui/Button'
import { Dialog, DialogFooter } from './ui/Dialog'

const rootRoute = getRouteApi('__root__')

const LABELS: Record<Theme, string> = { system: 'System', light: 'Light', dark: 'Dark' }

const styles = stylex.create({
  section: { display: 'flex', flexDirection: 'column', gap: space.s3 },
  heading: { margin: 0, fontSize: fontSize.sm, fontWeight: 600 },
  hint: { margin: 0, marginTop: -8, fontSize: fontSize.xs, color: color.muted },
  cards: { display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: space.s3 },
  card: {
    display: 'flex',
    flexDirection: 'column',
    gap: space.s2,
    padding: 6,
    paddingBottom: space.s2,
    backgroundColor: color.surface,
    color: color.text,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: {
      default: color.borderStrong,
      ':hover': { default: null, [media.hover]: color.muted },
      '[data-checked]': color.primary,
    },
    boxShadow: { default: 'none', '[data-checked]': `0 0 0 1px ${color.primary}` },
    cursor: 'pointer',
    outline: { default: 'none', ':focus-visible': `2px solid ${color.primary}` },
    outlineOffset: 2,
    transitionProperty: 'border-color, box-shadow, transform',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
    transform: { default: 'none', ':active': 'scale(0.98)' },
  },
  label: { fontSize: fontSize.xs, fontWeight: 500, textAlign: 'center' },
  preview: {
    position: 'relative',
    height: 64,
    overflow: 'hidden',
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.border,
    backgroundColor: color.bg,
  },
  half: { position: 'absolute', inset: 0 },
  left: { clipPath: 'inset(0 50% 0 0)' },
  right: { clipPath: 'inset(0 0 0 50%)' },
  mini: {
    display: 'flex',
    height: '100%',
    backgroundColor: color.bg,
  },
  miniSide: {
    width: '28%',
    backgroundColor: color.surface,
    borderRightWidth: 1,
    borderRightStyle: 'solid',
    borderRightColor: color.border,
    paddingBlock: 8,
    paddingInline: 6,
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
  },
  miniMain: { flex: 1, padding: 8, display: 'flex', flexDirection: 'column', gap: 5 },
  bar: (w: string) => ({
    height: 5,
    width: w,
    borderRadius: 3,
    backgroundColor: color.borderStrong,
  }),
  barStrong: { backgroundColor: color.muted },
  miniButton: {
    height: 8,
    width: 28,
    borderRadius: 3,
    backgroundColor: color.primary,
    marginTop: 'auto',
  },
})

function Mini() {
  return (
    <div {...stylex.props(styles.mini)}>
      <div {...stylex.props(styles.miniSide)}>
        <div {...stylex.props(styles.bar('80%'), styles.barStrong)} />
        <div {...stylex.props(styles.bar('60%'))} />
        <div {...stylex.props(styles.bar('70%'))} />
      </div>
      <div {...stylex.props(styles.miniMain)}>
        <div {...stylex.props(styles.bar('50%'), styles.barStrong)} />
        <div {...stylex.props(styles.bar('90%'))} />
        <div {...stylex.props(styles.bar('75%'))} />
        <div {...stylex.props(styles.miniButton)} />
      </div>
    </div>
  )
}

function Preview({ mode }: { mode: Theme }) {
  if (mode === 'system')
    return (
      <div {...stylex.props(styles.preview)}>
        <div {...stylex.props(styles.half, styles.left, lightTheme)}>
          <Mini />
        </div>
        <div {...stylex.props(styles.half, styles.right, darkTheme)}>
          <Mini />
        </div>
      </div>
    )
  return (
    <div {...stylex.props(styles.preview, mode === 'light' ? lightTheme : darkTheme)}>
      <Mini />
    </div>
  )
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const { theme } = rootRoute.useLoaderData()
  const router = useRouter()
  const choose = async (next: Theme) => {
    await setTheme({ data: next })
    await router.invalidate()
  }
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title="Settings" wide>
      <section aria-labelledby="appearance" {...stylex.props(styles.section)}>
        <h3 id="appearance" {...stylex.props(styles.heading)}>
          Appearance
        </h3>
        <p {...stylex.props(styles.hint)}>Choose how db-player looks. System follows your OS.</p>
        <RadioGroup
          value={theme}
          onValueChange={(v) => void choose(v as Theme)}
          aria-label="Theme"
          {...stylex.props(styles.cards)}
        >
          {THEMES.map((t) => (
            <Radio.Root key={t} value={t} aria-label={LABELS[t]} {...stylex.props(styles.card)}>
              <Preview mode={t} />
              <span {...stylex.props(styles.label)}>{LABELS[t]}</span>
            </Radio.Root>
          ))}
        </RadioGroup>
      </section>
      <McpSettings />
      <DialogFooter>
        <Button onClick={onClose}>Done</Button>
      </DialogFooter>
    </Dialog>
  )
}
