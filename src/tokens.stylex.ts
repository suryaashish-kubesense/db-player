import * as stylex from '@stylexjs/stylex'

// Dark is the default. `color` follows the OS through the media query; the two themes below
// pin a mode when the user picks one, so components never branch on theme.
export const color = stylex.defineVars({
  bg: { default: '#000000', '@media (prefers-color-scheme: light)': '#ffffff' },
  surface: { default: '#0a0a0a', '@media (prefers-color-scheme: light)': '#fafafa' },
  raised: { default: '#111111', '@media (prefers-color-scheme: light)': '#f4f4f5' },
  hover: { default: '#171717', '@media (prefers-color-scheme: light)': '#efeff1' },
  active: { default: '#1c1c1c', '@media (prefers-color-scheme: light)': '#e6e6e9' },
  border: { default: '#1f1f1f', '@media (prefers-color-scheme: light)': '#e4e4e7' },
  borderStrong: { default: '#2a2a2a', '@media (prefers-color-scheme: light)': '#d1d1d6' },
  primary: { default: '#ffffff', '@media (prefers-color-scheme: light)': '#0a0a0a' },
  primaryHover: { default: '#d4d4d4', '@media (prefers-color-scheme: light)': '#2b2b2b' },
  onPrimary: { default: '#000000', '@media (prefers-color-scheme: light)': '#ffffff' },
  text: { default: '#ededed', '@media (prefers-color-scheme: light)': '#171717' },
  muted: { default: '#a1a1a1', '@media (prefers-color-scheme: light)': '#55555d' },
  faint: { default: '#808080', '@media (prefers-color-scheme: light)': '#6e6e76' },
  danger: { default: '#ef4444', '@media (prefers-color-scheme: light)': '#dc2626' },
  dangerBg: { default: '#1a0707', '@media (prefers-color-scheme: light)': '#fef2f2' },
  success: { default: '#22c55e', '@media (prefers-color-scheme: light)': '#16a34a' },
  selection: { default: '#1d2a3f', '@media (prefers-color-scheme: light)': '#dbe8fb' },
  backdrop: {
    default: 'rgba(0,0,0,0.7)',
    '@media (prefers-color-scheme: light)': 'rgba(0,0,0,0.35)',
  },
  shadow: {
    default: 'rgba(0,0,0,0.7)',
    '@media (prefers-color-scheme: light)': 'rgba(0,0,0,0.18)',
  },
})

export const lightTheme = stylex.createTheme(color, {
  bg: '#ffffff',
  surface: '#fafafa',
  raised: '#f4f4f5',
  hover: '#efeff1',
  active: '#e6e6e9',
  border: '#e4e4e7',
  borderStrong: '#d1d1d6',
  primary: '#0a0a0a',
  primaryHover: '#2b2b2b',
  onPrimary: '#ffffff',
  text: '#171717',
  muted: '#55555d',
  faint: '#6e6e76',
  danger: '#dc2626',
  dangerBg: '#fef2f2',
  success: '#16a34a',
  selection: '#dbe8fb',
  backdrop: 'rgba(0,0,0,0.35)',
  shadow: 'rgba(0,0,0,0.18)',
})

export const darkTheme = stylex.createTheme(color, {
  bg: '#000000',
  surface: '#0a0a0a',
  raised: '#111111',
  hover: '#171717',
  active: '#1c1c1c',
  border: '#1f1f1f',
  borderStrong: '#2a2a2a',
  primary: '#ffffff',
  primaryHover: '#d4d4d4',
  onPrimary: '#000000',
  text: '#ededed',
  muted: '#a1a1a1',
  faint: '#808080',
  danger: '#ef4444',
  dangerBg: '#1a0707',
  success: '#22c55e',
  selection: '#1d2a3f',
  backdrop: 'rgba(0,0,0,0.7)',
  shadow: 'rgba(0,0,0,0.7)',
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
