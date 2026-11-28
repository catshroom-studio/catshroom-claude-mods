import type { EngineInterface, Register, ThemeMessageRule, ThemeSetArgs } from 'claude-code'

import { APP_THEMES, buildAppTheme } from './app-temas.js'
import type { AppThemeName } from './app-temas.js'
import { makeColors } from './make-colors.js'

// Colors taken from the Catshroom app's "Neo" style
// (the app's neo-hub.css): cream by day, plum night by night,
// thick outline, hard offset shadow, lilac / pink / mint accents.
const NEO = {
  cream: '#FFF0E4',
  creamBar: '#FFF7EF',
  white: '#FFFFFF',
  ink: '#171717',
  inkMuted: '#4A4238',
  night: '#1A1226',
  nightBar: '#20172F',
  nightCard: '#271B3A',
  nightMenu: '#2C2042',
  nightText: '#FFF0E4',
  nightMuted: '#CDBFB0',
  lilac: '#B6A0F5',
  pink: '#F65AA8',
  mint: '#73E5B5',
  yellow: '#FFD52A',
  purple: '#6A3FD0',
} as const

// Neo comes as two looks, each locked to its own mode (one per mode).
const NEO_ROLES = {
    accent: NEO.purple,
    danger: '#B3261E',
    success: '#0B9B4C',
    warning: '#FFB300',
    pro: NEO.pink,
  }

const NEO_LIGHT = {
    gray: {
      anchors: {
        'surface-0': NEO.cream,
        'surface-1': NEO.creamBar,
        'surface-2': NEO.white,
        'surface-3': NEO.white,
        'text-primary': NEO.ink,
        'text-secondary': '#2E2822',
        'text-muted': NEO.inkMuted,
      },
    },
  }

const NEO_DARK = {
    gray: {
      anchors: {
        'surface-0': NEO.night,
        'surface-1': NEO.nightBar,
        'surface-2': NEO.nightCard,
        'surface-3': NEO.nightMenu,
        'text-primary': NEO.nightText,
        'text-secondary': '#E6D8CA',
        'text-muted': NEO.nightMuted,
      },
    },
  }

const neoLight = makeColors({ label: 'Catshroom Neo claro', only: 'light', roles: NEO_ROLES, light: NEO_LIGHT })
const neoDark = makeColors({ label: 'Catshroom Neo escuro', only: 'dark', roles: NEO_ROLES, dark: NEO_DARK })

// Neo card: outline in the text color (ink by day, cream by night) and a hard
// black shadow with no blur, like the app's buttons and cards.
const card: ThemeMessageRule = {
  radius: 14,
  borderWidth: 2,
  borderColor: 'text-primary',
  shadow: { x: 4, y: 4, blur: 0, color: '#000000' },
  padding: 14,
}

// The person's bubbles: lilac, mint and pink stickers, kept straight.
const sticker = (backgroundColor: ThemeMessageRule['backgroundColor']): ThemeMessageRule => ({
  ...card,
  backgroundColor,
  color: NEO.ink,
  borderColor: NEO.ink,
})

const NEO_STYLE: ThemeSetArgs['style'] = {
  Text: { fontFamily: ['sans'], fontSize: 15, lineHeight: 23 },
  Heading: { fontWeight: 'bold', letterSpacing: 0.5 },
  UserMessage: [sticker(NEO.lilac), sticker(NEO.mint), sticker('#F9A8D4')],
  AssistantMessage: { ...card, backgroundColor: 'surface-2', color: 'text-primary' },
  ToolUse: {
    color: 'text-secondary',
    backgroundColor: 'surface-1',
    radius: 10,
    borderWidth: 2,
    borderColor: 'text-primary',
    paddingX: 8,
  },
}

// The app's dotted ground: a small dot every 24 points, following the mode.
const NEO_GROUND: ThemeSetArgs['backdrop'] = {
  vector: {
    viewBox: 24,
    size: [24, 24],
    repeat: true,
    paths: [
      { d: 'M0 0H24V24H0Z', color: 'surface-0' },
      { d: 'M10.5 12a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0 -3 0Z', color: 'surface-3' },
    ],
  },
}

