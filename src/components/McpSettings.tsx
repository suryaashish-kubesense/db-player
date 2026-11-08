import * as stylex from '@stylexjs/stylex'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { mcpTokenQuery } from '~/lib/queries'
import { regenerateMcpToken } from '~/server/fns'
import { color, fontSize, radius, space, font } from '../tokens.stylex'
import { ConfirmDialog } from './ConfirmDialog'
import { Button } from './ui/Button'
import { Copy, Eye, EyeOff } from './ui/icons'

const styles = stylex.create({
  section: { display: 'flex', flexDirection: 'column', gap: space.s3, marginTop: space.s5 },
  heading: { margin: 0, fontSize: fontSize.sm, fontWeight: 600 },
  hint: { margin: 0, marginTop: -8, fontSize: fontSize.xs, color: color.muted, lineHeight: 1.5 },
  row: { display: 'flex', flexDirection: 'column', gap: space.s1 },
  label: { fontSize: fontSize.xs, color: color.muted },
  line: { display: 'flex', alignItems: 'flex-start', gap: space.s2 },
  value: {
    flex: 1,
    minWidth: 0,
    paddingBlock: 5,
    paddingInline: space.s2,
    fontFamily: font.mono,
    fontSize: fontSize.xs,
    lineHeight: 1.5,
    backgroundColor: color.surface,
    color: color.text,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.border,
    overflowWrap: 'anywhere',
    whiteSpace: 'pre-wrap',
    userSelect: 'all',
  },
  actions: { display: 'flex', gap: space.s2 },
  hidden: {
    position: 'absolute',
    width: 1,
    height: 1,
    overflow: 'hidden',
    clipPath: 'inset(50%)',
    whiteSpace: 'nowrap',
  },
})

const MASK = '•'.repeat(43)

type CopyState = 'idle' | 'copied' | 'failed'

const COPY_CAPTION: Record<CopyState, (caption: string) => string> = {
  idle: (caption) => caption,
  copied: () => 'Copied',
  failed: () => 'Copy failed',
}

function CopyButton({
  text,
  label,
  noun,
  caption,
  announce,
}: {
  text: string
  label: string
  noun: string
  caption?: string
  announce: (message: string) => void
}) {
  const [state, setState] = useState<CopyState>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
      announce(`${noun} copied`)
    } catch {
      setState('failed')
      announce(`${noun} copy failed`)
    }
    setTimeout(() => setState('idle'), 1500)
  }
  return (
    <Button
      small
      icon={!caption}
      aria-label={state === 'failed' ? `${label} failed` : label}
      onClick={() => void copy()}
    >
      <Copy />
      {caption ? COPY_CAPTION[state](caption) : null}
    </Button>
  )
}

export function McpSettings() {
  const queryClient = useQueryClient()
  const tokenQuery = useQuery(mcpTokenQuery())
  const token = tokenQuery.data
  const [announcement, setAnnouncement] = useState('')
  const announce = (message: string) => {
    setAnnouncement(message)
    setTimeout(() => setAnnouncement(''), 1500)
  }
  const [revealed, setRevealed] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const regenerate = useMutation({
    mutationFn: () => regenerateMcpToken(),
    onSuccess: (next) => queryClient.setQueryData(mcpTokenQuery().queryKey, next),
  })

  const url = typeof window === 'undefined' ? '/mcp' : `${window.location.origin}/mcp`
  const command = (secret: string) =>
    `claude mcp add --transport http db-player ${url} --header "Authorization: Bearer ${secret}"`

  return (
    <section aria-labelledby="mcp" {...stylex.props(styles.section)}>
      <h3 id="mcp" {...stylex.props(styles.heading)}>
        Agent access (MCP)
      </h3>
      <div role="status" aria-live="polite" {...stylex.props(styles.hidden)}>
        {announcement}
      </div>
      <p {...stylex.props(styles.hint)}>
        Lets AI agents list your connections and run read-only queries. Writes, DDL and multiple
        statements are refused. For production, use a connection whose database user is read-only.
      </p>
      <div {...stylex.props(styles.row)}>
        <span {...stylex.props(styles.label)}>URL</span>
        <div {...stylex.props(styles.line)}>
          <code data-testid="mcp-url" {...stylex.props(styles.value)}>
            {url}
          </code>
          <CopyButton text={url} label="Copy URL" noun="URL" announce={announce} />
        </div>
      </div>
      <div {...stylex.props(styles.row)}>
        <span {...stylex.props(styles.label)}>Token</span>
        <div {...stylex.props(styles.line)}>
          <code data-testid="mcp-token" {...stylex.props(styles.value)}>
            {token
              ? revealed
                ? token
                : MASK
              : tokenQuery.isError
                ? 'Token unavailable'
                : 'Loading…'}
          </code>
          {!token && tokenQuery.isError ? (
            <Button
              small
              onClick={() => void tokenQuery.refetch()}
              disabled={tokenQuery.isFetching}
            >
              Retry
            </Button>
          ) : null}
          <Button
            small
            icon
            aria-label={revealed ? 'Hide token' : 'Show token'}
            disabled={!token}
            onClick={() => setRevealed(!revealed)}
          >
            {revealed ? <EyeOff /> : <Eye />}
          </Button>
          {token ? (
            <CopyButton text={token} label="Copy token" noun="Token" announce={announce} />
          ) : null}
        </div>
      </div>
      <div {...stylex.props(styles.row)}>
        <span {...stylex.props(styles.label)}>Add to Claude Code</span>
        <code data-testid="mcp-command" {...stylex.props(styles.value)}>
          {token
            ? command(revealed ? token : MASK).replace(' --header', ' \\\n  --header')
            : tokenQuery.isError
              ? 'Token unavailable'
              : 'Loading…'}
        </code>
        <div {...stylex.props(styles.actions)}>
          {token ? (
            <CopyButton
              text={command(token)}
              label="Copy command"
              noun="Command"
              caption="Copy command"
              announce={announce}
            />
          ) : null}
          <Button small variant="danger" onClick={() => setConfirming(true)}>
            Regenerate token
          </Button>
        </div>
      </div>
      {confirming ? (
        <ConfirmDialog
          title="Regenerate token?"
          message="Every existing client stops working until you give it the new token."
          confirmLabel="Regenerate"
          busy={regenerate.isPending}
          onCancel={() => setConfirming(false)}
          onConfirm={async () => {
            await regenerate.mutateAsync()
            setConfirming(false)
          }}
        />
      ) : null}
    </section>
  )
}
