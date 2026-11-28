import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, RenderChildren, TextProps } from 'claude-code'

import type { SessionState, SessionView } from '../types'

const PANE = 'sessoes'
const TITLE = 'Sessões'

const sessionsAtom = atom({ plugin: 'sessoes-visuais', key: 'sessions' } as const, [], {
  shape: 'sessions-1',
})
const nowAtom = atom({ plugin: 'sessoes-visuais', key: 'now' } as const, 0)
// The compact view, chosen with /sessoes mini. This app opens no widgets, so
// the compact drawing also has to work inside the normal pane.
const compactAtom = atom({ plugin: 'sessoes-visuais', key: 'compact' } as const, false)
// Where the sessions show: the band above the message box ('faixa'), the pane in
// the right column ('painel'), or nowhere ('nenhum'). The app fixes the pane on
// the right; the band is the one other place a mod can draw.
type Place = 'faixa' | 'painel' | 'nenhum'
const placeAtom = atom({ plugin: 'sessoes-visuais', key: 'place' } as const, 'faixa')
const asPlace = (v: unknown): Place => (v === 'painel' || v === 'nenhum' ? v : 'faixa')

// ---- tuning ---------------------------------------------------------------
const MIN = 60_000
const HOUR = 60 * MIN
const SHOW_WINDOW = 24 * HOUR // sessions older than this are hidden
const RUNNING_STALE = 10 * MIN // "processing" with no message for this long = stuck/idle
const TAIL_BYTES = 256 * 1024
const FAST_MS = 2_000
const FULL_EVERY = 8 // full folder rescan every N fast ticks
const MAX_COLD = 6
const MAX_ARCHIVED = 8 // shown when the section is open
const ARCHIVED_WINDOW = 30 * 24 * 60 * 60 * 1000
const NEW_SESSION_LINK = 'claude://claude.ai/epitaxy'
// The app's own link to the session that waits on the person (it also knows
// permission prompts, which no transcript records).
const NEEDS_INPUT_LINK = 'claude://claude.ai/needs-input'
const NOTICE_GAP = 10 * MIN // one notification per session per 10 min, across sessions
const LOCAL_COMMAND = /^\s*<(command-name|command-message|command-args|local-command-stdout|local-command-stderr|local-command-caveat)>/
const WAIT_TOOLS = new Set(['AskUserQuestion', 'ExitPlanMode'])

const C = {
  green: '#22c55e',
  amber: '#f59e0b',
  orange: '#fb923c',
  red: '#ef4444',
  grey: '#9ca3af',
  ask: '#ec4899', // a decision waits on the person: Catshroom pink, unlike any other state
  ice: '#60a5fa', // cold sessions: phrase and terminal snowflake
  frost: '#7c8ea6', // cold sessions: title, a cool grey readable on light and dark
  track: '#6b7280',
}

// The warmer's flame: a small vector drawing whose flicker runs as CSS inside the
// SVG, so the app animates it on its own (no redraw from the mod, no timer).
// Slow and calm (1.8 s, ease-in-out, alternate): it sits on screen for hours.
// Reduced motion: drawn still.
const FLAME_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 18" width="12" height="14">',
  '<style>',
  '.f{transform-origin:8px 17px;animation:flick 1.8s cubic-bezier(.45,0,.55,1) infinite alternate}',
  '.c{transform-origin:8px 17px;animation:flick 1.8s cubic-bezier(.45,0,.55,1) infinite alternate,core 1.1s ease-in-out infinite alternate}',
  '@keyframes flick{from{transform:scale(1,.94) skewX(-3deg)}to{transform:scale(.97,1.04) skewX(3deg)}}',
  '@keyframes core{from{opacity:.7}to{opacity:1}}',
  '@media (prefers-reduced-motion:reduce){.f,.c{animation:none}}',
  '</style>',
  '<path class="f" fill="#fb923c" d="M8 1C9 5 13 7 13 11.5A5 5 0 0 1 3 11.5C3 9 4.5 7.5 5.5 6.5C5.6 8 6.3 9 7.2 9.3C6.6 6.5 7 3.5 8 1Z"/>',
  '<path class="c" fill="#fde68a" d="M8 8.5C8.6 10 10.5 11 10.5 13A2.5 2.5 0 0 1 5.5 13C5.5 11.6 6.6 10.6 7.2 10C7.4 10.8 7.8 11.2 8.2 11.3C7.8 10.3 7.7 9.4 8 8.5Z"/>',
  '</svg>',
].join('')

// The warmer toggle, drawn as one SVG per state. Only "on" (the flame on the knob
// flickers, as the row's flame) and "pending" (the knob breathes in the middle while
// the other session has not answered) move; "off" and "old" stand still.
type ToggleState = 'on' | 'off' | 'pending' | 'old'
const FLAME_PATHS =
  '<path fill="#fb923c" d="M8 1C9 5 13 7 13 11.5A5 5 0 0 1 3 11.5C3 9 4.5 7.5 5.5 6.5C5.6 8 6.3 9 7.2 9.3C6.6 6.5 7 3.5 8 1Z"/>' +
  '<path class="c" fill="#fde68a" d="M8 8.5C8.6 10 10.5 11 10.5 13A2.5 2.5 0 0 1 5.5 13C5.5 11.6 6.6 10.6 7.2 10C7.4 10.8 7.8 11.2 8.2 11.3C7.8 10.3 7.7 9.4 8 8.5Z"/>'

function toggleSvg(state: ToggleState): string {
  const track = state === 'on' ? '#fb923c' : state === 'pending' ? '#f59e0b' : '#6b7280'
  const trackOpacity = state === 'on' ? '0.9' : state === 'pending' ? '0.55' : '0.35'
  const knobX = state === 'on' ? 25 : state === 'pending' ? 17 : 9
  const knob = state === 'old' ? '#9ca3af' : '#fff7ed'
  const flame =
    state === 'on'
      ? `<g transform="translate(${knobX - 4.4} 4.6) scale(.55)"><g class="f">${FLAME_PATHS}</g></g>`
      : ''
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 34 20" width="34" height="20">',
    '<style>',
    '.f{transform-origin:8px 17px;animation:flick 1.8s cubic-bezier(.45,0,.55,1) infinite alternate}',
    '.c{animation:core 1.1s ease-in-out infinite alternate}',
    '.k{animation:breathe 1.2s ease-in-out infinite alternate}',
    '@keyframes flick{from{transform:scale(1,.94) skewX(-3deg)}to{transform:scale(.97,1.04) skewX(3deg)}}',
    '@keyframes core{from{opacity:.7}to{opacity:1}}',
    '@keyframes breathe{from{opacity:.55}to{opacity:1}}',
    '@media (prefers-reduced-motion:reduce){.f,.c,.k{animation:none}}',
    '</style>',
    `<g opacity="${state === 'old' ? '0.45' : '1'}">`,
    `<rect x="1" y="3" width="32" height="14" rx="7" fill="${track}" fill-opacity="${trackOpacity}"/>`,
    `<circle${state === 'pending' ? ' class="k"' : ''} cx="${knobX}" cy="10" r="6" fill="${knob}"/>`,
    flame,
    '</g>',
    '</svg>',
  ].join('')
}

// "Processing" title: a band of light sweeps across the letters, as CSS inside an
// SVG (the app animates it: smooth, no redraw from the mod, no weight change so
// nothing jitters). Linear while it sweeps (constant motion), then a short rest.
// Reduced motion: the title stands still, in green.
const SHIMMER_FONT = 13
const SHIMMER_CHAR_PX = 7.6 // generous average width of a character at 13 px
const SHIMMER_MAX_CHARS = 42

const xmlEscape = (t: string) =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// Two kinds share the drawing:
// - 'sweep' (processing): a green light runs sideways, linear, then rests.
// - 'heat' (warmer on): a warm wave rises through the letters, slow and eased
//   (2.6 s, ease-in-out), like hot air over a flame, then rests. It sits on screen
//   for hours, so it is slower and quieter than the sweep. Orange is darker in the
//   light mode (to stay readable) and lighter in the dark one.
type ShimmerKind = 'sweep' | 'heat'

