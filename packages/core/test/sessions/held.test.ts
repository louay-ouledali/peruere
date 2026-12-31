import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyDelta, applyEvent, type AppEvent, type Message, type Push, type Session } from '@app/shared'
import { LIGHT, world, type Do, type World } from '../mix/helpers.ts'

// An answer that was there to read doesn't vanish while the app looks at it once more.
const LIST = '- **alpha-tool**: Python\n- **beta_app**: Go\n- **gamma-site**: HTML\n'
const WRONG = 'They are:\n- **alpha-tool**\n- **beta_app**\n- **delta_db**', RIGHT = 'They are:\n- **alpha-tool**\n- **beta_app**\n- **gamma-site**'
const read: Do = [['read_file', { path: 'list.md' }]]

describe('an answer that is written anew', () => {
  let w: World, s: Session, shown: Message[], seen: string[], deltas: Push['answer.delta'][]
  beforeEach(async () => {
    w = await world(); w.file('list.md', LIST); shown = []; seen = []; deltas = []
    // What a window or a phone shows, built the way they build it.
    const watch = (): void => { const a = shown.at(-1); if (a?.role === 'assistant' && a.text && seen.at(-1) !== a.text) seen.push(a.text); if (a?.role === 'assistant' && !a.text && seen.length) seen.push('(nothing)') }
    w.service.onPush((t, d) => {
      if (t === 'event') shown = applyEvent(shown, d as AppEvent)
      if (t === 'answer.delta') { const x = d as Push['answer.delta']; deltas.push(x); shown = shown.map((m) => (m.id === x.messageId && m.state === 'streaming' ? applyDelta(m, x) : m)) }
      watch()
    })
    s = await w.service.handlers['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })
  })
  afterEach(() => w.close())
  /** The answers the model gives, one after the other. A function is one that takes its time. */
  const plays = (...steps: (Do | ((signal: AbortSignal) => Promise<Do>))[]): void => { let n = 0; w.light = async (_, signal) => { const step = steps[Math.min(n++, steps.length - 1)]!; return typeof step === 'function' ? step(signal) : step } }
  const later = (): { ready: Promise<void>; go: (d: Do) => void; step: (signal?: AbortSignal) => Promise<Do> } => {
    let go!: (d: Do) => void, here!: () => void
    const answer = new Promise<Do>((r) => { go = r }), ready = new Promise<void>((r) => { here = r })
    return { ready, go, step: (signal?: AbortSignal) => { here(); return Promise.race([answer, new Promise<Do>((_, no) => signal?.addEventListener('abort', () => no(signal.reason), { once: true }))]) } }
  }

  it('keeps the earlier words in view until the new ones are whole, and says what is going on', async () => {
    const slow = later(); plays(read, WRONG, slow.step)
    const sent = w.say(s.id, 'Which projects are in list.md?')
    await slow.ready
    expect(shown.at(-1)).toMatchObject({ text: WRONG, redoing: 'anew', state: 'streaming' })
    // Whoever opens the chat meanwhile sees the same, and nothing of it is kept as an answer yet.
    expect(w.last(s.id).text).toBe(WRONG); expect(w.service.log.ofSession(s.id).some((e) => e.type === 'answer.done')).toBe(false)
    slow.go(RIGHT); await sent
    expect(shown.at(-1)).toMatchObject({ text: RIGHT, state: 'done' }); expect(shown.at(-1)!.redoing).toBeUndefined()
    expect(seen).toEqual([WRONG, RIGHT]); expect(deltas.some((d) => d.again)).toBe(false); expect(deltas.filter((d) => d.text === RIGHT)).toEqual([])
    expect(JSON.stringify(w.service.log.ofSession(s.id))).not.toContain('delta_db')
  })
  it('stays in view through a second round, also with a step in between', async () => {
    plays(read, WRONG, read, RIGHT)
    await w.say(s.id, 'Which projects are in list.md?')
    expect(seen).toEqual([WRONG, RIGHT]); expect(shown.at(-1)!.steps).toHaveLength(2)
  })
  it('keeps the earlier words as the answer when it is stopped in between', async () => {
    const slow = later(); plays(read, WRONG, slow.step)
    const sent = w.say(s.id, 'Which projects are in list.md?')
    await slow.ready; w.service.handlers['chat.stop']({ sessionId: s.id }); await sent
    expect(w.last(s.id)).toMatchObject({ state: 'stopped', text: WRONG }); expect(shown.at(-1)).toMatchObject({ state: 'stopped', text: WRONG }); expect(shown.at(-1)!.redoing).toBeUndefined()
  })
  it('keeps the earlier words when the new try fails', async () => {
    plays(read, WRONG, async () => { throw new Error('gone') })
    await w.say(s.id, 'Which projects are in list.md?')
    expect(shown.at(-1)).toMatchObject({ state: 'failed', text: WRONG }); expect(seen).toEqual([WRONG])
  })
  it('shows nothing as held while the first words are still to come', async () => {
    const slow = later(); plays(slow.step)
    const sent = w.say(s.id, 'Hi'); await slow.ready
    expect(shown.at(-1)).toMatchObject({ text: '', state: 'streaming' }); expect(shown.at(-1)!.redoing).toBeUndefined()
    slow.go('Hello.'); await sent; expect(seen).toEqual(['Hello.'])
  })
  it('holds the words while a check runs, and through two tries that did not pass', async () => {
    plays('I changed it.', 'I changed it again.', 'Now it is right, I think.')
    await w.service.handlers['sessions.update']({ id: s.id, permission: 'free-in-folder' })
    await w.service.handlers['chat.send']({ sessionId: s.id, text: 'Make it pass.', until: { check: 'node -e "process.exit(1)"', rounds: 2, minutes: 5 } })
    await w.idle(s.id)
    expect(deltas.map((d) => d.held).filter(Boolean)).toContain('checking')
    expect(seen).not.toContain('(nothing)'); expect(seen[0]).toBe('I changed it.'); expect(shown.at(-1)!.state).toBe('done'); expect(shown.at(-1)!.redoing).toBeUndefined()
  })
  it('stays in view while the chat changes meanwhile', async () => {
    const slow = later(); plays(read, WRONG, slow.step, RIGHT)
    const sent = w.say(s.id, 'Which projects are in list.md?'); await slow.ready
    await w.service.handlers['sessions.update']({ id: s.id, title: 'Projects' }); await w.service.handlers['more.add']({ sessionId: s.id, text: 'And their languages.' })
    expect(shown.find((m) => m.role === 'assistant')).toMatchObject({ text: WRONG, redoing: 'anew' })
    slow.go(RIGHT); await sent; expect(seen.slice(0, 2)).toEqual([WRONG, RIGHT]); expect(seen).not.toContain('(nothing)')
  })
  it('is the same for a message that came from a phone', async () => {
    plays(read, WRONG, RIGHT)
    await w.service.say(s.id, 'Which projects are in list.md?', 'phone'); await w.idle(s.id)
    expect(deltas.some((d) => d.held === 'anew')).toBe(true); expect(seen).toEqual([WRONG, RIGHT])
  })
})
