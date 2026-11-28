import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

// Última chamada ao modelo (principal ou ping); fica no estado da sessão e sobrevive a recarregamentos do mod.
const at = atom({ plugin: 'CacheWarmer', key: 'at' } as const, 0)
const warm = atom({ plugin: 'CacheWarmer', key: 'warm' } as const, false)
const pings = atom({ plugin: 'CacheWarmer', key: 'pings' } as const, 0)

const PING = 'Reply with the single word: warm'
const CHECK_MS = 30 * 1000
const IDLE_LIMIT_MS = 3 * 60 * 60 * 1000
const MAX_FAILURES = 3

let ttlMs = 60 * 60 * 1000
let pingAfterMs = 50 * 60 * 1000
let isBusy = false
let isPinging = false
let failures = 0
let retryAt = 0
let generation = 0
let lastCheckAt = 0
// A turn that never reports its end would leave isBusy stuck and stop every ping:
// with no model request for this long, the session is taken as idle again.
const BUSY_STALE_MS = 15 * 60 * 1000
const REQUEST_MS = 3 * 1000

// One small file per session, read by the "Sessões" panel (sessoes-visuais):
// ~/.claude/aquecedor/<session id>.json with the last cache renewal, pings included,
// which never reach the transcript the panel reads.
let stateFile = ''

async function publish($: EngineInterface) {
  if (!stateFile) return
  const body = {
    at: await read($, at),
    warm: await read($, warm),
    pings: await read($, pings),
    ttlMs,
    updatedAt: await $.clock.now(),
    // Tells the panel this version reads requests from pedidos/ (0.6.0 on).
    acceptsRequests: true,
  }
  await $.fs.write(stateFile, `${JSON.stringify(body)}\n`).catch(() => undefined)
}

// The panel in another session asks through ~/.claude/aquecedor/pedidos/<id>.json:
// { warm, at }. Read every few seconds, applied once, then marked done.
let requestFile = ''
// A request from the panel is the person's explicit choice: the first ping may
// rewrite an expired cache (and an idle session past 3h) without turning off.
let allowRewriteOnce = false

async function checkRequest($: EngineInterface) {
  if (!requestFile) return
  const text = String(await $.fs.read(requestFile).catch(() => ''))
  if (!text.trim()) return
  let req: { warm?: unknown; done?: unknown }
  try {
    req = JSON.parse(text) as { warm?: unknown; done?: unknown }
  } catch {
    return // half-written: next tick
  }
  if (req.done === true || typeof req.warm !== 'boolean') return
  await $.fs.write(requestFile, `${JSON.stringify({ ...req, done: true })}\n`).catch(() => undefined)
  allowRewriteOnce = req.warm
  await toggle($, req.warm)
  $.ui.toast(req.warm ? 'Aquecedor ligado pelo painel Sessões.' : 'Aquecedor desligado pelo painel Sessões.')
}

const two = (n: number) => String(n).padStart(2, '0')
const clock = (ms: number) => `${two(new Date(ms).getHours())}:${two(new Date(ms).getMinutes())}`

// O ping é um fork sem ferramentas sobre o transcrito da sessão: o prefixo vem do cache e o renova.
async function check($: EngineInterface) {
  lastCheckAt = await $.clock.now()

  const last = await read($, at)
  const now = lastCheckAt

  if (isBusy && last !== 0 && now - last > BUSY_STALE_MS) {
    isBusy = false
  }

  if (!(await read($, warm)) || isBusy || isPinging) {
    return
  }

  if (last === 0 || now < retryAt) {
    return
  }

  if (now - last > IDLE_LIMIT_MS && !allowRewriteOnce) {
    await update($, warm, () => false)
    await publish($)
    $.ui.toast('Aquecedor desligado: sessão parada há mais de 3h.')

    return
  }

  if (now - last < pingAfterMs) {
    return
  }

  isPinging = true

  try {
    const r = await $.model.fork({ prompt: PING })
    const done = await $.clock.now()

    if (r.isAnswered) {
      const u = r.usage
      const read_ = u.cache_read_input_tokens ?? 0
      const wrote = u.cache_creation_input_tokens ?? 0
      failures = 0
      await update($, at, () => done)
      await update($, pings, n => n + 1)
      await publish($)
      const wasAsked = allowRewriteOnce
      allowRewriteOnce = false

      if (wrote > read_ * 0.1) {
        if (wasAsked) {
          $.ui.toast('Cache recriado a pedido do painel; o aquecedor segue ligado.')
        } else {
          await update($, warm, () => false)
          await publish($)
          $.ui.toast('O cache já tinha expirado (o ping o reescreveu). Aquecedor desligado.')
        }
      }
    } else if (r.reason === 'nothing-to-fork') {
    } else {
      failures += 1
      retryAt = done + 60 * 1000 * 2 ** (failures - 1)

      if (failures >= MAX_FAILURES) {
        await update($, warm, () => false)
        await publish($)
        $.ui.toast('Aquecedor desligado: o ping falhou 3 vezes seguidas.')
      }
    }
  } finally {
    isPinging = false
  }
}

