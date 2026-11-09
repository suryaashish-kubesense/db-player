import * as stylex from '@stylexjs/stylex'
import { Button as BaseButton } from '@base-ui/react/button'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { errorMessage } from '~/lib/format'
import { updateStatusQuery } from '~/lib/queries'
import { runningVersion } from '~/lib/update'
import { applyUpdate } from '~/server/fns'
import { color, duration, ease, font, fontSize, media, radius, size, space } from '../tokens.stylex'
import { ConfirmDialog } from './ConfirmDialog'

const POLL_MS = 1000
const GIVE_UP_MS = 90_000

const styles = stylex.create({
  slot: {
    display: 'flex',
    alignItems: 'center',
    gap: space.s2,
    flex: 1,
    justifyContent: 'flex-end',
    minWidth: 0,
  },
  pill: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    height: size.rowSm,
    paddingInline: space.s3,
    flexShrink: 0,
    fontFamily: font.sans,
    fontSize: fontSize.xs,
    fontWeight: 500,
    whiteSpace: 'nowrap',
    userSelect: 'none',
    color: color.text,
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.hover },
    },
    borderRadius: radius.full,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.borderStrong,
    cursor: { default: 'pointer', '[data-disabled]': 'default' },
    transitionProperty: 'background-color, border-color, transform',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
    transform: { default: 'none', ':active:not([data-disabled])': 'scale(0.97)' },
    outline: { default: 'none', ':focus-visible': `1px solid ${color.primary}` },
    outlineOffset: 1,
  },
  busy: { backgroundColor: color.raised },
  failed: { borderColor: color.danger, color: color.danger },
  dot: {
    width: 6,
    height: 6,
    borderRadius: radius.full,
    backgroundColor: color.success,
    flexShrink: 0,
  },
  error: {
    minWidth: 0,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    fontSize: fontSize.xs,
    color: color.danger,
  },
  srOnly: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
  },
})

type Phase =
  | { step: 'idle' }
  | { step: 'confirm' }
  | { step: 'downloading'; target: string }
  | { step: 'restarting'; target: string }
  /** `target` is set once the server accepted the update, so a retry only waits for it again. */
  | { step: 'failed'; message: string; latest: string; target: string | null }

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Resolves once the server reports `target`. Requests fail while it is down, which is expected. If
 * it answers again still on the old version after having been down, the new one did not start.
 */
async function waitForVersion(queryClient: QueryClient, target: string, signal: AbortSignal) {
  const deadline = Date.now() + GIVE_UP_MS
  let wasDown = false
  while (!signal.aborted) {
    await sleep(POLL_MS)
    if (signal.aborted) return
    const status = await queryClient
      .fetchQuery({ ...updateStatusQuery(), staleTime: 0 })
      .catch(() => null)
    if (status === null) {
      wasDown = true
    } else {
      const running = runningVersion(status)
      if (running === target) return
      if (wasDown) {
        throw new Error(`The new version did not start. db-player is still on ${running}.`)
      }
    }
    if (Date.now() > deadline) {
      throw new Error(`db-player did not come back as ${target} within 90 seconds.`)
    }
  }
}

export function UpdateButton() {
  const queryClient = useQueryClient()
  const status = useQuery(updateStatusQuery()).data
  const [phase, setPhase] = useState<Phase>({ step: 'idle' })

  useEffect(() => {
    if (phase.step !== 'restarting') return
    const { target } = phase
    const controller = new AbortController()
    waitForVersion(queryClient, target, controller.signal).then(
      () => {
        if (!controller.signal.aborted) location.reload()
      },
      (error) => {
        if (controller.signal.aborted) return
        const latest = status?.kind === 'available' ? status.latest : target
        setPhase({ step: 'failed', message: errorMessage(error), latest, target })
      },
    )
    return () => controller.abort()
  }, [phase, queryClient, status])

  const latest =
    phase.step === 'idle' || phase.step === 'confirm'
      ? status?.kind === 'available'
        ? status.latest
        : null
      : phase.step === 'failed'
        ? phase.latest
        : phase.target
  if (latest === null) return null

  const start = async () => {
    setPhase({ step: 'downloading', target: latest })
    try {
      const { version } = await applyUpdate()
      setPhase({ step: 'restarting', target: version })
    } catch (error) {
      setPhase({ step: 'failed', message: errorMessage(error), latest, target: null })
    }
  }

  const busy = phase.step === 'downloading' || phase.step === 'restarting'
  const failed = phase.step === 'failed'
  const label =
    phase.step === 'downloading'
      ? `Downloading ${phase.target}…`
      : phase.step === 'restarting'
        ? 'Restarting…'
        : failed
          ? 'Retry update'
          : `Update to ${latest}`
  const announcement =
    phase.step === 'downloading'
      ? `Downloading db-player ${phase.target}`
      : phase.step === 'restarting'
        ? `Restarting db-player ${phase.target}`
        : ''

  const retry = () => {
    if (phase.step === 'failed' && phase.target)
      setPhase({ step: 'restarting', target: phase.target })
    else void start()
  }

  return (
    <div {...stylex.props(styles.slot)}>
      {phase.step === 'failed' ? (
        <span role="alert" title={phase.message} {...stylex.props(styles.error)}>
          {phase.message}
        </span>
      ) : null}
      <span role="status" {...stylex.props(styles.srOnly)}>
        {announcement}
      </span>
      <BaseButton
        disabled={busy}
        focusableWhenDisabled
        onClick={() => (failed ? retry() : setPhase({ step: 'confirm' }))}
        {...stylex.props(styles.pill, busy && styles.busy, failed && styles.failed)}
      >
        {failed ? null : <span aria-hidden {...stylex.props(styles.dot)} />}
        {label}
      </BaseButton>
      {phase.step === 'confirm' ? (
        <ConfirmDialog
          title={`Update to ${latest}?`}
          message={`db-player restarts on the same address and opens version ${latest}. Connections and tabs are kept, SQL drafts are saved as you type, and this page reloads when the new version is ready.`}
          confirmLabel="Update and restart"
          variant="primary"
          onConfirm={() => void start()}
          onCancel={() => setPhase({ step: 'idle' })}
        />
      ) : null}
    </div>
  )
}