function shimmerSvg(raw: string, kind: ShimmerKind = 'sweep'): { source: string; width: number; text: string } {
  const chars = [...raw]
  const text = chars.length > SHIMMER_MAX_CHARS ? `${chars.slice(0, SHIMMER_MAX_CHARS - 1).join('')}…` : raw
  const width = Math.ceil([...text].length * SHIMMER_CHAR_PX) + 6
  const label = xmlEscape(text)
  const font = `text{font:${SHIMMER_FONT}px system-ui,"Segoe UI",sans-serif}`
  const fade = (x2: string, y2: string) =>
    `<linearGradient id="b" x1="0" y1="0" x2="${x2}" y2="${y2}">` +
    '<stop offset="0" stop-color="#fff" stop-opacity="0"/>' +
    '<stop offset=".5" stop-color="#fff" stop-opacity="1"/>' +
    '<stop offset="1" stop-color="#fff" stop-opacity="0"/>' +
    '</linearGradient>'

  if (kind === 'heat') {
    const rise = 34 // the wave starts under the letters and leaves above them
    const source = [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 18" width="${width}" height="18">`,
      '<style>',
      '.s{animation:rise 3.8s cubic-bezier(.45,0,.55,1) infinite}',
      `@keyframes rise{0%{transform:translateY(0)}68%{transform:translateY(-${rise}px)}100%{transform:translateY(-${rise}px)}}`,
      '.t{fill:#c2410c}.g{fill:#fdba74}',
      '@media (prefers-color-scheme:dark){.t{fill:#fb923c}.g{fill:#fed7aa}}',
      '@media (prefers-reduced-motion:reduce){.s{animation:none;opacity:0}}',
      font,
      '</style>',
      '<defs>',
      fade('0', '1'),
      `<mask id="m"><rect class="s" x="0" y="18" width="${width}" height="16" fill="url(#b)"/></mask>`,
      '</defs>',
      `<text class="t" x="0" y="13.5">${label}</text>`,
      `<text class="g" x="0" y="13.5" mask="url(#m)">${label}</text>`,
      '</svg>',
    ].join('')
    return { source, width, text }
  }

  const band = 56
  const sweepS = (width + band) / 140 // about 140 px per second
  const total = sweepS + 1.2 // then rest
  const sweepPct = Math.round((sweepS / total) * 100)
  const source = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} 18" width="${width}" height="18">`,
    '<style>',
    `.s{animation:sweep ${total.toFixed(2)}s linear infinite}`,
    `@keyframes sweep{0%{transform:translateX(0)}${sweepPct}%{transform:translateX(${width + band}px)}100%{transform:translateX(${width + band}px)}}`,
    '@media (prefers-reduced-motion:reduce){.s{animation:none;opacity:0}}',
    font,
    '</style>',
    '<defs>',
    fade('1', '0'),
    `<mask id="m"><rect class="s" x="-${band}" y="0" width="${band}" height="18" fill="url(#b)"/></mask>`,
    '</defs>',
    `<text x="0" y="13.5" fill="#22c55e">${label}</text>`,
    `<text x="0" y="13.5" fill="#d9f99d" mask="url(#m)">${label}</text>`,
    '</svg>',
  ].join('')
  return { source, width, text }
}

// Cold sessions: no motion (they are the still state), but an ice cube that
// frosts over the longer the session sits, and a short phrase for its age:
// up to 3 h "esfriou há pouco", up to 12 h "gelada", past that "congelada".
// Closes the panel's temperature scale: green working, orange warm, blue cold.
type ColdTier = 0 | 1 | 2

function coldTier(idleMs: number): ColdTier {
  return idleMs < 3 * HOUR ? 0 : idleMs < 12 * HOUR ? 1 : 2
}

const COLD_PHRASE = ['esfriou há pouco', 'gelada', 'congelada'] as const

function iceSvg(tier: ColdTier): string {
  const fill = ['#dbeafe', '#bfdbfe', '#93c5fd'][tier]
  const edge = ['#93c5fd', '#60a5fa', '#3b82f6'][tier]
  const frost = [
    '<path d="M11.5 3.5h2a2 2 0 0 1 2 2v1.2c-1.3.2-1.8-.6-2.6-.6s-1 .9-1.4.4z" fill="#fff"/>',
    '<path d="M2.5 7c1.6.4 2.3-.7 3.6-.7s1.7 1.1 3 1.1 1.8-1.1 3.1-1.1 1.9.8 3.3.6V5.5a2 2 0 0 0-2-2h-9a2 2 0 0 0-2 2z" fill="#fff"/>',
    '<path d="M2.5 9.5c1.6.5 2.4-.8 3.7-.8s1.6 1.3 3 1.3 1.8-1.3 3.1-1.3 1.9 1 3.2.7V5.5a2 2 0 0 0-2-2h-9a2 2 0 0 0-2 2z" fill="#fff"/>' +
      '<g stroke="#3b82f6" stroke-width="1.1" stroke-linecap="round"><path d="M9 10.6v4"/><path d="M7.3 11.6l3.4 2"/><path d="M10.7 11.6l-3.4 2"/></g>',
  ][tier]
  const shine = tier < 2 ? '<path d="M5 6.5h4" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/>' : ''
  return [
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" width="18" height="18">',
    `<rect x="2.5" y="3.5" width="13" height="12" rx="3" fill="${fill}" stroke="${edge}"/>`,
    shine,
    frost,
    '</svg>',
  ].join('')
}

// "40 min", "6 h": the age alone, the phrase says the rest.
function idleShort(ms: number): string {
  const m = Math.max(0, Math.round(ms / MIN))
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`
}

// Archived sessions: a small closed box, drawn still.
const BOX_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" width="18" height="18">',
  '<path d="M3 7h12v7.5a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 3 14.5z" fill="#9ca3af" fill-opacity=".25" stroke="#9ca3af"/>',
  '<rect x="2" y="3.5" width="14" height="3.5" rx="1" fill="#9ca3af" fill-opacity=".35" stroke="#9ca3af"/>',
  '<path d="M7.5 9.5h3" stroke="#9ca3af" stroke-width="1.4" stroke-linecap="round"/>',
  '</svg>',
].join('')

// "3 d", "5 h": how long since the session last did anything.
function sinceShort(ms: number): string {
  const h = Math.max(0, Math.round(ms / HOUR))
  return h < 24 ? `${Math.max(1, h)} h` : `${Math.round(h / 24)} d`
}

// A warm session's colour cools as its cache runs out: amber while there is time,
// then over the last 20 minutes it drifts to the cold section's blue-grey, so it
// reaches FRIAS already wearing its colour (temperature, not an alarm).
const COOLING_FROM_MS = 20 * MIN

function hexMix(a: string, b: string, t: number): string {
  const ch = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16)
  const out = [0, 1, 2].map(i => Math.round(ch(a, i) + (ch(b, i) - ch(a, i)) * t))
  return `#${out.map(n => n.toString(16).padStart(2, '0')).join('')}`
}

function coolingColor(restMs: number): string {
  const t = Math.min(1, Math.max(0, 1 - restMs / COOLING_FROM_MS))
  return hexMix(C.amber, C.frost, t)
}

// The session hosting this panel ("you are here"): a light lilac tint behind its
// row and a lilac bar on the left edge, like a selected item in a sidebar. Lilac
// collides with no state colour (green, orange, blue, amber), so it adds to the
// state instead of competing with it. Still: it is a state, not an event.
const HERE_TINT = '#a78bfa26'
const HERE_LINE = '#a78bfa' // dashed outline around the active session's row
// The desktop draws every Box border solid, so the dashed outline is an SVG
// stretched under the row: no viewBox (nothing distorts), the rectangle sized by
// CSS to the drawing, corners in real pixels. The terminal keeps its own dashed
// border. The row's content sits in a positioned Box after it, so it paints (and
// takes clicks) above the frame.
const OUTLINE_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%">' +
  '<rect x="0.75" y="0.75" rx="9" ry="9" style="width:calc(100% - 1.5px);height:calc(100% - 1.5px)"' +
  ' fill="none" stroke="#a78bfa" stroke-width="1.5" stroke-dasharray="5 4"/>' +
  '</svg>'

// A map pin after the title: "you are here".
const PIN_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 16" width="12" height="14">' +
  '<path d="M7 15s5-4.6 5-8.6A5 5 0 0 0 2 6.4C2 10.4 7 15 7 15z" fill="#a78bfa"/>' +
  '<circle cx="7" cy="6.4" r="1.9" fill="#fff"/>' +
  '</svg>'

// A decision waits on the person: the one state that asks for their action, so
// the one that may call for attention. A pink "?" badge sends out a soft ring that
// grows and fades (1.2 s, ease-out: it starts at once and settles), then rests,
// like a phone's notification ping, only calmer. Reduced motion: the badge alone.
const ASK_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" width="18" height="18">',
  '<style>',
  '.p{transform-origin:10px 10px;animation:ping 2.6s cubic-bezier(.23,1,.32,1) infinite}',
  '@keyframes ping{0%{transform:scale(.7);opacity:.75}46%{transform:scale(1.45);opacity:0}100%{transform:scale(1.45);opacity:0}}',
  '@media (prefers-reduced-motion:reduce){.p{animation:none;opacity:0}}',
  '</style>',
  '<circle class="p" cx="10" cy="10" r="6.5" fill="none" stroke="#ec4899" stroke-width="1.6"/>',
  '<circle cx="10" cy="10" r="6.5" fill="#ec4899"/>',
  '<path d="M8.1 8.2a1.95 1.95 0 1 1 2.6 1.85c-.45.17-.7.5-.7.95v.5" fill="none" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>',
  '<circle cx="10" cy="13.4" r=".9" fill="#fff"/>',
  '</svg>',
].join('')