// Relógio que se reagenda a cada ciclo; se um falhar, o seguinte nasce de qualquer evento (ensureLoop).
function startLoop($: EngineInterface) {
  const mine = ++generation

  const tick = () =>
    $.clock.after(CHECK_MS, async () => {
      if (mine !== generation) {
        return
      }

      try {
        await check($)
      } catch {
        // o próximo ciclo tenta de novo
      }

      tick()
    })

  tick()
}

async function ensureLoop($: EngineInterface) {
  if ((await $.clock.now()) - lastCheckAt > CHECK_MS * 3) {
    startLoop($)
  }
}

async function toggle($: EngineInterface, on?: boolean) {
  const next = on ?? !(await read($, warm))
  failures = 0
  retryAt = 0
  await update($, warm, () => next)
  await publish($)
  await ensureLoop($)

  return next
}

export const register: Register = (on, options) => {
  ttlMs = (Number(options.ttlMinutos) || 60) * 60 * 1000
  pingAfterMs = Math.round((ttlMs * 5) / 6)

  on('session.start', async ($, e, next) => {
    const root = $.plugin.root
    const idx = root.search(/[\\/]\.claude[\\/]/)
    const sep = root.includes('\\') ? '\\' : '/'
    const id = await $.session.id().catch(() => '')
    stateFile = idx >= 0 && id ? `${root.slice(0, idx)}${sep}.claude${sep}aquecedor${sep}${id}.json` : ''
    requestFile = idx >= 0 && id ? `${root.slice(0, idx)}${sep}.claude${sep}aquecedor${sep}pedidos${sep}${id}.json` : ''
    await publish($)
    $.clock.every(REQUEST_MS, () => checkRequest($))
    await $.command.register({
      name: 'aquecer',
      description: 'Aquecedor de cache: /aquecer [on|off|status|a cada N]',
    })
    startLoop($)

    return next(e)
  })

  on('command.run', { command: 'aquecer' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    const every = /^a cada (\d{1,2})$/.exec(arg)

    if (every) {
      pingAfterMs = Math.min(59, Math.max(1, Number(every[1]))) * 60 * 1000
      await toggle($, true)

      return { text: `Aquecedor ligado: ping a cada ${every[1]} min sem atividade.` }
    }

    if (arg === 'status') {
      const n = await read($, pings)

      return { text: `Aquecedor ${(await read($, warm)) ? 'ligado' : 'desligado'}; pings: ${n}; ping após ${Math.round(pingAfterMs / 60000)} min parado.` }
    }

    const state = await toggle($, arg === 'on' ? true : arg === 'off' ? false : undefined)

    return { text: state ? `Aquecedor ligado (ping após ${Math.round(pingAfterMs / 60000)} min sem atividade; desliga sozinho após 3h parado).` : 'Aquecedor desligado.' }
  })

  on('prompt.submit', async ($, e, next) => {
    isBusy = true
    await ensureLoop($)

    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    isBusy = false

    return next(e)
  })

  // Cada pedido ao modelo renova o cache: marca o fim do stream.
  on('turn.step', async function* ($, e, next) {
    await ensureLoop($)
    const result = yield* next(e)
    const now = await $.clock.now()
    await update($, at, () => now)
    await publish($)

    return result
  })

  // Faixa acima do prompt: hora de expiração do cache + interruptor do aquecedor.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const last = await read($, at)

    if (last === 0) {
      return next(e)
    }

    const isWarm = await read($, warm)
    const { Box, Button, Text } = $.ui.resolve(e)

    return (
      <Box>
        <Text dimColor>{clock(last + ttlMs)} </Text>
        <Button
          key="warm"
          label={isWarm ? '🔥 aquecer: on' : '○ aquecer: off'}
          onPress={() => toggle($)}
        />
      </Box>
    )
  })
}
