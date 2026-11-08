import * as stylex from '@stylexjs/stylex'
import { Dialog as BaseDialog } from '@base-ui/react/dialog'
import { useState, type ReactNode } from 'react'
import { color, duration, ease, fontSize, radius } from '../../tokens.stylex'

const styles = stylex.create({
  backdrop: {
    position: 'fixed',
    inset: 0,
    zIndex: 50,
    backgroundColor: color.backdrop,
    opacity: { default: 1, '[data-starting-style]': 0, '[data-ending-style]': 0 },
    transitionProperty: 'opacity',
    transitionDuration: { default: duration.dialog, '[data-ending-style]': duration.exit },
    transitionTimingFunction: ease.out,
  },
  popup: {
    position: 'fixed',
    inset: 0,
    margin: 'auto',
    height: 'fit-content',
    zIndex: 51,
    width: 'min(480px, calc(100vw - 32px))',
    maxHeight: 'calc(100vh - 48px)',
    overflowY: 'auto',
    padding: 20,
    backgroundColor: color.raised,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: color.borderStrong,
    boxShadow: `0 1px 2px ${color.shadow}, 0 16px 48px -12px ${color.shadow}`,
    outline: 'none',
    transformOrigin: 'center',
    opacity: { default: 1, '[data-starting-style]': 0, '[data-ending-style]': 0 },
    transform: {
      default: 'translateY(0) scale(1)',
      '[data-starting-style]': 'translateY(6px) scale(0.96)',
      '[data-ending-style]': 'translateY(0) scale(0.98)',
    },
    transitionProperty: 'opacity, transform',
    transitionDuration: { default: duration.dialog, '[data-ending-style]': duration.exit },
    transitionTimingFunction: ease.out,
  },
  wide: { width: 'min(560px, calc(100vw - 32px))' },
  title: { margin: 0, marginBottom: 16, fontSize: fontSize.md, fontWeight: 600 },
  footer: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 },
})

export function Dialog({
  open,
  onOpenChange,
  title,
  wide,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  wide?: boolean
  children: ReactNode
}) {
  const [closing, setClosing] = useState(false)
  return (
    <BaseDialog.Root
      open={open && !closing}
      onOpenChange={(next) => (next ? onOpenChange(true) : setClosing(true))}
      onOpenChangeComplete={(isOpen) => {
        if (!isOpen && closing) onOpenChange(false)
      }}
    >
      <BaseDialog.Portal>
        <BaseDialog.Backdrop {...stylex.props(styles.backdrop)} />
        <BaseDialog.Popup {...stylex.props(styles.popup, wide && styles.wide)}>
          <BaseDialog.Title {...stylex.props(styles.title)}>{title}</BaseDialog.Title>
          {children}
        </BaseDialog.Popup>
      </BaseDialog.Portal>
    </BaseDialog.Root>
  )
}

export function DialogFooter({ children }: { children: ReactNode }) {
  return <div {...stylex.props(styles.footer)}>{children}</div>
}