// The app may draw an SVG afresh when the panel redraws, and a fresh drawing
// starts its CSS animation from zero: a spinner would jump back every redraw.
// Locking every animation to the wall clock fixes it: a negative delay says "this
// started N seconds ago", so a redrawn copy picks up exactly where the old one was
// (for any duration, the phase is N mod duration). Only SVGs with a <style> move.
function synced(svg: string): string {
  if (!svg.includes('</style>')) return svg
  const ago = ((Date.now() % 3_600_000) / 1000).toFixed(3)
  return svg.replace('</style>', `svg *{animation-delay:-${ago}s!important}</style>`)
}

// Invisible press area as wide as a text: braille blanks (not whitespace).
const pressArea = (text: string) => '⠀'.repeat(Math.max(2, Math.round([...text].length * 0.9)))

// "Processing": one ring turning at a constant speed (linear, 800 ms) as CSS inside
// the SVG, so the app animates it smoothly with no redraw from the mod. A fast
// spinner makes the wait feel shorter. Reduced motion: the ring stands still.
const RING_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="14" height="14">',
  '<style>',
  '.r{transform-origin:8px 8px;animation:spin 800ms linear infinite}',
  '@keyframes spin{to{transform:rotate(360deg)}}',
  '@media (prefers-reduced-motion:reduce){.r{animation:none}}',
  '</style>',
  '<circle cx="8" cy="8" r="6" fill="none" stroke="#22c55e" stroke-opacity=".22" stroke-width="2"/>',
  '<path class="r" d="M8 2a6 6 0 0 1 6 6" fill="none" stroke="#22c55e" stroke-width="2" stroke-linecap="round"/>',
  '</svg>',
].join('')

// ---- transcript parsing ----------------------------------------------------
type Parsed = {
  id: string
  title: string
  project: string
  lastAt: number
  lastKind: 'end' | 'decision' | 'tool-wait' | 'busy' | 'none'
  lastAssistantAt: number
  ttlMs: number
}

type FileInfo = { size: number; mtimeMs: number; parsed?: Parsed }

type Entry = Record<string, any>

// The project folder's name is stable; the cwd changes with every `cd`.
// "C--Catshroom-Hub--claude-worktrees-tagpet" -> "Catshroom Hub · tagpet"
function projectLabel(_cwd: string, folder: string): string {
  const name = folder.replace(/^[A-Za-z]--/, '')
  if (/^Users-[^-]+-AppData-/.test(name)) return 'pasta temporária'
  const [main = name, worktree] = name.split('--claude-worktrees-')
  const label = main.replace(/-/g, ' ')
  return worktree ? `${label} · ${worktree}` : label
}

function textOf(content: unknown): string {
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content.map(c => (c && typeof c.text === 'string' ? c.text : '')).join(' ')
  }
  return ''
}

function parseTail(text: string, id: string, folder: string): Parsed {
  const lines = text.split('\n')
  let title = ''
  let agentName = ''
  let lastPrompt = ''
  let cwd = ''
  let lastAt = 0
  let lastKind: Parsed['lastKind'] = 'none'
  let lastAssistantAt = 0
  let ttlMs = 0
  // The last turn, back to the person's prompt: did it end on a question with
  // buttons for them (the desktop's next-step box, a wrap_up carrying `ask`)?
  let turnStartSeen = false
  let asksPerson = false

  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i]
    if (!line || line[0] !== '{') continue
    let o: Entry
    try {
      o = JSON.parse(line)
    } catch {
      continue
    }
    const type = o.type
    if (!title && type === 'custom-title' && o.customTitle) title = String(o.customTitle)
    if (!agentName && type === 'agent-name' && o.agentName) agentName = String(o.agentName)
    if (!lastPrompt && type === 'last-prompt' && o.lastPrompt) lastPrompt = String(o.lastPrompt)
    if (!cwd && typeof o.cwd === 'string') cwd = o.cwd

    if ((type === 'user' || type === 'assistant') && !o.isSidechain && !o.isMeta) {
      const at = Date.parse(o.timestamp ?? '') || 0
      const msg = o.message ?? {}
      // A local slash command (/reload-plugins, /tema-catshroom, ...) is written as
      // a user row the model never answers: not a turn, so look past it.
      if (type === 'user' && LOCAL_COMMAND.test(textOf(msg.content))) continue
      if (!turnStartSeen) {
        const blocks: Entry[] = Array.isArray(msg.content) ? msg.content : []
        if (type === 'assistant') {
          for (const b of blocks) {
            if (b?.type === 'tool_use' && /wrap_up$/.test(String(b.name)) && String(b.input?.ask ?? '').trim()) {
              asksPerson = true
            }
          }
        } else if (typeof msg.content === 'string' || blocks.some(b => b?.type === 'text')) {
          turnStartSeen = true // the person's own prompt: the turn began here
        }
      }
      if (lastKind === 'none') {
        lastAt = at
        if (type === 'assistant') {
          const blocks: Entry[] = Array.isArray(msg.content) ? msg.content : []
          const tool = [...blocks].reverse().find(b => b?.type === 'tool_use')
          if (msg.stop_reason === 'end_turn' || msg.stop_reason === 'stop_sequence') {
            lastKind = 'end'
          } else if (tool && WAIT_TOOLS.has(String(tool.name))) {
            lastKind = 'tool-wait'
          } else {
            lastKind = 'busy'
          }
        } else {
          lastKind = /\[Request interrupted/.test(textOf(msg.content)) ? 'end' : 'busy'
        }
      }
      if (type === 'assistant' && !lastAssistantAt && msg.usage) {
        lastAssistantAt = at
        const req = o.promptCacheRequested
        const oneHour = msg.usage?.cache_creation?.ephemeral_1h_input_tokens ?? 0
        ttlMs = req === '5m' ? 5 * MIN : req === '1h' || oneHour > 0 ? HOUR : 5 * MIN
      }
    }
    if (title && cwd && lastKind !== 'none' && lastAssistantAt && turnStartSeen) break
  }
  if (lastKind === 'end' && asksPerson) lastKind = 'decision'

  const fallback = (title || agentName || lastPrompt || id.slice(0, 8)).replace(/\s+/g, ' ').trim()
  return {
    id,
    title: fallback.length > 70 ? `${fallback.slice(0, 69)}…` : fallback,
    project: projectLabel(cwd, folder),
    lastAt,
    lastKind,
    lastAssistantAt,
    ttlMs: ttlMs || 5 * MIN,
  }
}

function classify(p: Parsed, now: number): { state: SessionState; cacheUntil: number } {
  const cacheUntil = p.lastAssistantAt ? p.lastAssistantAt + p.ttlMs : 0
  const fresh = now - p.lastAt < RUNNING_STALE
  if (fresh && p.lastKind === 'busy') return { state: 'running', cacheUntil }
  if (fresh && p.lastKind === 'tool-wait') return { state: 'waiting', cacheUntil }
  // A turn that ended on a question for the person waits until they answer.
  if (p.lastKind === 'decision') return { state: 'waiting', cacheUntil }
  if (cacheUntil > now) return { state: 'warm', cacheUntil }
  return { state: 'cold', cacheUntil }
}

// ---- formatting --------------------------------------------------------------
function ago(ms: number): string {
  const m = Math.max(0, Math.round(ms / MIN))
  if (m < 1) return 'agora'
  if (m < 60) return `${m} min atrás`
  const h = Math.floor(m / 60)
  return `${h} h atrás`
}

function left(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`
}

function bar(frac: number, cells = 12): string {
  const full = Math.max(0, Math.min(cells, Math.round(frac * cells)))
  return '▰'.repeat(full) + '▱'.repeat(cells - full)
}


// ---- engine wiring -------------------------------------------------------------
// ---- scanning (module state starts over on reload) -------------------------
const files = new Map<string, FileInfo>()
let projectsDir = ''
let sep = '/'
let currentId = ''
let ticks = 0
let busy = false
let activeDirs: string[] = []
let homeDir = ''

// ---- the desktop app's own session records ------------------------------------
// Each Code session of the desktop app has a small record (local_<id>.json) that
// names the transcript it writes (cliSessionId). That gives every transcript the
// app link that opens its session, and tells which ones are archived.
type DeskInfo = {
  localId: string
  cli: string
  isArchived: boolean
  mtimeMs: number
  title: string
  lastActivityAt: number
  cwd: string
}
const deskByCli = new Map<string, DeskInfo>()
// A session can leave older transcripts behind (its record names only the
// newest), so a transcript the record doesn't name is matched by its title.
const deskByTitle = new Map<string, DeskInfo>()
const titleKey = (t: string) => t.replace(/\s+/g, ' ').trim().replace(/…$/, '').slice(0, 60).toLowerCase()
const deskByFile = new Map<string, { cli: string; mtimeMs: number }>()
const DESK_HEAD = 4096

// A JSON string's raw text as the record holds it ("C:\\Hub", "caf\u00e9"), decoded.
function jsonText(raw: string): string {
  try {
    return JSON.parse(`"${raw}"`) as string
  } catch {
    return raw
  }
}

function field(text: string, key: string): string | undefined {
  const m = new RegExp(`"${key}":"([^"]*)"`).exec(text)
  return m?.[1]
}

