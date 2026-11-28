import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'sessoes-visuais',
  component: 'Pane',
  requestId: 'sessoes',
  props: {
    title: 'Sessões',
    isFocused: false,
    bodyColumns: 50,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const NOW = 1_800_000_000_000
const MIN = 60_000

const base = { project: 'Catshroom Videos', ttlMs: 60 * MIN, isCurrent: false }
const SESSIONS = [
  { ...base, id: 'a', title: 'Enfeite de Natal', state: 'running', lastAt: NOW, cacheUntil: NOW + 60 * MIN },
  { ...base, id: 'b', title: 'Pergunta pendente', state: 'waiting', lastAt: NOW, cacheUntil: NOW + 50 * MIN },
  { ...base, id: 'c', title: 'Suporte WiFi', state: 'warm', lastAt: NOW - 18 * MIN, cacheUntil: NOW + 42 * MIN },
  { ...base, id: 'd', title: 'Orçamento antigo', state: 'cold', lastAt: NOW - 3 * 60 * MIN, cacheUntil: NOW - 2 * 60 * MIN },
]

test('empty pane says it is looking', async ($) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /Procurando/ }))?.text).toBe('Procurando sessões…')
  await ui.unmount()
})

test('each state draws on every surface', async ($, on) => {
  const seeded: Record<string, unknown> = {
    sessions: { shape: 'sessions-1', value: SESSIONS },
    now: NOW,
  }
  on('state.get', (_, e) => ({ value: { value: seeded[(e as { key: string }).key], version: 1 } }) as never)

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /PROCESSANDO · 1/ }))?.text).toBe('PROCESSANDO · 1')
    expect((await ui.find({ type: 'Text', text: /processando/ }))?.text).toContain('Catshroom Videos')
    expect(JSON.stringify(await ui.drawn())).toContain('Enfeite de Natal')
    expect((await ui.find({ type: 'Text', text: /precisa de você/ }))).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /42 min/ }))?.text).toContain('▰')
    expect((await ui.find({ type: 'Text', text: /gelada/ }))?.text).toContain('3 h')
    await ui.unmount()
  }
})

test('the widget is a compact glance', async ($, on) => {
  const seeded: Record<string, unknown> = {
    sessions: { shape: 'sessions-1', value: SESSIONS },
    now: NOW,
  }
  on('state.get', (_, e) => ({ value: { value: seeded[(e as { key: string }).key], version: 1 } }) as never)

  for (const surface of ['desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface, props: { ...PANE.props, placement: 'widget', anchoredEdges: ['bottom', 'right'] } })
    expect(JSON.stringify(await ui.drawn())).toContain('Enfeite de Natal')
    expect((await ui.find({ type: 'Text', text: /^Pergunta pendente/ }))).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /42 min/ }))?.text).toContain('Suporte WiFi')
    // The widget leaves the cold sessions and the section headings out.
    expect(await ui.find({ type: 'Text', text: /fria/ })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: /PROCESSANDO/ })).toBeFalsy()
    await ui.unmount()
  }
})

test('an empty widget says so', async ($) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop', props: { ...PANE.props, placement: 'widget', anchoredEdges: [] } })
  expect((await ui.find({ type: 'Text', text: /nenhuma/ }))?.text).toBe('○ nenhuma sessão ativa')
  await ui.unmount()
})

test('/sessoes switches between band, pane, mini pane and hidden', async ($, on) => {
  const opens: string[] = []
  const stored: [string, unknown][] = []
  on('ui.close', () => ({ value: undefined }) as never)
  on('ui.open', (_, e) => {
    opens.push((e as { placement?: string }).placement ?? 'full')
    return { value: { isPlaced: true } } as never
  })
  on('store.set', (_, e) => {
    const { key, value } = e as { key: string; value: unknown }
    stored.push([key, value])
    return { value: undefined } as never
  })

  const mini = await $.command.run({ command: 'sessoes', args: 'mini' } as never)
  const full = await $.command.run({ command: 'sessoes', args: 'painel' } as never)
  const band = await $.command.run({ command: 'sessoes', args: 'faixa' } as never)
  const shut = await $.command.run({ command: 'sessoes', args: 'fechar' } as never)

  expect(opens).toEqual(['widget', 'full'])
  expect(stored.filter(([k]) => k === 'place').map(([, v]) => v)).toEqual(['painel', 'painel', 'faixa', 'nenhum'])
  expect(JSON.stringify(mini)).toContain('modo mini')
  expect(JSON.stringify(full)).toContain('completo')
  expect(JSON.stringify(band)).toContain('faixa')
  expect(JSON.stringify(shut)).toContain('ocultas')
})

