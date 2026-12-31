import { afterEach, describe, expect, it } from 'vitest'
import { applyDelta, applyEvent, type AppEvent, type Message, type Push } from '@app/shared'
import { LIGHT, world, type World } from '../mix/helpers.ts'

// A chat that is opened while its answer is written shows the model's words, each once.
describe('a chat opened while an answer is written', () => {
  let w: World
  afterEach(() => w?.close())
  const PIECES = 'They are alpha, beta and gamma, and each has a language of its own.'.match(/\S+\s*/g)!

  it('has exactly the model\'s words, whatever was still on its way', async () => {
    w = await world()
    let step!: () => void
    const next = (): Promise<void> => new Promise((r) => { step = r })
    let ready = next()
    ;(w.service.engine as unknown as { chat: unknown }).chat = async (_: unknown, __: unknown, onDelta: (d: { text?: string; thinking?: string }) => void) => {
      onDelta({ thinking: 'Let me ' }); onDelta({ thinking: 'see.' })
      for (const p of PIECES) { onDelta({ text: p }); await ready }
      return { text: PIECES.join(''), thinking: 'Let me see.', calls: [], cut: false, stats: { readTokens: 1, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 } }
    }
    const deltas: Push['answer.delta'][] = [], events: AppEvent[] = []
    w.service.onPush((t, d) => { if (t === 'answer.delta') deltas.push(d as Push['answer.delta']); if (t === 'event') events.push(d as AppEvent) })
    const s = await w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT })
    await w.service.handlers['chat.send']({ sessionId: s.id, text: 'Which projects?' })
    await w.until(() => deltas.some((d) => d.text))
    const go = async (): Promise<void> => { const n = deltas.length, release = step; ready = next(); release(); await w.until(() => deltas.length > n) }
    for (let i = 0; i < 4; i++) await go()
    // Opened now. A window may still hold pieces that came before, gets the chat, and gets those that follow.
    let shown: Message[] = await w.service.handlers['sessions.messages']({ id: s.id })
    const apply = (d: Push['answer.delta']): void => { shown = shown.map((m) => (m.id === d.messageId && m.state === 'streaming' ? applyDelta(m, d) : m)) }
    expect(shown.at(-1)!.text).toBe(PIECES.slice(0, 5).join('')); expect(shown.at(-1)!.thinking).toBe('Let me see.')
    const before = deltas.length
    // The pieces that were on their way, one by one and also gathered the way the window gathers them.
    for (const d of deltas) apply(d)
    apply({ sessionId: s.id, messageId: shown.at(-1)!.id, text: PIECES.slice(2, 5).join(''), at: PIECES.slice(0, 5).join('').length })
    expect(shown.at(-1)!.text).toBe(PIECES.slice(0, 5).join(''))
    for (let i = 0; i < 3; i++) await go()
    // Gathered: some of it is there already, some is new.
    const late = deltas.slice(before - 2)
    apply({ ...late.at(-1)!, text: late.map((d) => d.text ?? '').join(''), thinking: '' })
    expect(shown.at(-1)!.text).toBe(PIECES.slice(0, 8).join(''))
    const from = deltas.length
    while (w.service.chat.working(s.id)) { step(); ready = next(); await new Promise((r) => setTimeout(r, 5)) }
    for (const d of deltas.slice(from)) apply(d)
    expect(shown.at(-1)!.text).toBe(PIECES.join(''))
    for (const e of events) shown = applyEvent(shown, e)
    expect(shown.at(-1)).toMatchObject({ text: PIECES.join(''), state: 'done' })
  })

  it('is told that the answer is written anew, also when it is opened only then', async () => {
    w = await world(); w.file('list.md', '- **alpha-tool**: Python\n- **beta_app**: Go\n- **gamma-site**: HTML\n')
    const s = await w.service.handlers['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })
    let n = 0, go!: () => void
    const held = new Promise<void>((r) => { go = r }), wrong = 'They are:\n- **alpha-tool**\n- **beta_app**\n- **delta_db**'
    w.light = async () => { if (n++ === 0) return [['read_file', { path: 'list.md' }]]; if (n === 2) return wrong; await held; return 'They are:\n- **alpha-tool**\n- **beta_app**\n- **gamma-site**' }
    await w.service.handlers['chat.send']({ sessionId: s.id, text: 'Which projects are in list.md?' })
    await w.until(() => n === 3)
    expect((await w.service.handlers['sessions.messages']({ id: s.id })).at(-1)).toMatchObject({ text: wrong, redoing: 'anew', state: 'streaming' })
    go(); await w.idle(s.id)
    expect((await w.service.handlers['sessions.messages']({ id: s.id })).at(-1)!.redoing).toBeUndefined()
  })
})
