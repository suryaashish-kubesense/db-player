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
  logoTile: { default: '#262626', '@media (prefers-color-scheme: light)': '#0a0a0a' },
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
  synKeyword: { default: '#b4a0d8', '@media (prefers-color-scheme: light)': '#6b4fa8' },
  synString: { default: '#9cc09a', '@media (prefers-color-scheme: light)': '#3f7a47' },
  synNumber: { default: '#d9b27a', '@media (prefers-color-scheme: light)': '#95601a' },
  synComment: { default: '#6f6f6f', '@media (prefers-color-scheme: light)': '#8a8a92' },
  synFunction: { default: '#7fb0d6', '@media (prefers-color-scheme: light)': '#2d6a9a' },
  synType: { default: '#7fbfb4', '@media (prefers-color-scheme: light)': '#2a7a70' },
  tintRest: { default: '8%', '@media (prefers-color-scheme: light)': '5%' },
  tintHover: { default: '14%', '@media (prefers-color-scheme: light)': '12%' },
  tintActive: { default: '20%', '@media (prefers-color-scheme: light)': '18%' },
  backdrop: {
    default: 'rgba(0,0,0,0.7)',
    '@media (prefers-color-scheme: light)': 'rgba(0,0,0,0.16)',
  },
  shadow: {
    default: 'rgba(0,0,0,0.7)',
    '@media (prefers-color-scheme: light)': 'rgba(0,0,0,0.14)',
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
  logoTile: '#0a0a0a',
  primaryHover: '#2b2b2b',
  onPrimary: '#ffffff',
  text: '#171717',
  muted: '#55555d',
  faint: '#6e6e76',
  danger: '#dc2626',
  dangerBg: '#fef2f2',
  success: '#16a34a',
  selection: '#dbe8fb',
  synKeyword: '#6b4fa8',
  synString: '#3f7a47',
  synNumber: '#95601a',
  synComment: '#8a8a92',
  synFunction: '#2d6a9a',
  synType: '#2a7a70',
  tintRest: '5%',
  tintHover: '12%',
  tintActive: '18%',
  backdrop: 'rgba(0,0,0,0.16)',
  shadow: 'rgba(0,0,0,0.14)',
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
  logoTile: '#262626',
  primaryHover: '#d4d4d4',
  onPrimary: '#000000',
  text: '#ededed',
  muted: '#a1a1a1',
  faint: '#808080',
  danger: '#ef4444',
  dangerBg: '#1a0707',
  success: '#22c55e',
  selection: '#1d2a3f',
  synKeyword: '#b4a0d8',
  synString: '#9cc09a',
  synNumber: '#d9b27a',
  synComment: '#6f6f6f',
  synFunction: '#7fb0d6',
  synType: '#7fbfb4',
  tintRest: '8%',
  tintHover: '14%',
  tintActive: '20%',
  backdrop: 'rgba(0,0,0,0.7)',
  shadow: 'rgba(0,0,0,0.7)',
})

export const radius = stylex.defineVars({
  sm: '4px',
  md: '6px',
  lg: '8px',
  xl: '10px',
  full: '999px',
})

export const space = stylex.defineVars({
  s1: '4px',
  s2: '8px',
  s3: '12px',
  s4: '16px',
  s5: '20px',
  s6: '24px',
})

export const fontSize = stylex.defineVars({
  xs: '12px',
  sm: '13px',
  md: '14px',
})

export const size = stylex.defineVars({
  row: '28px',
  rowSm: '24px',
  bar: '40px',
  iconSm: '14px',
  iconMd: '16px',
})

export const ease = stylex.defineVars({
  out: 'cubic-bezier(0.23, 1, 0.32, 1)',
  inOut: 'cubic-bezier(0.77, 0, 0.175, 1)',
})

export const duration = stylex.defineVars({
  press: '120ms',
  popup: '150ms',
  dialog: '200ms',
  exit: '100ms',
})

export const media = stylex.defineConsts({
  hover: '@media (hover: hover) and (pointer: fine)',
  noHover: '@media (hover: none), (pointer: coarse)',
  reducedMotion: '@media (prefers-reduced-motion: reduce)',
})

export const folder = stylex.defineVars({ hue: 'transparent' })

export const font = stylex.defineVars({
  sans: 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: '"Berkeley Mono Variable", Menlo, monospace',
})
