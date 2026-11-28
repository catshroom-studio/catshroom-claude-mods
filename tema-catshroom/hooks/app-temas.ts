import type { ThemeMessageRule, ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

// The 8 colour themes a creator picks for their page in the Catshroom App
// (app-comunidade.css, .apm-pg--t-*),
// with the design-system tokens of loja\ds\tokens.css resolved to hex.
// bg = page, pat = background pattern, card = cards, ink = text, acc = accent.

type Hex = `#${string}`

type Pattern = 'bolinhas' | 'listras' | 'xadrez' | 'confete' | 'ondas'

type AppTheme = {
  label: string
  mode: 'light' | 'dark'
  bg: Hex
  pat: Hex
  card: Hex
  ink: Hex
  acc: Hex
  pattern: Pattern
}

export const APP_THEMES = {
  uva: { label: 'Uva', mode: 'light', bg: '#dccffa', pat: '#c8b6f8', card: '#efeafb', ink: '#1f1b2e', acc: '#6a44c4', pattern: 'bolinhas' },
  menta: { label: 'Menta', mode: 'light', bg: '#bfeade', pat: '#8fdcc6', card: '#def5ee', ink: '#102a26', acc: '#1f7566', pattern: 'listras' },
  morango: { label: 'Morango', mode: 'light', bg: '#fde6f0', pat: '#f5a3c6', card: '#fde6e3', ink: '#3f1a2f', acc: '#d63f86', pattern: 'confete' },
  ambar: { label: 'Âmbar', mode: 'light', bg: '#fff1d6', pat: '#f5c26b', card: '#fff1d6', ink: '#3b2e14', acc: '#7a4a00', pattern: 'xadrez' },
  oceano: { label: 'Oceano', mode: 'light', bg: '#e2eefb', pat: '#8ab8f0', card: '#e2eefb', ink: '#1b2a40', acc: '#245fa8', pattern: 'ondas' },
  noite: { label: 'Noite', mode: 'dark', bg: '#1f1b2e', pat: '#3a3156', card: '#261f38', ink: '#f5f2fb', acc: '#a68bf0', pattern: 'confete' },
  floresta: { label: 'Floresta', mode: 'dark', bg: '#1a3a2a', pat: '#1b3b36', card: '#102a26', ink: '#dff3e7', acc: '#6fd69a', pattern: 'ondas' },
  algodao: { label: 'Algodão-doce', mode: 'light', bg: '#f5f2fb', pat: '#fde6f0', card: '#efeafb', ink: '#1f1b2e', acc: '#e8579a', pattern: 'bolinhas' },
} as const satisfies Record<string, AppTheme>

export type AppThemeName = keyof typeof APP_THEMES

// ---- small color helpers ----------------------------------------------------------
const hex2 = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, '0')
const rgb = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as [number, number, number]

/** a mixed toward b by t (0..1). */
function mix(a: Hex, b: Hex, t: number): Hex {
  const [r1, g1, b1] = rgb(a)
  const [r2, g2, b2] = rgb(b)
  return `#${hex2(r1 + (r2 - r1) * t)}${hex2(g1 + (g2 - g1) * t)}${hex2(b1 + (b2 - b1) * t)}`
}