test('/sessoes mini makes the normal pane compact when the app opens no widgets', async ($, on) => {
  const seeded: Record<string, unknown> = {
    sessions: { shape: 'sessions-1', value: SESSIONS },
    now: NOW,
    compact: true,
  }
  on('state.get', (_, e) => ({ value: { value: seeded[(e as { key: string }).key], version: 1 } }) as never)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /42 min/ }))?.text).toContain('Suporte WiFi')
  expect(await ui.find({ type: 'Text', text: /PROCESSANDO/ })).toBeFalsy()
  expect(await ui.find({ type: 'Text', text: /fria/ })).toBeFalsy()
  await ui.unmount()
})

test('a click on a session title opens it in the desktop app', async ($, on) => {
  const linked = SESSIONS.map(v => ({ ...v, link: `claude://claude.ai/epitaxy/local_${v.id}` }))
  const seeded: Record<string, unknown> = {
    sessions: { shape: 'sessions-1', value: linked },
    now: NOW,
    compact: false,
  }
  on('state.get', (_, e) => ({ value: { value: seeded[(e as { key: string }).key], version: 1 } }) as never)
  const runs: string[][] = []
  on('process.run', (_, e) => {
    runs.push([...((e as { argv: string[] }).argv)])
    return { value: { exitCode: 1, stdout: '', stderr: '' } } as never
  })

  for (const compact of [false, true]) {
    seeded.compact = compact
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await ui.press({ key: 'abrir-c' })
    await ui.unmount()
  }

  expect(runs).toEqual([
    ['explorer.exe', 'claude://claude.ai/epitaxy/local_c'],
    ['explorer.exe', 'claude://claude.ai/epitaxy/local_c'],
  ])
})

test('the current session is not a button', async ($, on) => {
  const linked = SESSIONS.map(v => ({ ...v, isCurrent: v.id === 'a', link: `claude://claude.ai/epitaxy/local_${v.id}` }))
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: linked } : key === 'now' ? NOW : false
    return { value: { value, version: 1 } } as never
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', key: 'abrir-a' })).toBeUndefined()
  expect(await ui.find({ type: 'Button', key: 'abrir-b' })).toBeTruthy()
  await ui.unmount()
})

test('the new-session button opens the Code start screen, in both views', async ($, on) => {
  const runs: string[][] = []
  let compact = false
  on('process.run', (_, e) => {
    runs.push([...((e as { argv: string[] }).argv)])
    return { value: { exitCode: 1, stdout: '', stderr: '' } } as never
  })
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: SESSIONS } : key === 'now' ? NOW : compact
    return { value: { value, version: 1 } } as never
  })
  for (const c of [false, true]) {
    compact = c
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    await ui.press({ key: 'nova-sessao' })
    await ui.unmount()
  }
  expect(runs).toEqual([
    ['explorer.exe', 'claude://claude.ai/epitaxy'],
    ['explorer.exe', 'claude://claude.ai/epitaxy'],
  ])
})

const BAND = { plugin: 'sessoes-visuais', component: 'AbovePrompt', props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, columns: 100 } } as const

test('the band above the message box shows the glance and opens sessions', async ($, on) => {
  const linked = SESSIONS.map(v => ({ ...v, link: `claude://claude.ai/epitaxy/local_${v.id}` }))
  let place = 'faixa'
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: linked } : key === 'now' ? NOW : key === 'place' ? place : false
    return { value: { value, version: 1 } } as never
  })
  const runs: string[][] = []
  on('process.run', (_, e) => {
    runs.push([...((e as { argv: string[] }).argv)])
    return { value: { exitCode: 1, stdout: '', stderr: '' } } as never
  })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })

  for (const surface of ['desktop', 'terminal', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface } as never)
    expect(await ui.find({ type: 'Button', key: 'faixa-nova-sessao' })).toBeTruthy()
    expect((await ui.find({ type: 'Text', text: /42 min/ }))).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /fria/ })).toBeFalsy()
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  await ui.press({ key: 'faixa-nova-sessao' })
  await ui.press({ key: 'faixa-c' })
  await ui.unmount()
  expect(runs).toEqual([
    ['explorer.exe', 'claude://claude.ai/epitaxy'],
    ['explorer.exe', 'claude://claude.ai/epitaxy/local_c'],
  ])

  // In the pane place, the band is left to the engine.
  place = 'painel'
  const off = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  expect(await off.find({ type: 'Button', key: 'faixa-nova-sessao' })).toBeUndefined()
  await off.unmount()
})