async function scanDesktop($: EngineInterface) {
  if (!homeDir) return
  const base = `${homeDir}${sep}AppData${sep}Local${sep}Claude-Data`
  const apps = await $.fs.list(base).catch(() => [])
  for (const app of apps) {
    if (app.kind !== 'dir') continue
    const sessions = `${base}${sep}${app.name}${sep}claude-code-sessions`
    for (const a of await $.fs.list(sessions).catch(() => [])) {
      if (a.kind !== 'dir') continue
      for (const b of await $.fs.list(`${sessions}${sep}${a.name}`).catch(() => [])) {
        if (b.kind !== 'dir') continue
        const folder = `${sessions}${sep}${a.name}${sep}${b.name}`
        for (const f of await $.fs.list(folder).catch(() => [])) {
          if (f.kind !== 'file' || !f.name.startsWith('local_') || !f.name.endsWith('.json')) continue
          const path = `${folder}${sep}${f.name}`
          const known = deskByFile.get(path)
          if (known && known.mtimeMs === f.mtimeMs) continue
          const head = await $.fs.read(path, { offset: 0, length: DESK_HEAD }).catch(() => '')
          const localId = field(head, 'sessionId')
          const cli = field(head, 'cliSessionId')
          if (!localId || !cli) continue
          const isArchived = /"isArchived":true/.test(head)
          const info: DeskInfo = {
            localId,
            cli,
            isArchived,
            mtimeMs: f.mtimeMs,
            title: jsonText(field(head, 'title') ?? ''),
            lastActivityAt: Number(/"lastActivityAt":(\d+)/.exec(head)?.[1] ?? 0),
            cwd: jsonText(field(head, 'cwd') ?? ''),
          }
          deskByFile.set(path, { cli, mtimeMs: f.mtimeMs })
          deskByCli.set(cli, info)
          const deskTitle = field(head, 'title')
          if (deskTitle) {
            const k = titleKey(deskTitle)
            const had = deskByTitle.get(k)
            if (!had || had.mtimeMs < info.mtimeMs) deskByTitle.set(k, info)
          }
        }
      }
    }
  }
}

// ---- telling the person a session waits on them ---------------------------------
const prevState = new Map<string, SessionState>()
let firstScanDone = false
// Every session runs this mod and sees the same change: a shared file beside the
// mods keeps the native notification to one per session (mods-catshroomvisos.json).
let noticeFile = ''

async function noticeWaiting($: EngineInterface, v: SessionView) {
  await $.clock.sleep(Math.floor(Math.random() * 1500)) // spread the sessions out
  let seen: Record<string, number> = {}
  if (noticeFile) {
    try {
      seen = JSON.parse(String(await $.fs.read(noticeFile))) as Record<string, number>
    } catch {
      seen = {}
    }
  }
  const now = await $.clock.now()
  if (now - (seen[v.id] ?? 0) < NOTICE_GAP) return
  seen[v.id] = now
  for (const k of Object.keys(seen)) if (now - (seen[k] ?? 0) > SHOW_WINDOW) delete seen[k]
  if (noticeFile) await $.fs.write(noticeFile, JSON.stringify(seen)).catch(() => undefined)
  await $.ui.notify(`${v.title} precisa de você`, { title: 'Sessões · Catshroom' }).catch(() => undefined)
}

// ---- the CacheWarmer's records ------------------------------------------------------
// One file per session (its transcript id): the last cache renewal, pings included.
type Heater = { at: number; ttlMs: number; warm: boolean; acceptsRequests: boolean }
const warmers = new Map<string, Heater>()
// Heat requests sent from this panel, until the session's warmer answers.
// The warmer reads ~/.claude/aquecedor/pedidos/<id>.json every few seconds.
const heatAsked = new Map<string, { warm: boolean; at: number }>()
const HEAT_ASK_MS = 2 * MIN
// Invisible label of the press area over a toggle (braille blanks: not whitespace).
const TOGGLE_HIT = '⠀⠀⠀⠀'
const NO_ANSWER_MS = 15_000 // past this, offer to open the session that has not answered

async function askHeat($: EngineInterface, id: string, wantWarm: boolean) {
  if (!homeDir) return
  const now = await $.clock.now()
  const file = `${homeDir}${sep}.claude${sep}aquecedor${sep}pedidos${sep}${id}.json`
  await $.fs.write(file, `${JSON.stringify({ warm: wantWarm, at: now })}\n`).catch(() => undefined)
  heatAsked.set(id, { warm: wantWarm, at: now })
  $.ui.invalidate('ui.render')
}
const warmerSeen = new Map<string, number>()

async function scanWarmers($: EngineInterface) {
  if (!homeDir) return
  const dir = `${homeDir}${sep}.claude${sep}aquecedor`
  const present = new Set<string>()
  for (const f of await $.fs.list(dir).catch(() => [])) {
    if (f.kind !== 'file' || !f.name.endsWith('.json')) continue
    const id = f.name.slice(0, -5)
    present.add(id)
    if (warmerSeen.get(id) === f.mtimeMs) continue
    const text = await $.fs.read(`${dir}${sep}${f.name}`).catch(() => '')
    try {
      const o = JSON.parse(String(text)) as Partial<Heater>
      if (typeof o.at === 'number' && typeof o.ttlMs === 'number') {
        warmers.set(id, { at: o.at, ttlMs: o.ttlMs, warm: o.warm === true, acceptsRequests: o.acceptsRequests === true })
        warmerSeen.set(id, f.mtimeMs)
      }
    } catch {
      // half-written: read again next tick
    }
  }
  for (const id of [...warmers.keys()]) if (!present.has(id)) warmers.delete(id)
}

// ---- managing sessions (the "⋯" menu) --------------------------------------------
// The desktop app's own session tools, reached as MCP servers: the app asks the
// person to approve what needs approval (archiving another session, renaming over a
// title they set). Only the session hosting this panel can be forked: the app forks
// the session the request comes from.
let menuFor: string | null = null // transcript id whose actions are open
// The ARQUIVADAS section starts closed: it is a lookup, not the day's work.
let showArchived = false
let renaming: string | null = null // transcript id whose name field is open
const pinnedKnown = new Map<string, boolean>() // app session id -> pinned

function resultText(r: { content?: readonly unknown[] } | undefined): string {
  const blocks = (r?.content ?? []) as { type?: string; text?: string }[]
  return blocks.map(b => (b.type === 'text' ? (b.text ?? '') : '')).join(' ').trim()
}

async function sessionAction(
  $: EngineInterface,
  server: string,
  tool: string,
  args: Record<string, unknown>,
  done: string,
): Promise<boolean> {
  try {
    const r = await $.mcp.call(server, tool, args)
    if (r.isError) {
      $.ui.toast(`Não deu: ${resultText(r).slice(0, 160) || tool}`, { timeoutMs: 6000 })
      return false
    }
    $.ui.toast(done)
    return true
  } catch (error) {
    $.ui.toast(`Não deu: ${String(error).slice(0, 160)}`, { timeoutMs: 6000 })
    return false
  }
}

async function loadPinned($: EngineInterface, localId: string) {
  try {
    const r = await $.mcp.call('ccd_session_mgmt', 'get_session', { session_id: localId })
    const info = JSON.parse(resultText(r)) as { pinned?: unknown }
    pinnedKnown.set(localId, info.pinned === true)
    $.ui.invalidate('ui.render')
  } catch {
    // unknown: the menu offers "Fixar"
  }
}

async function forkHere($: EngineInterface, title: string) {
  await sessionAction(
    $,
    'ccd_session',
    'start_session',
    {
      initiation: 'user_asked',
      context: 'fork',
      title: `${title} (bifurcada)`.slice(0, 59),
      prompt:
        'Esta é uma bifurcação desta conversa, pedida no painel Sessões. Não faça nada ainda: responda numa linha que está pronta e espere a próxima mensagem.',
    },
    'Bifurcação criada: ela aparece na barra lateral.',
  )
}

// ---- opening a session -----------------------------------------------------------
// The app's claude:// link takes about a second: Windows starts a second copy of
// the app only to hand the link to the open window. That second cannot be cut
// from outside the app, so the click answers at once instead: the item shows
// "abrindo…" until the app has switched (perceived speed).
let opening: { id: string; at: number } | null = null
const OPENING_MS = 2_500

async function openLink($: EngineInterface, link: string, id: string) {
  const at = Date.now()
  opening = { id, at }
  $.ui.invalidate('ui.render')
  await $.process.run(['explorer.exe', link]).catch(() => undefined)
  $.clock.after(OPENING_MS, () => {
    if (opening?.at === at) {
      opening = null
      $.ui.invalidate('ui.render')
    }
  })
}

