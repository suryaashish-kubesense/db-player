import * as stylex from '@stylexjs/stylex'
import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import { color, duration, ease, media } from '../../tokens.stylex'

const styles = stylex.create({
  handle: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: -4,
    width: 9,
    zIndex: 5,
    cursor: 'col-resize',
    touchAction: 'none',
    outline: 'none',
    display: 'flex',
    justifyContent: 'center',
  },
  line: {
    width: 2,
    height: '100%',
    backgroundColor: {
      default: 'transparent',
      ':hover': { default: null, [media.hover]: color.borderStrong },
    },
    transitionProperty: 'background-color',
    transitionDuration: duration.press,
    transitionTimingFunction: ease.out,
  },
  active: { backgroundColor: color.muted },
  focus: { backgroundColor: color.primary },
})

const KEY_STEP = 16

/** Vertical drag handle on the right edge of a `position: relative` panel. */
export function ResizeHandle({
  label,
  value,
  min,
  max,
  defaultValue,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  defaultValue: number
  /** `commit` is true on release, double-click and key presses. */
  onChange: (width: number, commit: boolean) => void
}) {
  const [drag, setDrag] = useState<{ startX: number; startWidth: number } | null>(null)
  const [focused, setFocused] = useState(false)
  const clamp = (w: number) => Math.min(max, Math.max(min, Math.round(w)))

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || drag) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ startX: e.clientX, startWidth: value })
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (drag) onChange(clamp(drag.startWidth + e.clientX - drag.startX), false)
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    if (e.currentTarget.hasPointerCapture(e.pointerId))
      e.currentTarget.releasePointerCapture(e.pointerId)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    setDrag(null)
    onChange(value, true)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowLeft' ? -KEY_STEP : e.key === 'ArrowRight' ? KEY_STEP : 0
    if (step === 0) return
    e.preventDefault()
    onChange(clamp(value + step), true)
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onDoubleClick={() => onChange(defaultValue, true)}
      onKeyDown={onKeyDown}
      onFocus={(e) => setFocused(e.currentTarget.matches(':focus-visible'))}
      onBlur={() => setFocused(false)}
      {...stylex.props(styles.handle)}
    >
      <div {...stylex.props(styles.line, drag && styles.active, focused && styles.focus)} />
    </div>
  )
}