test('the needs-you button opens the app link to the waiting session, from band and pane', async ($, on) => {
  let place = 'faixa'
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: SESSIONS } : key === 'now' ? NOW : key === 'place' ? place : false
    return { value: { value, version: 1 } } as never
  })
  const runs: string[][] = []
  on('process.run', (_, e) => {
    runs.push([...((e as { argv: string[] }).argv)])
    return { value: { exitCode: 1, stdout: '', stderr: '' } } as never
  })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  await band.press({ key: 'faixa-precisa-de-voce' })
  await band.unmount()
  place = 'painel'
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'precisa-de-voce' })
  await pane.unmount()
  expect(runs).toEqual([
    ['explorer.exe', 'claude://claude.ai/needs-input'],
    ['explorer.exe', 'claude://claude.ai/needs-input'],
  ])
})

test('a session the CacheWarmer heats shows the flame', async ($, on) => {
  const heated = SESSIONS.map(v => (v.id === 'c' ? { ...v, heated: true } : v))
  let compact = false
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: heated } : key === 'now' ? NOW : key === 'place' ? 'painel' : compact
    return { value: { value, version: 1 } } as never
  })
  for (const surface of ['desktop', 'mobile'] as const) {
    compact = false
    const full = await $.ui.mount({ ...PANE, surface })
    expect((await full.find({ type: 'Text', text: /aquecendo/ }))?.text).toContain('42 min')
    expect(await full.find({ type: 'Svg' })).toBeTruthy()
    await full.unmount()
    compact = true
    const mini = await $.ui.mount({ ...PANE, surface })
    expect(await mini.find({ type: 'Svg' })).toBeTruthy()
    expect((await mini.find({ type: 'Text', text: /42 min/ }))).toBeTruthy()
    await mini.unmount()
  }
  // The terminal draws no vector: the flame is an emoji there.
  compact = false
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await term.find({ type: 'Text', text: /🔥/ })).toBeTruthy()
  await term.unmount()
})

test('the warmer switch of a session writes a request for that session', async ($, on) => {
  const heated = SESSIONS.map(v => (v.id === 'c' ? { ...v, heated: true } : v))
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: heated } : key === 'now' ? NOW : key === 'place' ? 'painel' : false
    return { value: { value, version: 1 } } as never
  })
  const writes: [string, string][] = []
  on('fs.write', (_, e) => {
    const { path, text } = e as { path: string; text: string }
    writes.push([path, text])
    return { value: undefined } as never
  })
  on('command.register', () => ({ value: { command: 'sessoes' } }) as never)
  on('store.get', () => ({ value: undefined }) as never)
  on('session.id', () => ({ value: 'esta' }) as never)
  on('fs.list', () => ({ value: [] }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('clock.now', () => ({ value: NOW }) as never)
  on('session.start', (_, e) => ({ cwd: (e as { cwd: string }).cwd }) as never)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Button', key: 'aquecer-c' })).toBeTruthy()
  expect(await ui.find({ type: 'Button', key: 'aquecer-d' })).toBeTruthy()
  await ui.press({ key: 'aquecer-d' }) // cold session: turn on
  await ui.press({ key: 'aquecer-c' }) // heated session: turn off
  await ui.unmount()
  expect(writes.length).toBe(2)
  expect(writes[0]?.[0]).toMatch(/aquecedor.pedidos.d\.json$/)
  expect(JSON.parse(writes[0]?.[1] ?? '{}').warm).toBe(true)
  expect(writes[1]?.[0]).toMatch(/aquecedor.pedidos.c\.json$/)
  expect(JSON.parse(writes[1]?.[1] ?? '{}').warm).toBe(false)
})

test('processing is one ring and a still title, on every view', async ($, on) => {
  let compact = false
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: SESSIONS } : key === 'now' ? NOW : key === 'place' ? 'painel' : compact
    return { value: { value, version: 1 } } as never
  })
  for (const c of [false, true]) {
    compact = c
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const drawn = JSON.stringify(await ui.drawn())
    expect(drawn).toContain('"alt":"processando"')
    expect(drawn).not.toContain('⠋')
    // The title is one drawing (the light sweeps inside it), not a run of letters.
    expect(drawn).toContain('"alt":"Enfeite de Natal"')
    expect(drawn).toContain('@keyframes sweep')
    await ui.unmount()
  }
  compact = false
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(JSON.stringify(await term.drawn())).not.toContain('"type":"Svg"')
  await term.unmount()
})

