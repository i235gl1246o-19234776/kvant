/** Shared chart palette, kept in sync with CSS custom properties in styles.css. */
export const COLORS = {
  bg: '#07090c',
  panel: '#0b0f14',
  panelSoft: '#0e1319',
  grid: '#1a222c',
  gridSoft: '#131a22',
  text: '#e8eef5',
  textSoft: '#aab6c3',
  muted: '#7b8897',
  faint: '#4d5a68',
  up: '#3fe0a2',
  upSoft: 'rgba(63, 224, 162, 0.16)',
  down: '#ff5f6d',
  downSoft: 'rgba(255, 95, 109, 0.16)',
  amber: '#f6b851',
  blue: '#74a9ff',
  violet: '#b596ff',
} as const;

export const REGIME_COLORS = {
  range: COLORS.blue,
  trend: COLORS.violet,
  volatile: COLORS.amber,
} as const;