function luminance(h: string): number {
  const [r, g, b] = rgb(h).map(v => {
    const c = v / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** Text that reads on `bg`: near-black or white, whichever contrasts more. */
function onColor(bg: Hex, dark: Hex): Hex {
  const l = luminance(bg)
  const vsWhite = 1.05 / (l + 0.05)
  const vsDark = (l + 0.05) / (luminance(dark) + 0.05)
  return vsDark >= vsWhite ? dark : '#ffffff'
}

// ---- background patterns (the App's "fundos"), drawn as repeating tiles ----------
const dot = (x: number, y: number, r: number) =>
  `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`

function ground(t: AppTheme): ThemeSetArgs['backdrop'] {
  const base = { d: 'M0 0H48V48H0Z', color: t.bg }
  switch (t.pattern) {
    case 'bolinhas':
      return { vector: { viewBox: 24, size: [24, 24], repeat: true, paths: [{ ...base, d: 'M0 0H24V24H0Z' }, { d: dot(12, 12, 2.4), color: t.pat }] } }
    case 'listras':
      return {
        vector: {
          viewBox: 20,
          size: [20, 20],
          repeat: true,
          paths: [{ ...base, d: 'M0 0H20V20H0Z' }, { d: 'M-4 24L24 -4', strokeWidth: 4, color: t.pat }],
        },
      }
    case 'xadrez':
      return {
        vector: {
          viewBox: 32,
          size: [32, 32],
          repeat: true,
          paths: [{ ...base, d: 'M0 0H32V32H0Z' }, { d: 'M0 0H16V16H0Z M16 16H32V32H16Z', color: t.pat }],
        },
      }
    case 'confete':
      return {
        vector: {
          viewBox: 48,
          size: [48, 48],
          repeat: true,
          paths: [
            base,
            { d: `${dot(9, 11, 2.6)} ${dot(33, 29, 2.6)}`, color: t.pat },
            { d: `${dot(36, 8, 1.6)} ${dot(14, 38, 1.6)}`, color: t.acc },
          ],
        },
      }
    case 'ondas':
      return {
        vector: {
          viewBox: [40, 20],
          size: [40, 20],
          repeat: true,
          paths: [{ ...base, d: 'M0 0H40V20H0Z' }, { d: 'M0 10Q10 4 20 10T40 10', strokeWidth: 2, color: t.pat }],
        },
      }
  }
}

// ---- one App theme -> a whole Claude look --------------------------------------------
export function buildAppTheme(name: AppThemeName) {
  const t: AppTheme = APP_THEMES[name]
  const isLight = t.mode === 'light'
  const white: Hex = '#ffffff'
  // The page must be the darkest surface: a card darker than the page is lifted.
  const card1 = luminance(t.card) >= luminance(t.bg) ? t.card : mix(t.bg, white, 0.35)
  const anchors = isLight
    ? {
        'surface-0': t.bg,
        'surface-1': card1,
        'surface-2': mix(card1, white, 0.55),
        'surface-3': mix(card1, white, 0.55),
        'text-primary': t.ink,
        'text-secondary': mix(t.ink, t.bg, 0.15),
        'text-muted': mix(t.ink, t.bg, 0.3),
      }
    : {
        // Dark surfaces stay close to the page, or coloured text (a green on
        // Floresta) loses contrast on the lifted ones.
        'surface-0': t.bg,
        'surface-1': mix(t.bg, white, 0.02),
        'surface-2': mix(t.bg, white, 0.04),
        'surface-3': mix(t.bg, white, 0.05),
        'text-primary': t.ink,
        'text-secondary': mix(t.ink, t.bg, 0.12),
        'text-muted': mix(t.ink, t.bg, 0.25),
      }

  const { theme, problems } = makeColors({
    label: `Catshroom App · ${t.label}`,
    only: t.mode,
    roles: {
      accent: t.acc,
      danger: isLight ? '#c0392b' : '#ff8a7a',
      success: isLight ? '#1f7a45' : '#6fd69a',
      warning: isLight ? '#b86e00' : '#f5c26b',
      pro: isLight ? '#d63f86' : '#f5a3c6',
    },
    [t.mode]: { gray: { anchors } },
  })

  // Cards in the App: rounded, a thin border in the pattern colour, soft shadow.
  const cardRule: ThemeMessageRule = {
    radius: 16,
    padding: 14,
    borderWidth: 2,
    borderColor: t.pat,
    shadow: { x: 0, y: 3, blur: 10, color: isLight ? '#00000022' : '#00000066' },
  }
  const style: ThemeSetArgs['style'] = {
    Text: { fontFamily: ['sans'], fontSize: 15, lineHeight: 23 },
    Heading: { fontWeight: 'bold' },
    UserMessage: {
      ...cardRule,
      backgroundColor: t.acc,
      color: onColor(t.acc, t.ink),
      borderColor: t.acc,
    },
    AssistantMessage: { ...cardRule, backgroundColor: t.card, color: t.ink },
    ToolUse: {
      color: t.ink,
      backgroundColor: t.card,
      radius: 10,
      borderWidth: 1,
      borderColor: t.pat,
      paddingX: 8,
    },
  }

  const backdrop = ground(t)
  return {
    label: `App · ${t.label}`,
    full: { colors: theme, backdrop, style } satisfies ThemeSetArgs,
    plain: { colors: theme, backdrop } satisfies ThemeSetArgs,
    problems,
  }
}