test('an old warmer gets a hint, an unanswered request offers to open the session', async ($, on) => {
  const list = SESSIONS.map(v => ({
    ...v,
    link: `claude://claude.ai/epitaxy/local_${v.id}`,
    ...(v.id === 'd' ? { warmerOld: true } : {}),
  }))
  let now = NOW
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? now : key === 'place' ? 'painel' : false
    return { value: { value, version: 1 } } as never
  })
  on('command.register', () => ({ value: { command: 'sessoes' } }) as never)
  on('store.get', () => ({ value: undefined }) as never)
  on('session.id', () => ({ value: 'esta' }) as never)
  on('fs.list', () => ({ value: [] }) as never)
  on('fs.write', () => ({ value: undefined }) as never)
  on('ui.status', () => ({ value: undefined }) as never)
  on('clock.now', () => ({ value: NOW }) as never)
  const runs: string[][] = []
  on('process.run', (_, e) => {
    runs.push([...((e as { argv: string[] }).argv)])
    return { value: { exitCode: 1, stdout: '', stderr: '' } } as never
  })
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push((e as { text: string }).text)
    return { value: undefined } as never
  })
  on('session.start', (_, e) => ({ cwd: (e as { cwd: string }).cwd }) as never)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(JSON.stringify(await ui.drawn())).toContain('"alt":"aquecedor desatualizado"')
  await ui.press({ key: 'aquecer-d' }) // old warmer: a hint, no request
  expect(toasts.join(' ')).toContain('/reload-plugins')
  await ui.press({ key: 'aquecer-c' })
  await ui.unmount()

  now = NOW + 20_000 // the session never answered
  const later = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(JSON.stringify(await later.drawn())).toContain('"alt":"sem resposta: abrir a sessão"')
  await later.press({ key: 'aquecer-c' })
  await later.unmount()
  expect(runs).toEqual([['explorer.exe', 'claude://claude.ai/epitaxy/local_c']])
})

test('the warmer toggle has no words: an SVG per state, the flame on the knob when on', async ($, on) => {
  const list = SESSIONS.map(v => (v.id === 'c' ? { ...v, heated: true } : v))
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? NOW : key === 'place' ? 'painel' : false
    return { value: { value, version: 1 } } as never
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('"alt":"aquecedor ligado: desligar"')
  expect(drawn).toContain('"alt":"reaquecer (recria o cache)"')
  expect(drawn).not.toMatch(/desligar 🔥|🔥 aquecer|reaquecer"\]/)
  // The press area over each toggle carries no visible words.
  const press = await ui.find({ type: 'Button', key: 'aquecer-c' })
  expect(press?.text?.trim().replace(/⠀/g, '')).toBe('')
  await ui.unmount()
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect((await term.find({ type: 'Button', key: 'aquecer-c' }))?.text).toContain('on')
  await term.unmount()
})

test('the session menu renames, pins, archives, and forks only this session', async ($, on) => {
  const list = SESSIONS.map(v => ({
    ...v,
    link: `claude://claude.ai/epitaxy/local_${v.id}`,
    localId: `local_${v.id}`,
    isCurrent: v.id === 'a',
  }))
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? NOW : key === 'place' ? 'painel' : false
    return { value: { value, version: 1 } } as never
  })
  const calls: { server: string; tool: string; args: Record<string, unknown> }[] = []
  on('mcp.call', (_, e) => {
    const c = e as { server: string; tool: string; args: Record<string, unknown> }
    calls.push(c)
    const text = c.tool === 'get_session' ? JSON.stringify({ pinned: true }) : 'ok'
    return { value: { content: [{ type: 'text', text }], isError: false } } as never
  })
  on('ui.toast', () => ({ value: undefined }) as never)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'menu-c' })
  await ui.unmount()
  // A reopened drawing reads the menu state the press left.
  const open = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await open.find({ type: 'Button', key: 'acao-arquivar-c' })).toBeTruthy()
  expect(await open.find({ type: 'Button', key: 'acao-bifurcar-c' })).toBeUndefined()
  expect((await open.find({ type: 'Button', key: 'acao-fixar-c' }))?.text).toBe('Desafixar')
  await open.press({ key: 'acao-fixar-c' })
  await open.press({ key: 'acao-renomear-c' })
  await open.unmount()
  const naming = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await naming.input({ key: 'nome-c', text: 'Suporte WiFi v2', kind: 'submit' })
  await naming.unmount()

  const menu2 = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await menu2.press({ key: 'menu-c' })
  await menu2.unmount()
  const again = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await again.press({ key: 'acao-arquivar-c' })
  await again.press({ key: 'menu-a' }) // this session
  await again.unmount()
  const here = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await here.find({ type: 'Button', key: 'acao-arquivar-a' })).toBeUndefined()
  await here.press({ key: 'acao-bifurcar-a' })
  await here.unmount()

  const byTool = (tool: string) => calls.filter(c => c.tool === tool)
  expect(byTool('set_pinned')[0]?.args).toEqual({ session_id: 'local_c', pinned: false })
  expect(byTool('set_session_title')[0]?.args).toEqual({ session_id: 'local_c', title: 'Suporte WiFi v2' })
  expect(byTool('archive_session')[0]?.args.session_id).toBe('local_c')
  expect(byTool('start_session')[0]?.args.context).toBe('fork')
  expect(byTool('start_session')[0]?.server).toBe('ccd_session')
})