// ---- Classic: the app's default lilac style (the app's app.css) ----
// Soft lavender page, white cards, purple accent, no outline, gentle shadow.
const CLASSIC = {
  bg: '#F5F2FB',
  bar: '#FAF8FE',
  surface: '#FFFFFF',
  fg: '#1F1B2E',
  muted: '#6B6580',
  accent: '#7B57D6',
  nightBg: '#15121F',
  nightSurface: '#1E1A2D',
  nightBar: '#231F35',
  nightHover: '#2A2442',
  nightFg: '#EFEAFF',
  nightMuted: '#A39CBD',
} as const

const classic = makeColors({
  label: 'Catshroom Clássico',
  roles: {
    accent: CLASSIC.accent,
    danger: '#C0392B',
    success: '#1F8A4C',
    warning: '#B7791F',
    pro: '#F45AAE',
  },
  light: {
    gray: {
      anchors: {
        'surface-0': CLASSIC.bg,
        'surface-1': CLASSIC.bar,
        'surface-2': CLASSIC.surface,
        'surface-3': CLASSIC.surface,
        'text-primary': CLASSIC.fg,
        'text-secondary': '#3D3752',
        'text-muted': CLASSIC.muted,
      },
    },
  },
  dark: {
    gray: {
      anchors: {
        'surface-0': CLASSIC.nightBg,
        'surface-1': CLASSIC.nightSurface,
        'surface-2': CLASSIC.nightBar,
        'surface-3': CLASSIC.nightHover,
        'text-primary': CLASSIC.nightFg,
        'text-secondary': '#D6CFF0',
        'text-muted': CLASSIC.nightMuted,
      },
    },
  },
})

const soft: ThemeMessageRule = {
  radius: 16,
  padding: 14,
  shadow: { x: 0, y: 2, blur: 10, color: '#1F1B2E22' },
}

const CLASSIC_STYLE: ThemeSetArgs['style'] = {
  Text: { fontFamily: ['sans'], fontSize: 15, lineHeight: 23 },
  Heading: { fontWeight: 'semibold' },
  UserMessage: { ...soft, backgroundColor: CLASSIC.accent, color: '#FFFFFF' },
  AssistantMessage: { ...soft, backgroundColor: 'surface-2', color: 'text-primary' },
  ToolUse: { color: 'text-secondary', backgroundColor: 'surface-1', radius: 10, paddingX: 8 },
}

// ---- switching ----------------------------------------------------------------
type Look = { label: string; full: ThemeSetArgs; plain: ThemeSetArgs; problems: string[] }

const STORE_LOOKS: Record<'neo-claro' | 'neo-escuro' | 'classico', Look> = {
  'neo-claro': {
    label: 'Loja · Neo claro',
    full: { colors: neoLight.theme, backdrop: NEO_GROUND, style: NEO_STYLE },
    plain: { colors: neoLight.theme, backdrop: NEO_GROUND },
    problems: neoLight.problems,
  },
  'neo-escuro': {
    label: 'Loja · Neo escuro',
    full: { colors: neoDark.theme, backdrop: NEO_GROUND, style: NEO_STYLE },
    plain: { colors: neoDark.theme, backdrop: NEO_GROUND },
    problems: neoDark.problems,
  },
  classico: {
    label: 'Loja · Clássico lilás',
    full: { colors: classic.theme, style: CLASSIC_STYLE },
    plain: { colors: classic.theme },
    problems: classic.problems,
  },
}

const LOOKS: Record<string, Look> = { ...STORE_LOOKS }
for (const name of Object.keys(APP_THEMES) as AppThemeName[]) LOOKS[name] = buildAppTheme(name)

// The order /tema-catshroom with no argument cycles through: App themes first.
const ORDER = [...(Object.keys(APP_THEMES) as AppThemeName[]), 'neo-claro', 'neo-escuro', 'classico']

