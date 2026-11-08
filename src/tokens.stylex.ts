import * as stylex from '@stylexjs/stylex'

export const color = stylex.defineVars({
  bg: '#000000',
  surface: '#0a0a0a',
  raised: '#111111',
  hover: '#171717',
  active: '#1c1c1c',
  border: '#1f1f1f',
  borderStrong: '#2a2a2a',
  borderLight: '#d4d4d4',
  text: '#ededed',
  muted: '#8a8a8a',
  faint: '#5c5c5c',
  danger: '#ef4444',
  dangerBg: '#1a0707',
  success: '#22c55e',
  selection: '#1d2a3f',
})

export const radius = stylex.defineVars({
  sm: '4px',
  md: '6px',
  lg: '8px',
})

export const font = stylex.defineVars({
  sans: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: 'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace',
})