const isOpening = (id: string) => opening !== null && opening.id === id && Date.now() - opening.at < OPENING_MS + 2_000

let lastShownKey = ''
let lastTick = 0
const CLOCK_STEP_MS = 30_000

async function scan($: EngineInterface) {
  if (busy || !projectsDir) return
  busy = true
  try {
    const now = await $.clock.now()
    const full = ticks++ % FULL_EVERY === 0
    let dirs = activeDirs
    if (full) {
      const entries = await $.fs.list(projectsDir).catch(() => [])
      dirs = entries.filter(d => d.kind === 'dir').map(d => d.name)
    }
    if (full) await scanDesktop($)
    await scanWarmers($)
    const seen = new Set<string>()
    const nextActive = new Set<string>()
    for (const dir of dirs) {
      const base = `${projectsDir}${sep}${dir}`
      const list = await $.fs.list(base).catch(() => [])
      for (const f of list) {
        if (f.kind !== 'file' || !f.name.endsWith('.jsonl')) continue
        if (now - f.mtimeMs > SHOW_WINDOW) continue
        const path = `${base}${sep}${f.name}`
        seen.add(path)
        nextActive.add(dir)
        const old = files.get(path)
        if (old && old.size === f.size && old.mtimeMs === f.mtimeMs && old.parsed) continue
        const offset = Math.max(0, f.size - TAIL_BYTES)
        const text = await $.fs
          .read(path, { offset, length: f.size - offset })
          .catch(() => '')
        const body = offset > 0 ? text.slice(text.indexOf('\n') + 1) : text
        files.set(path, {
          size: f.size,
          mtimeMs: f.mtimeMs,
          parsed: parseTail(String(body), f.name.replace(/\.jsonl$/, ''), dir),
        })
      }
    }
    // Forget files that left the window (only trustworthy after a full scan).
    if (full) {
      for (const k of [...files.keys()]) if (!seen.has(k)) files.delete(k)
      activeDirs = [...nextActive]
    } else {
      activeDirs = [...new Set([...activeDirs, ...nextActive])]
    }

    const views: SessionView[] = []
    const liveIds = new Set<string>()
    for (const info of files.values()) if (info.parsed) liveIds.add(info.parsed.id)
    for (const info of files.values()) {
      const p = info.parsed
      if (!p || !p.lastAt || now - p.lastAt > SHOW_WINDOW) continue
      let desk = deskByCli.get(p.id)
      if (!desk) {
        const twin = deskByTitle.get(titleKey(p.title))
        // An older transcript of a session whose newest one is listed: skip it.
        if (twin && liveIds.has(twin.cli)) continue
        desk = twin
      }
      if (desk?.isArchived) continue // archived in the app: hidden there too
      const classified = classify(p, now)
      let { state, cacheUntil } = classified
      let ttlMs = p.ttlMs
      // The CacheWarmer's pings renew the cache without reaching the transcript:
      // its own record (~/.claude/aquecedor/<id>.json) gives the real expiry.
      const heater = warmers.get(p.id)
      if (heater && heater.at + heater.ttlMs > cacheUntil) {
        cacheUntil = heater.at + heater.ttlMs
        ttlMs = heater.ttlMs
        if (state === 'cold' && cacheUntil > now) state = 'warm'
      }
      views.push({
        id: p.id,
        title: p.title,
        project: p.project,
        state,
        lastAt: p.lastAt,
        cacheUntil,
        ttlMs,
        isCurrent: p.id === currentId,
        ...(heater?.warm ? { heated: true } : {}),
        ...(heater && !heater.acceptsRequests ? { warmerOld: true } : {}),
        ...(desk ? { link: `claude://claude.ai/epitaxy/${desk.localId}`, localId: desk.localId } : {}),
      })
    }
    const rank: Record<SessionState, number> = { running: 0, waiting: 1, warm: 2, cold: 3, archived: 4 }
    views.sort((a, b) =>
      rank[a.state] !== rank[b.state]
        ? rank[a.state] - rank[b.state]
        : a.state === 'warm'
          ? b.cacheUntil - a.cacheUntil
          : b.lastAt - a.lastAt,
    )
    const cold = views.filter(v => v.state === 'cold').slice(0, MAX_COLD)
    // Archived sessions come from the app's own records (their transcripts are
    // usually older than the 24 h the panel reads): the last 30 days, newest first.
    const archived: SessionView[] = [...deskByCli.values()]
      .filter(d => d.isArchived && d.lastActivityAt > 0 && now - d.lastActivityAt < ARCHIVED_WINDOW)
      .sort((a, b) => b.lastActivityAt - a.lastActivityAt)
      .map(d => ({
        id: d.cli,
        title: (d.title || d.localId.slice(6, 14)).replace(/\s+/g, ' ').trim(),
        project: d.cwd.split(/[\\/]+/).filter(Boolean).pop() ?? '',
        state: 'archived' as const,
        lastAt: d.lastActivityAt,
        cacheUntil: 0,
        ttlMs: 0,
        isCurrent: false,
        link: `claude://claude.ai/epitaxy/${d.localId}`,
        localId: d.localId,
      }))
    const shown = [...views.filter(v => v.state !== 'cold'), ...cold, ...archived]

    for (const v of views) {
      const before = prevState.get(v.id)
      if (firstScanDone && v.state === 'waiting' && before !== undefined && before !== 'waiting') {
        if (!v.isCurrent) $.ui.toast(`❗ ${v.title} precisa de você`, { timeoutMs: 8000 })
        void noticeWaiting($, v)
      }
    }
    prevState.clear()
    for (const v of views) prevState.set(v.id, v.state)
    firstScanDone = true
    // A heat request is settled once that session's warmer reports the wanted
    // state, or forgotten after a while (the session may not be running).
    for (const [id, ask] of [...heatAsked]) {
      const heater = warmers.get(id)
      if ((heater && heater.warm === ask.warm) || now - ask.at > HEAT_ASK_MS) heatAsked.delete(id)
    }

    const running = shown.filter(v => v.state === 'running').length
    const waiting = shown.filter(v => v.state === 'waiting').length
    const warm = shown.filter(v => v.state === 'warm').length
    const parts = [
      running ? `🟢 ${running} processando` : '',
      waiting ? `❗ ${waiting} aguardando` : '',
      warm ? `🟠 ${warm} quente${warm > 1 ? 's' : ''}` : '',
    ].filter(Boolean)
    $.ui.status(parts.length ? parts.join(' · ') : undefined)

    // Redraw only when something changed: a redraw costs the app a fresh drawing
    // of every SVG. The clock the countdowns read moves in 30 s steps (they show
    // minutes), the list only when its content differs.
    const shownKey = JSON.stringify(shown)
    if (shownKey !== lastShownKey) {
      lastShownKey = shownKey
      await update($, sessionsAtom, () => shown)
    }
    const tick = Math.floor(now / CLOCK_STEP_MS) * CLOCK_STEP_MS
    if (tick !== lastTick) {
      lastTick = tick
      await update($, nowAtom, () => tick)
    }
  } finally {
    busy = false
  }
}