test('with Sessões showing, the CacheWarmer row above the prompt is hidden', async ($, on) => {
  let place = 'painel'
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: SESSIONS } : key === 'now' ? NOW : key === 'place' ? place : false
    return { value: { value, version: 1 } } as never
  })
  const LIST = {
    plugin: 'sessoes-visuais',
    component: 'AbovePromptList',
    surface: 'desktop',
    props: {
      rows: [
        { plugin: 'CacheWarmer', tree: { type: 'Text', props: {}, children: ['01:26 aquecer: on'] } },
        { plugin: 'other', tree: { type: 'Text', props: {}, children: ['outra faixa'] } },
      ],
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows: 10,
      columns: 100,
    },
  }
  const shown = JSON.stringify(await (await $.ui.mount(LIST as never)).drawn())
  expect(shown).not.toContain('aquecer: on')
  expect(shown).toContain('outra faixa')
  place = 'nenhum'
  const hidden = JSON.stringify(await (await $.ui.mount(LIST as never)).drawn())
  expect(hidden).toContain('aquecer: on')
})

test('a click answers at once: the session shows "abrindo…" while the app switches', async ($, on) => {
  const list = SESSIONS.map(v => ({ ...v, link: `claude://claude.ai/epitaxy/local_${v.id}` }))
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? NOW : key === 'place' ? 'painel' : false
    return { value: { value, version: 1 } } as never
  })
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: '' } }) as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /abrindo/ })).toBeUndefined()
  await ui.press({ key: 'abrir-c' })
  await ui.unmount()
  const after = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await after.find({ type: 'Text', text: /abrindo/ }))?.text).toContain('Suporte WiFi')
  await after.unmount()
})

test('a running title still opens its session, through the press area over the shimmer', async ($, on) => {
  const list = SESSIONS.map(v => ({ ...v, link: `claude://claude.ai/epitaxy/local_${v.id}` }))
  let place = 'painel'
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? NOW : key === 'place' ? place : false
    return { value: { value, version: 1 } } as never
  })
  const runs: string[][] = []
  on('process.run', (_, e) => {
    runs.push([...((e as { argv: string[] }).argv)])
    return { value: { exitCode: 1, stdout: '', stderr: '' } } as never
  })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const pane = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await pane.press({ key: 'abrir-a' })
  await pane.unmount()
  place = 'faixa'
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  await band.press({ key: 'faixa-a' })
  await band.unmount()
  expect(runs).toEqual([
    ['explorer.exe', 'claude://claude.ai/epitaxy/local_a'],
    ['explorer.exe', 'claude://claude.ai/epitaxy/local_a'],
  ])
})