// Shown first when nothing was chosen yet (a new key, so the App theme shows now).
const STORE_KEY = 'look-v2'
const DEFAULT_LOOK = 'uva'

const plain = (s: string) =>
  s.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z]/g, '')

function pickLook(text: string, current: string): string | undefined {
  const t = plain(text)
  if (t === '') return ORDER[(ORDER.indexOf(current) + 1) % ORDER.length]
  return ORDER.find(name => plain(name).startsWith(t) || plain(LOOKS[name]?.label ?? '').endsWith(t))
}

async function applyLook($: EngineInterface, name: string) {
  const look = LOOKS[name] ?? LOOKS[DEFAULT_LOOK]
  if (!look) return
  const unpainted = look.problems.find(line => line.startsWith("Desktop won't paint"))
  if (unpainted !== undefined) $.ui.toast(unpainted)
  try {
    const set = await $.theme.set(look.full)
    // At session start no window is attached yet; the theme still stands and the
    // window draws it when it attaches, so this is no error to keep on screen.
    $.ui.status(undefined)
    if (!set.isDrawn) $.ui.log(`tema-catshroom: ${set.reason}`, { to: 'debug' })
  } catch (error) {
    // An older build or a value out of range: keep the colors, drop the style.
    $.ui.log(`tema-catshroom: ${String(error)}`)
    await $.theme.set(look.plain)
  }
}

// One file every session reads, beside the mods (mods-catshroom	ema-escolhido.json):
// each copy of the mod (a session's test copy, the installed one) has a $.store
// of its own, so the store alone let sessions disagree.
let sharedFile = ''

async function storedLook($: EngineInterface): Promise<string> {
  if (sharedFile) {
    const text = await $.fs.read(sharedFile).catch(() => '')
    try {
      const look = (JSON.parse(String(text)) as { look?: unknown }).look
      if (look === 'neo') return 'neo-claro' // the single Neo before the split
      if (typeof look === 'string' && look in LOOKS) return look
    } catch {
      // missing or half-written: fall back below
    }
  }
  const saved = await $.store.get(STORE_KEY)
  if (saved === 'neo') return 'neo-claro'
  return typeof saved === 'string' && saved in LOOKS ? saved : DEFAULT_LOOK
}

async function saveLook($: EngineInterface, name: string) {
  await $.store.set(STORE_KEY, name)
  if (sharedFile) await $.fs.write(sharedFile, `${JSON.stringify({ look: name }, null, 2)}
`).catch(() => undefined)
}

const NAMES = 'uva, menta, morango, ambar, oceano, noite, floresta, algodao, neo-claro, neo-escuro, classico'

// The look this session last applied. The choice is kept in $.store, which
// every session shares, but a session applies it only at start; so each one
// checks the stored choice now and then and follows a change made elsewhere.
let applied = ''
const SYNC_MS = 3_000

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'tema-catshroom',
      description: 'Troca o tema Catshroom (8 do App e 2 da Loja); sem nome, vai para o próximo',
      argumentHint: 'uva | menta | morango | ambar | oceano | noite | floresta | algodao | neo-claro | neo-escuro | classico',
    })
    // The folder holding this mod's folder: mods-catshroom.
    const root = $.plugin.root
    const sep = root.includes('\\') ? '\\' : '/'
    sharedFile = `${root.replace(/[\\/][^\\/]+[\\/]?$/, '')}${sep}tema-escolhido.json`
    applied = await storedLook($)
    await applyLook($, applied)
    $.clock.every(SYNC_MS, async () => {
      const wanted = await storedLook($)
      if (wanted === applied) return
      applied = wanted
      await applyLook($, wanted)
    })
    return next(e)
  })

  on('command.run', { command: 'tema-catshroom' }, async ($, e) => {
    const current = await storedLook($)
    const name = pickLook(e.args, current)
    if (!name) return { text: `Tema não encontrado. Opções: ${NAMES}.` }
    await saveLook($, name)
    applied = name
    await applyLook($, name)
    return { text: `Tema Catshroom: ${LOOKS[name]?.label ?? name}.` }
  })
}