export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const root = $.plugin.root
    const idx = root.search(/[\\/]\.claude[\\/]/)
    sep = root.includes('\\') ? '\\' : '/'
    homeDir = idx >= 0 ? root.slice(0, idx) : ''
    projectsDir = homeDir ? `${homeDir}${sep}.claude${sep}projects` : ''
    noticeFile = `${root.replace(/[\\/][^\\/]+[\\/]?$/, '')}${sep}avisos.json`
    currentId = await $.session.id().catch(() => '')
    const savedCompact = (await $.store.get('compact').catch(() => undefined)) === true
    await update($, compactAtom, () => savedCompact)
    const savedPlace = asPlace(await $.store.get('place').catch(() => undefined))
    await update($, placeAtom, () => savedPlace)

    await $.command.register({
      name: 'sessoes',
      description: 'Sessões: "faixa" (acima da caixa de mensagem), "painel", "mini" ou "fechar"',
      argumentHint: 'faixa | painel | mini | fechar',
    })
    if (savedPlace === 'painel') {
      void $.ui.open(savedCompact ? { id: PANE, title: TITLE, placement: 'widget' } : { id: PANE, title: TITLE })
    }

    $.clock.every(FAST_MS, () => scan($))
    void scan($)

    return next(e)
  })

  // A surface reads `placement` only when it first shows the pane, so switching
  // form means closing the pane and opening it again.
  on('command.run', { command: 'sessoes' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    const place: Place = arg.startsWith('fa') || arg.startsWith('b')
      ? 'faixa'
      : arg.startsWith('fe') || arg.startsWith('o')
        ? 'nenhum'
        : 'painel'
    const wantsMini = arg.startsWith('m') || arg.startsWith('pe') || arg.startsWith('w')
    await update($, placeAtom, () => place)
    await $.store.set('place', place)
    await $.ui.close({ id: PANE })
    if (place === 'faixa') {
      return { text: 'Sessões na faixa acima da caixa de mensagem. Para o painel: /sessoes painel.' }
    }
    if (place === 'nenhum') {
      return { text: 'Sessões ocultas. Para mostrar: /sessoes faixa ou /sessoes painel.' }
    }
    await update($, compactAtom, () => wantsMini)
    await $.store.set('compact', wantsMini)
    const opened = await $.ui.open(
      wantsMini ? { id: PANE, title: TITLE, placement: 'widget' } : { id: PANE, title: TITLE },
    )
    if (!opened.isPlaced) return { text: `O painel não abriu: ${opened.reason}` }
    return {
      text: wantsMini
        ? 'Painel de sessões no modo mini. Para ver tudo: /sessoes painel. Para a faixa: /sessoes faixa.'
        : 'Painel de sessões completo. Para o modo mini: /sessoes mini. Para a faixa: /sessoes faixa.',
    }
  })

  // While Sessões shows (pane or band), the CacheWarmer's own row above the prompt
  // (expiry time + "aquecer" switch) repeats what the panel already has: hide it.
  // With /sessoes fechar it comes back.
  on('ui.render', { component: 'AbovePromptList' }, async ($, e, next) => {
    if ((await read($, placeAtom)) === 'nenhum') return next(e)
    const rows = e.props.rows.filter(row => !row.plugin.startsWith('CacheWarmer'))
    return next({ ...e, props: { ...e.props, rows } })
  })

  // ---- the band above the message box: a compact, horizontal glance ----
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || (await read($, placeAtom)) !== 'faixa') return next(e)
    const els = $.ui.resolve(e)
    const { Box, Text, Button } = els
    const Svg = e.surface !== 'terminal' && 'Svg' in els ? els.Svg : undefined
    const flame = () => (Svg ? <Svg source={synced(FLAME_SVG)} alt="aquecendo" width={12} height={14} /> : <Text>🔥</Text>)
    const ring = () => (Svg ? <Svg source={synced(RING_SVG)} alt="processando" width={14} height={14} /> : <Text color={C.green}>●</Text>)
    const askIcon = () => (Svg ? <Svg source={synced(ASK_SVG)} alt="precisa de você" width={18} height={18} /> : <Text color={C.ask} bold>?</Text>)
    const list = await read($, sessionsAtom)
    const now = (await read($, nowAtom)) || Date.now()
    const open = (link: string, id: string) => openLink($, link, id)
    const short = (t: string, n: number) => ([...t].length > n ? `${[...t].slice(0, n - 1).join('')}…` : t)
    // The dashed frame under the active session's row (desktop, mobile, editor).
    const outline = () =>
      Svg ? (
        <Box position="absolute" top={0} left={0} right={0} bottom={0}>
          <Svg source={OUTLINE_SVG} alt="contorno da sessão atual" />
        </Box>
      ) : null
    const here = (v: SessionView, el: RenderChildren) =>
      !v.isCurrent ? (
        el
      ) : Svg ? (
        <Box position="relative" backgroundColor={HERE_TINT} padding={1}>
          {outline()}
          <Box position="relative" flexDirection="row" gap={1} alignItems="center">
            {el}
          </Box>
        </Box>
      ) : (
        <Box flexDirection="row" gap={1} alignItems="center" backgroundColor={HERE_TINT} borderStyle="dashed" borderColor={HERE_LINE}>
          {el}
        </Box>
      )
    const pin = () => (Svg ? <Svg source={PIN_SVG} alt="sessão atual" width={12} height={14} /> : <Text color={HERE_LINE}>📍</Text>)
    const chip = (v: SessionView, children: RenderChildren) =>
      v.link && !v.isCurrent ? (
        <Button key={`faixa-${v.id}`} plain onPress={() => open(v.link ?? '', v.id)}>
          <Text>
            {children}
            {isOpening(v.id) ? <Text dimColor> ↗ abrindo…</Text> : null}
          </Text>
        </Button>
      ) : v.isCurrent ? (
        <Box flexDirection="row" gap={1} alignItems="center">
          <Text>{children}</Text>
          {pin()}
        </Box>
      ) : (
        <Text>{children}</Text>
      )
    // A running session's title, with the light sweeping across it; the press is an
    // invisible Button over the drawing (a Button holds text only).
    const shimmerTitle = (v: SessionView, text: string, key: string, kind: ShimmerKind = 'sweep') => {
      const pressable = Boolean(v.link) && !v.isCurrent
      const plainColor = kind === 'heat' ? C.orange : C.green
      if (!Svg) return chip(v, [<Text color={plainColor}>{text}</Text>])
      const s = shimmerSvg(text, kind)
      return (
        <Box flexDirection="row" gap={1} alignItems="center">
          <Box position="relative">
            <Svg source={synced(s.source)} alt={s.text} width={s.width} height={18} />
            {pressable ? (
              <Box position="absolute" top={0} left={0}>
                <Button key={key} plain onPress={() => open(v.link ?? '', v.id)}>
                  {pressArea(s.text)}
                </Button>
              </Box>
            ) : null}
          </Box>
          {v.isCurrent ? pin() : null}
          {isOpening(v.id) ? <Text dimColor>↗ abrindo…</Text> : null}
        </Box>
      )
    }
    const running = list.filter(v => v.state === 'running')
    const waiting = list.filter(v => v.state === 'waiting')
    const warm = list.filter(v => v.state === 'warm').sort((a, b) => a.cacheUntil - b.cacheUntil)
    const warmColor = coolingColor

    return (
      <Box flexDirection="row" flexWrap="wrap" columnGap={2} alignItems="center">
        <Button key="faixa-nova-sessao" variant="primary" onPress={() => open(NEW_SESSION_LINK, 'nova-sessao')}>
          {isOpening('nova-sessao') ? '＋ abrindo…' : '＋ Nova sessão'}
        </Button>
        <Button key="faixa-precisa-de-voce" dimColor={waiting.length === 0} onPress={() => open(NEEDS_INPUT_LINK, 'precisa')}>
          {waiting.length ? `⚑ Precisa de você (${waiting.length})` : '⚑ Precisa de você'}
        </Button>
        {running.slice(0, 3).map(v =>
          here(
            v,
            <Box flexDirection="row" gap={1} alignItems="center">
              {ring()}
              {shimmerTitle(v, short(v.title, 28), `faixa-${v.id}`)}
            </Box>,
          ),
        )}
        {waiting.slice(0, 2).map(v =>
          here(
            v,
            <Box flexDirection="row" gap={1} alignItems="center">
              {askIcon()}
              {chip(v, [<Text color={C.ask}>{short(v.title, 24)}</Text>])}
            </Box>,
          ),
        )}
        {warm.slice(0, 4).map(v => {
          const rest = v.cacheUntil - now
          return here(
            v,
            <Box flexDirection="row" gap={1} alignItems="center">
              {v.heated ? flame() : null}
              {v.heated ? (
                <Box flexDirection="row" gap={1} alignItems="center">
                  <Text color={warmColor(rest)}>{left(rest)}</Text>
                  {shimmerTitle(v, short(v.title, 22), `faixa-${v.id}`, 'heat')}
                </Box>
              ) : (
                chip(v, [<Text color={warmColor(rest)}>{`● ${left(rest)} `}</Text>, <Text>{short(v.title, 22)}</Text>])
              )}
            </Box>,
          )
        })}
        {running.length + waiting.length + warm.length === 0 && <Text dimColor>nenhuma sessão ativa</Text>}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const { Box, Text, Button, Input } = els
    // Vector drawings on the desktop, mobile and editor; the terminal has none
    // (it draws an Svg as an empty box), so it gets the emoji instead.
    const Svg = e.surface !== 'terminal' && 'Svg' in els ? els.Svg : undefined
    const flame = () => (Svg ? <Svg source={synced(FLAME_SVG)} alt="aquecendo" width={12} height={14} /> : <Text>🔥</Text>)
    const ring = () => (Svg ? <Svg source={synced(RING_SVG)} alt="processando" width={14} height={14} /> : <Text color={C.green}>●</Text>)
    const askIcon = () => (Svg ? <Svg source={synced(ASK_SVG)} alt="precisa de você" width={18} height={18} /> : <Text color={C.ask} bold>?</Text>)
    // The dashed frame under the active session's row (desktop, mobile, editor).
    const outline = () =>
      Svg ? (
        <Box position="absolute" top={0} left={0} right={0} bottom={0}>
          <Svg source={OUTLINE_SVG} alt="contorno da sessão atual" />
        </Box>
      ) : null
    const here = (v: SessionView, el: RenderChildren) =>
      !v.isCurrent ? (
        el
      ) : Svg ? (
        <Box position="relative" backgroundColor={HERE_TINT} padding={1}>
          {outline()}
          <Box position="relative" flexDirection="row" gap={1} alignItems="center">
            {el}
          </Box>
        </Box>
      ) : (
        <Box flexDirection="row" gap={1} alignItems="center" backgroundColor={HERE_TINT} borderStyle="dashed" borderColor={HERE_LINE}>
          {el}
        </Box>
      )
    const pin = () => (Svg ? <Svg source={PIN_SVG} alt="sessão atual" width={12} height={14} /> : <Text color={HERE_LINE}>📍</Text>)
    const list = await read($, sessionsAtom)

    // A click on a session's title opens that session in the desktop app, by its
    // own claude:// link (Windows hands the link to the app).
    const openSession = (link: string, id = link) => openLink($, link, id)
    // The Code tab's own start screen, where a new session begins: the app's
    // claude:// link to /epitaxy with no session id.
    const waitingCount = list.filter(v => v.state === 'waiting').length
    const newSession = (
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        <Button key="nova-sessao" variant="primary" onPress={() => openSession(NEW_SESSION_LINK, 'nova-sessao')}>
          {isOpening('nova-sessao') ? '＋ abrindo…' : '＋ Nova sessão'}
        </Button>
        <Button key="precisa-de-voce" dimColor={waitingCount === 0} onPress={() => openSession(NEEDS_INPUT_LINK, 'precisa')}>
          {waitingCount ? `⚑ Precisa de você (${waitingCount})` : '⚑ Precisa de você'}
        </Button>
      </Box>
    )

    const title = (v: SessionView, props: TextProps, children: RenderChildren) =>
      v.link && !v.isCurrent ? (
        <Button key={`abrir-${v.id}`} plain onPress={() => openSession(v.link ?? '', v.id)}>
          <Text {...props}>
            {children}
            {isOpening(v.id) ? <Text dimColor> ↗ abrindo…</Text> : null}
          </Text>
        </Button>
      ) : v.isCurrent ? (
        <Box flexDirection="row" gap={1} alignItems="center">
          <Text {...props}>{children}</Text>
          {pin()}
        </Box>
      ) : (
        <Text {...props}>{children}</Text>
      )
    const now = (await read($, nowAtom)) || Date.now()

    // A running session's title, with the light sweeping across it; the press is an
    // invisible Button over the drawing (a Button holds text only).
    const shimmerTitle = (v: SessionView, text: string, tag = '', kind: ShimmerKind = 'sweep') => {
      const pressable = Boolean(v.link) && !v.isCurrent
      const plainColor = kind === 'heat' ? C.orange : C.green
      if (!Svg) return title(v, { color: plainColor, wrap: 'truncate-end' }, [text, <Text dimColor>{tag}</Text>])
      const s = shimmerSvg(text, kind)
      return (
        <Box flexDirection="row" gap={1} alignItems="center">
          <Box position="relative">
            <Svg source={synced(s.source)} alt={s.text} width={s.width} height={18} />
            {pressable ? (
              <Box position="absolute" top={0} left={0}>
                <Button key={`abrir-${v.id}`} plain onPress={() => openSession(v.link ?? '', v.id)}>
                  {pressArea(s.text)}
                </Button>
              </Box>
            ) : null}
          </Box>
          {v.isCurrent ? pin() : null}
          {tag ? <Text dimColor>{tag.trim()}</Text> : null}
          {isOpening(v.id) ? <Text dimColor>↗ abrindo…</Text> : null}
        </Box>
      )
    }


    const row = (v: SessionView) => {
      const tag = '' // the active session is marked by its tint and bar, not a word
      if (v.state === 'running') {
        return (
          <Box flexDirection="row" gap={1} borderStyle="round" borderColor={C.green} paddingX={1} alignItems="center">
            {ring()}
            <Box flexDirection="column" flexGrow={1}>
              {shimmerTitle(v, v.title, tag)}
              <Text color={C.green} size="caption">
                processando
                <Text dimColor>{`  ${v.project}`}</Text>
              </Text>
            </Box>
          </Box>
        )
      }
      if (v.state === 'waiting') {
        return (
          <Box flexDirection="row" gap={1} borderStyle="round" borderColor={C.ask} paddingX={1} alignItems="center">
            {askIcon()}
            <Box flexDirection="column" flexGrow={1}>
              {title(v, { color: C.ask, wrap: 'truncate-end' }, [v.title, <Text dimColor>{tag}</Text>])}
              <Text color={C.ask} size="caption">
                precisa de você
                <Text dimColor>{`  ${v.project}`}</Text>
              </Text>
            </Box>
          </Box>
        )
      }
      if (v.state === 'warm') {
        const rest = v.cacheUntil - now
        const frac = rest / v.ttlMs
        const color = coolingColor(rest)
        return (
          <Box flexDirection="row" gap={1} paddingX={1} alignItems="center">
            {v.heated ? (
              flame()
            ) : (
              <Text color={color} bold>
                ●
              </Text>
            )}
            <Box flexDirection="column" flexGrow={1}>
              {v.heated ? shimmerTitle(v, v.title, tag, 'heat') : title(v, { wrap: 'truncate-end' }, [v.title, <Text dimColor>{tag}</Text>])}
              <Text size="caption">
                <Text color={color} mono>
                  {bar(frac)}
                </Text>
                <Text color={color}>{` ${left(rest)}${v.heated ? ' · aquecendo' : ''}`}</Text>
                <Text dimColor>{`  ${v.project}`}</Text>
              </Text>
            </Box>
          </Box>
        )
      }
      const idle = now - v.lastAt
      const tier = coldTier(idle)
      return (
        <Box flexDirection="row" gap={1} paddingX={1} alignItems="center">
          {Svg ? <Svg source={iceSvg(tier)} alt={COLD_PHRASE[tier]} width={18} height={18} /> : <Text color={C.ice}>❄</Text>}
          <Box flexDirection="column" flexGrow={1}>
            {title(v, { color: C.frost, wrap: 'truncate-end' }, `${v.title}${tag}`)}
            <Text size="caption">
              <Text color={C.ice}>{COLD_PHRASE[tier]}</Text>
              <Text dimColor>{` · ${idleShort(idle)}  ${v.project}`}</Text>
            </Text>
          </Box>
        </Box>
      )
    }

    // The warmer toggle of each session: no words, the flame lives on its knob.
    // It asks that session's CacheWarmer through a file. The drawing is an SVG and
    // the press an invisible plain Button laid over it (a Button holds text only).
    const heatButton = (v: SessionView) => {
      const asked = heatAsked.get(v.id)
      const waiting = asked !== undefined && asked.warm !== (v.heated === true)
      const noAnswer = waiting && now - asked.at > NO_ANSWER_MS && Boolean(v.link) && !v.isCurrent
      const state: ToggleState = v.warmerOld ? 'old' : waiting ? 'pending' : v.heated ? 'on' : 'off'
      const alt = v.warmerOld
        ? 'aquecedor desatualizado'
        : noAnswer
          ? 'sem resposta: abrir a sessão'
          : waiting
            ? 'pedindo à sessão'
            : v.heated
              ? 'aquecedor ligado: desligar'
              : v.state === 'cold'
                ? 'reaquecer (recria o cache)'
                : 'aquecer'
      const press = () => {
        // A warmer from before 0.6.0 cannot read requests: say how to update it.
        if (v.warmerOld) {
          $.ui.toast('Para usar pelo painel, rode /reload-plugins nessa sessão.', { timeoutMs: 6000 })
          return undefined
        }
        // No answer yet: the session may be paused; opening it wakes it up.
        if (noAnswer && v.link) return openSession(v.link, v.id)
        return askHeat($, v.id, !v.heated)
      }
      if (!Svg) {
        const label = state === 'on' ? '[🔥 on ]' : state === 'pending' ? '[ ⏳  ]' : '[ off ]'
        return (
          <Button key={`aquecer-${v.id}`} plain dimColor={state !== 'on'} onPress={press}>
            {label}
          </Button>
        )
      }
      return (
        <Box position="relative">
          <Svg source={synced(toggleSvg(state))} alt={alt} width={34} height={20} />
          <Box position="absolute" top={0} left={0}>
            <Button key={`aquecer-${v.id}`} plain onPress={press}>
              {TOGGLE_HIT}
            </Button>
          </Box>
        </Box>
      )
    }

    // The "⋯" menu: opens instantly (no animation: a utility used many times a day).
    const toggleMenu = (v: SessionView) => {
      menuFor = menuFor === v.id ? null : v.id
      renaming = null
      if (menuFor && v.localId && !pinnedKnown.has(v.localId)) void loadPinned($, v.localId)
      $.ui.invalidate('ui.render')
    }
    const closeMenu = () => {
      menuFor = null
      renaming = null
      $.ui.invalidate('ui.render')
    }
    const actions = (v: SessionView) => {
      const id = v.localId
      if (!id && !v.isCurrent) {
        return (
          <Box paddingX={1}>
            <Text dimColor>Esta conversa não é uma sessão do app: não dá para gerenciá-la daqui.</Text>
          </Box>
        )
      }
      const target = v.isCurrent ? 'self' : (id ?? '')
      if (renaming === v.id) {
        return (
          <Box flexDirection="row" gap={1} alignItems="center" paddingX={1}>
            <Input
              key={`nome-${v.id}`}
              label="Novo nome"
              value={v.title}
              submitLabel="Salvar"
              autoFocus
              onSubmit={async name => {
                const title = name.trim()
                if (!title) return
                const ok = await sessionAction($, 'ccd_session_mgmt', 'set_session_title', { session_id: target, title }, 'Sessão renomeada.')
                if (ok) closeMenu()
              }}
            />
            <Button key={`cancelar-${v.id}`} plain dimColor onPress={closeMenu}>
              Cancelar
            </Button>
          </Box>
        )
      }
      const pinned = id ? pinnedKnown.get(id) === true : false
      return (
        <Box flexDirection="row" flexWrap="wrap" columnGap={2} paddingX={1}>
          {v.link && !v.isCurrent ? (
            <Button key={`acao-abrir-${v.id}`} plain onPress={() => openSession(v.link ?? '', v.id)}>
              Abrir
            </Button>
          ) : null}
          <Button
            key={`acao-renomear-${v.id}`}
            plain
            onPress={() => {
              renaming = v.id
              $.ui.invalidate('ui.render')
            }}
          >
            Renomear
          </Button>
          <Button
            key={`acao-fixar-${v.id}`}
            plain
            onPress={async () => {
              const ok = await sessionAction($, 'ccd_sidebar', 'set_pinned', { session_id: target, pinned: !pinned }, pinned ? 'Sessão desafixada.' : 'Sessão fixada.')
              if (ok && id) pinnedKnown.set(id, !pinned)
              $.ui.invalidate('ui.render')
            }}
          >
            {pinned ? 'Desafixar' : 'Fixar'}
          </Button>
          <Button
            key={`acao-naolida-${v.id}`}
            plain
            onPress={() => sessionAction($, 'ccd_sidebar', 'set_unread', { session_id: target, unread: true }, 'Marcada como não lida.')}
          >
            Marcar como não lida
          </Button>
          {v.state === 'running' && !v.isCurrent ? (
            <Button
              key={`acao-parar-${v.id}`}
              plain
              onPress={() => sessionAction($, 'ccd_session_mgmt', 'stop_session', { session_id: target }, 'Turno interrompido.')}
            >
              Parar
            </Button>
          ) : null}
          {v.isCurrent ? (
            <Button key={`acao-bifurcar-${v.id}`} plain onPress={() => forkHere($, v.title)}>
              Bifurcar
            </Button>
          ) : null}
          {!v.isCurrent ? (
            <Button
              key={`acao-arquivar-${v.id}`}
              plain
              onPress={async () => {
                const ok = await sessionAction($, 'ccd_session_mgmt', 'archive_session', { session_id: target, reason: 'Arquivada pelo painel Sessões' }, 'Sessão arquivada.')
                if (ok) closeMenu()
              }}
            >
              Arquivar
            </Button>
          ) : null}
        </Box>
      )
    }

    const section = (label: string, color: string, items: SessionView[]) =>
      items.length === 0 ? null : (
        <Box flexDirection="column" gap={1}>
          <Text color={color} bold size="footnote">
            {`${label} · ${items.length}`}
          </Text>
          {items.map(v => (
            <Box flexDirection="column" gap={1}>
              {here(
                v,
                <Box flexDirection="row" alignItems="center" gap={1} flexGrow={1}>
                  <Box flexGrow={1} flexShrink={1}>
                    {row(v)}
                  </Box>
                  {heatButton(v)}
                  <Button key={`menu-${v.id}`} plain dimColor={menuFor !== v.id} onPress={() => toggleMenu(v)}>
                    ⋯
                  </Button>
                </Box>,
              )}
              {menuFor === v.id ? actions(v) : null}
            </Box>
          ))}
        </Box>
      )

    const by = (s: SessionState) => list.filter(v => v.state === s)

    // ARQUIVADAS: closed by default; open, the newest few with Desarquivar.
    const archivedSection = (items: SessionView[]) => {
      if (items.length === 0) return null
      return (
        <Box flexDirection="column" gap={1}>
          <Button
            key="arquivadas"
            plain
            dimColor
            onPress={() => {
              showArchived = !showArchived
              $.ui.invalidate('ui.render')
            }}
          >
            {`${showArchived ? '▾' : '▸'} ARQUIVADAS · ${items.length}`}
          </Button>
          {showArchived
            ? items.slice(0, MAX_ARCHIVED).map(v => (
                <Box flexDirection="row" gap={1} paddingX={1} alignItems="center">
                  {Svg ? <Svg source={BOX_SVG} alt="arquivada" width={18} height={18} /> : <Text dimColor>▣</Text>}
                  <Box flexDirection="column" flexGrow={1} flexShrink={1}>
                    {title(v, { dimColor: true, wrap: 'truncate-end' }, v.title)}
                    <Text dimColor size="caption">{`arquivada · ${sinceShort(now - v.lastAt)}${v.project ? `  ${v.project}` : ''}`}</Text>
                  </Box>
                  <Button
                    key={`desarquivar-${v.id}`}
                    plain
                    dimColor
                    onPress={() => sessionAction($, 'ccd_session_mgmt', 'unarchive_session', { session_id: v.localId ?? '' }, 'Sessão desarquivada.')}
                  >
                    Desarquivar
                  </Button>
                </Box>
              ))
            : null}
          {showArchived && items.length > MAX_ARCHIVED ? (
            <Text dimColor size="caption">{`  e mais ${items.length - MAX_ARCHIVED} na barra lateral do app`}</Text>
          ) : null}
        </Box>
      )
    }

    // ---- widget: the small, minimized form — a glance, no clicks needed ----
    const compact = await read($, compactAtom)
    if (e.props.placement === 'widget' || compact) {
      const short = (t: string, n = 26) => ([...t].length > n ? `${[...t].slice(0, n - 1).join('')}…` : t)
      const running = by('running')
      const waiting = by('waiting')
      // Warm sessions closest to going cold first: those are the ones to resume.
      const warm = [...by('warm')].sort((a, b) => a.cacheUntil - b.cacheUntil)
      const warmColor = coolingColor
      const counts = [
        running.length ? (
          <Box flexDirection="row" gap={1} alignItems="center">
            {ring()}
            <Text color={C.green} bold>
              {String(running.length)}
            </Text>
          </Box>
        ) : null,
        waiting.length ? <Text color={C.ask} bold>{`? ${waiting.length}`}</Text> : null,
        warm.length ? <Text color={C.orange} bold>{`● ${warm.length}`}</Text> : null,
      ].filter(Boolean)

      return (
        <Box flexDirection="column" paddingX={1} gap={1}>
          {newSession}
          {counts.length === 0 ? (
            <Text dimColor>○ nenhuma sessão ativa</Text>
          ) : (
            <Box flexDirection="row" gap={2}>
              {counts}
            </Box>
          )}
          {running.slice(0, 3).map(v =>
            here(
              v,
              <Box flexDirection="row" gap={1} alignItems="center">
                {ring()}
                {shimmerTitle(v, short(v.title))}
              </Box>,
            ),
          )}
          {waiting.slice(0, 2).map(v =>
            here(
              v,
              <Box flexDirection="row" gap={1} alignItems="center">
                {askIcon()}
                {title(v, { color: C.ask, wrap: 'truncate-end' }, short(v.title))}
              </Box>,
            ),
          )}
          {warm.slice(0, 2).map(v => {
            const rest = v.cacheUntil - now
            return here(
              v,
              <Box flexDirection="row" gap={1} alignItems="center">
                {v.heated ? flame() : null}
                {v.heated ? (
                  <Box flexDirection="row" gap={1} alignItems="center">
                    <Text color={warmColor(rest)}>{left(rest).padEnd(6)}</Text>
                    {shimmerTitle(v, short(v.title, 22), '', 'heat')}
                  </Box>
                ) : (
                  title(v, { wrap: 'truncate-end' }, [
                    <Text color={warmColor(rest)}>{`● ${left(rest).padEnd(6)} `}</Text>,
                    <Text>{short(v.title, 22)}</Text>,
                  ])
                )}
              </Box>,
            )
          })}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1} paddingX={1}>
        {newSession}
        {list.length === 0 && <Text dimColor>Procurando sessões…</Text>}
        {section('PROCESSANDO', C.green, by('running'))}
        {section('AGUARDANDO VOCÊ', C.ask, by('waiting'))}
        {section('CACHE QUENTE', C.orange, by('warm'))}
        {section('FRIAS (últimas 24 h)', C.grey, by('cold'))}
        {archivedSection(by('archived'))}
      </Box>
    )
  })
}