test('a heated title gets the rising heat wave; a warm one without the warmer stays plain', async ($, on) => {
  const list = [
    ...SESSIONS,
    { project: 'Catshroom Hub', ttlMs: 60 * MIN, isCurrent: false, id: 'e', title: 'Calculadora de custos', state: 'warm', lastAt: NOW - 30 * MIN, cacheUntil: NOW + 30 * MIN },
  ].map(v => (v.id === 'c' ? { ...v, heated: true } : v))
  let compact = false
  let place = 'painel'
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? NOW : key === 'place' ? place : compact
    return { value: { value, version: 1 } } as never
  })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  for (const c of [false, true]) {
    compact = c
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    const drawn = JSON.stringify(await ui.drawn())
    expect(drawn).toContain('"alt":"Suporte WiFi"')
    expect(drawn).toContain('@keyframes rise')
    expect(drawn).not.toContain('"alt":"Calculadora de custos"')
    expect(drawn).toContain('Calculadora de custos')
    await ui.unmount()
  }
  place = 'faixa'
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  expect(JSON.stringify(await band.drawn())).toContain('@keyframes rise')
  await band.unmount()
})

test('cold sessions: an ice cube that frosts with age, a phrase per tier, no motion', async ($, on) => {
  const base = { project: 'Catshroom Hub', ttlMs: 60 * MIN, isCurrent: false, state: 'cold', cacheUntil: NOW - 60 * MIN }
  const list = [
    { ...base, id: 'f1', title: 'Pouco tempo', lastAt: NOW - 40 * MIN },
    { ...base, id: 'f2', title: 'Algumas horas', lastAt: NOW - 6 * 60 * MIN },
    { ...base, id: 'f3', title: 'Muito tempo', lastAt: NOW - 19 * 60 * MIN },
  ]
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? NOW : key === 'place' ? 'painel' : false
    return { value: { value, version: 1 } } as never
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('FRIAS')
  expect((await ui.find({ type: 'Text', text: /esfriou há pouco/ }))?.text).toContain('40 min')
  expect((await ui.find({ type: 'Text', text: /^gelada/ }))?.text).toContain('6 h')
  expect((await ui.find({ type: 'Text', text: /congelada/ }))?.text).toContain('19 h')
  expect(drawn).toContain('"alt":"congelada"')
  // Cold rows draw no animation of their own.
  const iceOnly = drawn.split('"alt":"esfriou há pouco"')[0] ?? ''
  expect(iceOnly.slice(-1200)).not.toContain('@keyframes')
  await ui.unmount()
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(await term.find({ type: 'Text', text: /❄/ })).toBeTruthy()
  await term.unmount()
})

test('ARQUIVADAS starts closed, opens on a press, and Desarquivar asks the app', async ($, on) => {
  const archived = Array.from({ length: 10 }, (_, i) => ({
    id: `z${i}`,
    title: `Arquivada ${i}`,
    project: 'Catshroom Hub',
    state: 'archived',
    lastAt: NOW - (i + 1) * 60 * MIN,
    cacheUntil: 0,
    ttlMs: 0,
    isCurrent: false,
    link: `claude://claude.ai/epitaxy/local_z${i}`,
    localId: `local_z${i}`,
  }))
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: [...SESSIONS, ...archived] } : key === 'now' ? NOW : key === 'place' ? 'painel' : false
    return { value: { value, version: 1 } } as never
  })
  const calls: { tool: string; args: Record<string, unknown> }[] = []
  on('mcp.call', (_, e) => {
    calls.push(e as { tool: string; args: Record<string, unknown> })
    return { value: { content: [{ type: 'text', text: 'ok' }], isError: false } } as never
  })
  on('ui.toast', () => ({ value: undefined }) as never)

  const closed = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await closed.find({ type: 'Button', key: 'arquivadas' }))?.text).toContain('ARQUIVADAS · 10')
  expect(await closed.find({ type: 'Button', key: 'desarquivar-z0' })).toBeUndefined()
  await closed.press({ key: 'arquivadas' })
  await closed.unmount()

  const open = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(JSON.stringify(await open.drawn()).split('"key":"desarquivar-').length - 1).toBe(8)
  expect((await open.find({ type: 'Text', text: /e mais 2/ }))).toBeTruthy()
  // Archived rows never reach the compact views' counts, nor get a warmer toggle.
  expect(await open.find({ type: 'Button', key: 'aquecer-z0' })).toBeUndefined()
  await open.press({ key: 'desarquivar-z0' })
  await open.unmount()
  expect(calls[0]).toMatchObject({ tool: 'unarchive_session', args: { session_id: 'local_z0' } })
})

