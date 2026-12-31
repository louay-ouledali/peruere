import { BRAND } from '@app/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { unfinished } from '../../src/talk/half.ts'
import { ENDED, GOODBYE } from '../../src/talk/index.ts'
import { names } from '../../src/talk/names.ts'
import { stage, type Stage } from './stage.ts'

describe('half a sentence', () => {
  // The first of each list were really said on 27 December. The ear wrote the signs at the end.
  const half = ['Can you find me?', 'Show me the.', 'I want to.', 'I would like to', 'Can you?', 'Could you please find', 'And then I was thinking, um.', 'It is about my', 'Look at this and', 'I like it, but.', 'Because it is in the', 'Find me a', 'The capital of.', 'I was thinking about', 'Give me', 'What about?', 'So I want', 'Well, what is', 'First the phone,', 'I was going to...', 'Ich möchte ein', 'Das ist gut, aber.', 'Je veux une']
  const whole = ['A um GitHub repository that has the most stars.', 'In this week.', 'Many people don\'t do that.', 'What is it about?', 'Yes.', 'No', 'Stop.', 'The', 'Um', 'Yes,', '', 'Who is it for?', 'Where are you from?', 'Turn the light on.', 'Please log in', 'Yeah, kind of.', 'I don\'t want to.', 'You don\'t have to.', 'Just because.', 'I live in L.A.', 'Let us take plan A.', 'Goodbye.', 'Stop listening, please.', 'How are you?', 'Thank you.', 'Don\'t tell me.', 'That is all I need.', 'Do what I want.', 'I want to die.', 'What is the weather like?']
  it('is heard from the last words, whatever sign the ear wrote', () => { for (const t of half) expect(unfinished(t), t).toBe(true); for (const t of whole) expect(unfinished(t), t).toBe(false) })
  it('is quick, also with a very long text', () => { const from = performance.now(); unfinished('you want um to in '.repeat(20_000)); expect(performance.now() - from).toBeLessThan(200) })
})

describe('waiting for the rest', () => {
  let s: Stage
  afterEach(() => s.close())
  const asked = (): string[] => s.events().flatMap((e) => (e.type === 'message.user' ? [e.text] : []))
  const heard = (): number => s.pushes.filter(([t]) => t === 'talk.heard').length
  /** It has heard half a sentence and waits. */
  const waits = async (text = 'Can you find me?'): Promise<void> => { s.say(text); await s.until(() => heard() === 1 && s.state() === 'listening'); expect(asked()).toEqual([]) }
  it('makes one message of both halves, and waits only once', async () => {
    s = stage({ limits: { half: 15_000 } }); s.auto = true; await s.start(); await waits()
    s.say('A repository with the'); await s.until(() => asked().length === 1); expect(asked()).toEqual(['Can you find me? A repository with the'])
    // The next message may wait again.
    await s.until(() => s.state() === 'listening'); s.say('Show me'); await s.until(() => heard() === 3 && s.state() === 'listening'); expect(asked()).toHaveLength(1)
    s.say('more of it'); await s.until(() => asked().length === 2); expect(asked()[1]).toBe('Show me more of it')
  })
  it('sends what there is when nothing follows', async () => { s = stage({ limits: { half: 80 } }); s.auto = true; await s.start(); s.say('Can you find me?'); await s.until(() => asked().length === 1); expect(asked()).toEqual(['Can you find me?']) })
  it('does not hang on a noise', async () => { s = stage({ limits: { half: 15_000 } }); s.auto = true; await s.start(); await waits(); s.say('', 300); await s.until(() => asked().length === 1); expect(asked()).toEqual(['Can you find me?']) })
  it('answers a whole sentence and a single word at once', async () => {
    s = stage({ limits: { half: 60_000 } }); s.auto = true; await s.start()
    for (const [i, t] of ['What is it about?', 'Stop.'].entries()) { s.say(t); await s.until(() => asked().length === i + 1); await s.until(() => s.state() === 'listening') }
  })
  it('counts what was said when the microphone is muted', async () => { s = stage({ limits: { half: 60_000 } }); s.auto = true; await s.start(); await waits(); s.service.talk.mute({ id: 't', muted: true }); await s.until(() => asked().length === 1) })
  it('ends with the talk, and nothing is sent any more', async () => {
    s = stage({ limits: { half: 60 } }); await s.start(); await waits(); s.service.talk.end({ id: 't' }); await new Promise((r) => setTimeout(r, 120)); expect([asked(), s.state(), s.lent]).toEqual([[], null, 0])
  })
  it('lets somebody say goodbye instead of the rest, when the model or a phone ends it', async () => {
    s = stage({ limits: { half: 60_000 } }); s.auto = true; await s.start(); await waits(); expect(s.service.talk.leave(s.session)).toBe(true)
    await s.until(() => s.pushes.some(([t]) => t === 'talk.over')); expect(s.pushes.find(([t]) => t === 'talk.over')![1]).toEqual({ id: 't', why: ENDED }); expect(s.pieces.map((p) => p.text)).toEqual([GOODBYE]); expect(asked()).toEqual([])
  })
})

describe('names the ear should expect', () => {
  it('are always in the same order, without sizes, and at most 40 words', () => {
    const some = ['Qwen3.5 4B', 'Gemma 4 E4B', 'Muse_Spark-Q4_K_M.gguf', 'Gemma 4 E2B', 'gpt-oss 20B', 'claude']
    const pages = names([]).slice(2)
    expect(pages).toEqual(expect.arrayContaining(['model shop', 'Store', 'Connectors', 'LoRAs', 'Bots']))
    expect(names(some)).toEqual([BRAND.name, 'Claude', ...pages, 'Gemma 4', 'Muse Spark', 'Qwen3.5', 'gpt oss']); expect(names([...some].reverse())).toEqual(names(some))
    // The bots by their names, before the models.
    expect(names(['Gemma 4'], ['Flint', 'Dawn'])).toEqual([BRAND.name, 'Claude', ...pages, 'Dawn', 'Flint', 'Gemma 4'])
    expect(names(Array.from({ length: 60 }, (_, i) => `Model number${i}`)).join(' ').split(' ').length).toBeLessThanOrEqual(60)
  })
  it('come from the installed models', async () => { const s = stage(); try { await s.start(); expect(s.expected).toEqual(names(['Small'], s.service.bots.list().filter((b) => b.on).map((b) => b.name))); expect(s.expected).toContain('model shop'); expect(s.expected.at(-1)).toBe('Small') } finally { await s.close() } })
})
