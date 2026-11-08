import * as stylex from '@stylexjs/stylex'
import { useIsFetching } from '@tanstack/react-query'
import { useRouterState } from '@tanstack/react-router'
import { color } from '../tokens.stylex'

const SHOW_DELAY_MS = 150

const reveal = stylex.keyframes({
  from: { opacity: 0 },
  to: { opacity: 1 },
})

const slide = stylex.keyframes({
  '0%': { transform: 'translateX(-100%)' },
  '100%': { transform: 'translateX(350%)' },
})

const styles = stylex.create({
  track: {
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    overflow: 'hidden',
    pointerEvents: 'none',
    zIndex: 1000,
    animationName: reveal,
    animationDuration: '120ms',
    animationDelay: `${SHOW_DELAY_MS}ms`,
    animationFillMode: 'backwards',
  },
  bar: {
    width: '30%',
    height: '100%',
    backgroundColor: color.borderLight,
    animationName: slide,
    animationDuration: '1.1s',
    animationTimingFunction: 'ease-in-out',
    animationIterationCount: 'infinite',
  },
})

export function TopProgress() {
  const navigating = useRouterState({ select: (s) => s.status === 'pending' })
  const fetching = useIsFetching() > 0
  if (!navigating && !fetching) return null
  return (
    <div role="progressbar" aria-label="Loading" {...stylex.props(styles.track)}>
      <div {...stylex.props(styles.bar)} />
    </div>
  )
}