test('a warm session cools in colour: amber with time left, blue-grey near the end, never red', async ($, on) => {
  const base = { project: 'Catshroom Videos', ttlMs: 60 * MIN, isCurrent: false, state: 'warm', lastAt: NOW - 50 * MIN }
  const list = [
    { ...base, id: 'w1', title: 'Muito tempo', cacheUntil: NOW + 40 * MIN },
    { ...base, id: 'w2', title: 'Quase fria', cacheUntil: NOW + 2 * MIN },
  ]
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? NOW : key === 'place' ? 'painel' : false
    return { value: { value, version: 1 } } as never
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('#f59e0b') // amber with 40 min left
  expect(drawn).not.toContain('#ef4444') // the old red
  const near = (await ui.find({ type: 'Text', text: /^ 2 min/ }))?.props as { color?: string } | undefined
  // 2 of 20 cooling minutes left: 90% of the way to the cold blue-grey.
  expect(near?.color).toBe('#889097')
  await ui.unmount()
})

test('the active session is marked by a lilac tint and outline (no pin), never the word "(esta)"', async ($, on) => {
  const list = SESSIONS.map(v => ({ ...v, isCurrent: v.id === 'a' }))
  let compact = false
  let place = 'painel'
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? NOW : key === 'place' ? place : compact
    return { value: { value, version: 1 } } as never
  })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const views = async () => {
    const out: string[] = []
    for (const c of [false, true]) {
      compact = c
      place = 'painel'
      const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
      out.push(JSON.stringify(await ui.drawn()))
      await ui.unmount()
    }
    place = 'faixa'
    const band = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
    out.push(JSON.stringify(await band.drawn()))
    await band.unmount()
    return out
  }
  for (const drawn of await views()) {
    expect(drawn).not.toContain('(esta)')
    expect(drawn).toContain('"backgroundColor":"#a78bfa26"')
    expect(drawn).toContain('"borderColor":"#a78bfa"')
    expect(drawn).not.toContain('stroke-dasharray')
    expect(drawn).not.toContain('"alt":"sessão atual"')
  }
  // Exactly one tinted row: the active session's.
  const full = (await views())[0] ?? ''
  expect(full.split('#a78bfa26').length - 1).toBe(1)
})

test('a decision calls for attention: pink, with a soft ping, in all three views', async ($, on) => {
  let compact = false
  let place = 'painel'
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: SESSIONS } : key === 'now' ? NOW : key === 'place' ? place : compact
    return { value: { value, version: 1 } } as never
  })
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const seen: string[] = []
  for (const c of [false, true]) {
    compact = c
    const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
    seen.push(JSON.stringify(await ui.drawn()))
    await ui.unmount()
  }
  place = 'faixa'
  const band = await $.ui.mount({ ...BAND, surface: 'desktop' } as never)
  seen.push(JSON.stringify(await band.drawn()))
  await band.unmount()
  for (const drawn of seen) {
    expect(drawn).toContain('"alt":"precisa de você"')
    expect(drawn).toContain('@keyframes ping')
    expect(drawn).toContain('#ec4899')
  }
  expect(seen[0]).toContain('"borderColor":"#ec4899"')
})

test('animations are locked to the clock, so a redrawn drawing carries on instead of restarting', async ($, on) => {
  const list = SESSIONS.map(v => (v.id === 'c' ? { ...v, heated: true } : v))
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? NOW : key === 'place' ? 'painel' : false
    return { value: { value, version: 1 } } as never
  })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const drawn = JSON.stringify(await ui.drawn())
  for (const alt of ['processando', 'precisa de você', 'aquecendo', 'Enfeite de Natal', 'Suporte WiFi']) {
    const at = drawn.indexOf(`"alt":"${alt}"`)
    expect(at).toBeGreaterThan(-1)
    const source = drawn.slice(Math.max(0, drawn.lastIndexOf('"source":', at)), at)
    expect(source).toContain('animation-delay:-')
  }
  await ui.unmount()
})

test('the terminal keeps a real dashed border for the active session', async ($, on) => {
  const list = SESSIONS.map(v => ({ ...v, isCurrent: v.id === 'c' }))
  on('state.get', (_, e) => {
    const key = (e as { key: string }).key
    const value = key === 'sessions' ? { shape: 'sessions-1', value: list } : key === 'now' ? NOW : key === 'place' ? 'painel' : false
    return { value: { value, version: 1 } } as never
  })
  const term = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(JSON.stringify(await term.drawn())).toContain('"borderStyle":"dashed"')
  await term.unmount()
})
