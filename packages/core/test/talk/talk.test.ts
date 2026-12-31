import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BRAND } from '@app/shared'
import { afterEach, describe, expect, it } from 'vitest'
import { ALOUD, ALOUD_AGAIN, pieces as pieces_, transcript, TYPED } from '../../src/sessions/context.ts'
import { ASKS, BUSY, ENDED, GOODBYE, LOADS, LOOKING, STILL, WORKING } from '../../src/talk/index.ts'
import { saysEnd } from '../../src/talk/bye.ts'
import { CODE } from '../../src/talk/aloud.ts'
import { dayWords } from '../../src/util/text.ts'
import { stage, type Stage } from './stage.ts'

let s: Stage, closed: Stage | undefined
// Not every test here has a stage of its own, and one is closed only once.
afterEach(async () => { if (s === closed) return; closed = s; await s.close() })
const script = (...steps: unknown[]): string => `do ${JSON.stringify(steps)}`
const answers = (): string[] => s.events().flatMap((e) => (e.type === 'answer.done' || e.type === 'answer.stopped' ? [`${e.type}: ${e.text}`] : []))
const asked = (): string[] => s.events().flatMap((e) => (e.type === 'message.user' ? [e.text] : []))
const over = (): string | undefined => (s.pushes.find(([t]) => t === 'talk.over')?.[1] as { why: string } | undefined)?.why

describe('talking', () => {
  it('goes from words to an answer aloud, and listens again', async () => {
    s = stage(); s.auto = true
    await s.start()
    s.say(script('Paris is nice. It rains today.'))
    await s.until(() => s.pieces.length === 2); await s.until(() => s.state() === 'listening')
    expect(s.pieces.map((p) => [p.n, p.text])).toEqual([[0, 'Paris is nice.'], [1, 'It rains today.']])
    expect(Buffer.from(s.pieces[0]!.sound, 'base64').length).toBe(3 * 2_400 * 2)
    expect(s.pushes.find(([t]) => t === 'talk.heard')![1]).toEqual({ id: 't', text: script('Paris is nice. It rains today.') })
    expect(s.states.slice(0, 5)).toEqual(['waking', 'listening', 'hearing', 'thinking', 'speaking']); expect(s.states.at(-1)).toBe('listening')
    // The three frames that began it, and what came before, are in there. The pause was enough to write it down.
    expect(s.heard).toHaveLength(1); expect(s.heard[0]!.length).toBeGreaterThanOrEqual(700 * 16)
    expect(s.events().find((e) => e.type === 'message.user')).toMatchObject({ from: 'voice' })
  })
  it('needs less than 50 ms of its own from the end of speech to the first sound', async () => {
    s = stage(); s.auto = true
    await s.start()
    s.say(script('Warm.')); await s.until(() => s.state() === 'listening' && s.pieces.length === 1)
    const took: number[] = []
    for (let i = 0; i < 5; i++) {
      s.words.push(script('Yes, that works well.'))
      const n = s.pieces.length
      s.speak(600, 800 - 64) // one piece of quiet is missing
      await new Promise((r) => setTimeout(r, 30))
      const from = performance.now()
      s.speak(0, 192)
      while (s.pieces.length === n && performance.now() - from < 2_000) await new Promise((r) => setImmediate(r))
      took.push(performance.now() - from)
      await s.until(() => s.state() === 'listening')
    }
    // The quickest of five: the others may have waited for other programs.
    took.sort((a, b) => a - b)
    console.log(`end of speech to first sound: ${took.map((t) => t.toFixed(1)).join(', ')} ms`)
    expect(took[0]!).toBeLessThan(50)
  })
  it('makes one message of what is said with a break while it is still being written down', async () => {
    s = stage(); s.auto = true; s.late = 150
    await s.start()
    s.words.push('Tell me', script('Good.'))
    s.speak(600, 900); s.speak(600, 900)
    await s.until(() => s.pieces.length === 1)
    expect(asked()).toEqual([`Tell me ${script('Good.')}`])
  })
  it('just listens on when nothing was understood', async () => {
    s = stage(); await s.start(); s.speak(600); await s.until(() => s.heard.length === 1); await s.until(() => s.state() === 'listening')
    expect(asked()).toEqual([]); expect(s.pieces).toEqual([])
  })
  it('stays at most two sentences ahead of what is played', async () => {
    s = stage(); await s.start(); s.say(script('One. Two. Three. Four. Five.'))
    await s.until(() => s.pieces.length === 3); await new Promise((r) => setTimeout(r, 60))
    expect(s.speaker.said).toEqual(['One.', 'Two.', 'Three.'])
    s.service.talk.played({ id: 't', n: 0 }); await s.until(() => s.pieces.length === 4)
    // A number that was never handed out, and one from before, change nothing.
    s.service.talk.played({ id: 't', n: 99 }); s.service.talk.played({ id: 't', n: 0 }); await new Promise((r) => setTimeout(r, 40)); expect(s.pieces).toHaveLength(4)
    s.service.talk.played({ id: 't', n: 3 }); await s.until(() => s.pieces.length === 5)
  })
  it('tells the model how to answer next to the message, and shows nothing of it', async () => {
    s = stage(); s.auto = true; await s.start(); s.say('Hello there'); await s.until(() => answers().length === 1)
    expect(answers()[0]).toContain(`said: (Today is ${dayWords(new Date())}.)\n${ALOUD}Hello there`); expect(answers()[0]).toContain('effort none')
    expect(s.service.sessions.messages(s.session)[0]!.text).toBe('Hello there')
    expect(s.service.sessions.get(s.session)).toMatchObject({ title: 'Hello there', effort: s.service.sessions.get(s.session).effort })
  })
  it('tells the rules for talking once, never takes them back, and says when the next message is typed', async () => {
    s = stage(); s.auto = true; await s.start(); s.say('Hello there'); await s.until(() => answers().length === 1); await s.until(() => s.state() === 'listening')
    s.say('And again'); await s.until(() => answers().length === 2)
    const mine = (events = s.events()) => pieces_(events, '', new Map()).filter((p) => p.turn.role === 'user'), said = (events = s.events()): string[] => mine(events).map((p) => String(p.turn.content))
    const spokenOnly = said()
    expect(spokenOnly[0]).toContain(`${ALOUD}Hello there`); expect(spokenOnly[1]).toBe(`${ALOUD_AGAIN}And again`)
    expect(transcript(mine(), 100_000)).not.toMatch(/said this aloud|Said aloud again/)
    const spoken = s.events().findLast((e) => e.type === 'message.user')!
    const typed = [...s.events(), { ...spoken, seq: 1e9, messageId: 'typed', text: 'A list, please', from: undefined }]
    // What was read before stays letter for letter, and only the first typed one speaks of it.
    expect(said(typed as never)).toEqual([...spokenOnly, `${TYPED}A list, please`])
    const more = [...typed, { ...spoken, seq: 1e9 + 1, messageId: 'more', text: 'Longer', from: undefined }]
    expect(said(more as never).at(-1)).toBe('Longer'); expect(transcript(mine(more as never), 100_000)).not.toContain('I typed this one')
    // Notes take the place of what was said, with the rules in it, so they stand whole beside the message that goes on.
    const notes = { ...spoken, type: 'session.notes', seq: 1e9 + 2, messageId: 'n', text: 'We greeted each other.', kept: 0 }
    expect(said([...s.events(), notes] as never).at(-1)).toContain(`${ALOUD}And again`)
    const after = [...s.events(), notes, { ...spoken, seq: 1e9 + 3, messageId: 'after', text: 'Go on' }]
    // The day was said before the notes, so it is said again.
    expect(said(after as never).at(-1)).toMatch(new RegExp(`^\\(Today is .+\\)\\n`)); expect(said(after as never).at(-1)).toContain(`${ALOUD_AGAIN}Go on`)
    // Shortened up to a message that only pointed to the rules: it gets them, and the first typed one still takes them back.
    const second = s.events().filter((e) => e.type === 'message.user')[1]!, short = { ...spoken, type: 'session.shortened', seq: 1e9 + 4, messageId: (second as { messageId: string }).messageId, text: 'We greeted each other.' }
    const left = said([...s.events(), short, { ...spoken, seq: 1e9 + 5, messageId: 'then', text: 'A numbered list', from: undefined }] as never)
    expect(left.some((t) => t.includes(`${ALOUD}And again`))).toBe(true); expect(left.join()).not.toContain(ALOUD_AGAIN); expect(left.at(-1)).toContain(`${TYPED}A numbered list`)
  })
  it('keeps the effort of the session when quick is off', async () => {
    s = stage(); s.auto = true; s.service.sessions.update(s.session, { effort: 'high' })
    await s.start(); s.say('One'); await s.until(() => answers().length === 1); await s.until(() => s.state() === 'listening')
    s.service.talk.set({ quick: false }); s.say('Two'); await s.until(() => answers().length === 2)
    expect(s.events().flatMap((e) => (e.type === 'answer.started' ? [e.effort] : []))).toEqual(['off', 'high']); expect(s.service.sessions.get(s.session).effort).toBe('high')
  })
})

describe('a question while talking', () => {
  const ASK = { questions: [{ question: 'Which colour?', options: [{ label: 'Red' }, { label: 'Green' }, { label: 'Blue' }] }, { question: 'Which size?', options: [{ label: 'Small' }, { label: 'Large' }] }] }
  it('is said by the app, ends the answer without another round, and takes what is said next for the answer', async () => {
    s = stage(); await s.start(); s.say(script([['ask_user', ASK]], 'Never written.'))
    await s.until(() => s.events().some((e) => e.type === 'answer.done')); await s.until(() => s.pieces.some((p) => p.text.includes('Red, Green or Blue?')))
    expect(s.pieces.map((p) => p.text).join(' ')).toBe('Which colour? Red, Green or Blue?')
    expect(s.events().filter((e) => e.type === 'tool.asked' && e.needsYou)).toEqual([]); expect(s.events().filter((e) => e.type === 'answer.step')).toHaveLength(1)
    expect(s.service.sessions.messages(s.session).at(-1)!.text).toBe('Which colour? Red, Green or Blue?')
    await s.until(() => s.state() === 'listening'); s.say('Green'); await s.until(() => s.events().filter((e) => e.type === 'answer.done').length === 2)
  })
})

describe('cutting in', () => {
  const four = script('One is here. Two is here. Three is here. Four is here.')
  it('stops the voice, and the model remembers only what was heard', async () => {
    s = stage(); await s.start(); s.say(four); await s.until(() => s.pieces.length === 3)
    s.service.talk.played({ id: 't', n: 0 }); await s.until(() => s.pieces.length === 4)
    s.say(script('Fine.')); await s.until(() => s.pieces.length === 5)
    expect(s.pushes.find(([t]) => t === 'talk.quiet')![1]).toEqual({ id: 't', upTo: 3 }); expect(s.pieces[4]!.text).toBe('Fine.')
    const m = s.service.sessions.messages(s.session)
    expect(m[1]).toMatchObject({ text: 'One is here. Two is here. Three is here. Four is here.', heard: 'One is here.' })
    const view = pieces_(s.events(), '', new Map()).map((p) => p.turn.content)
    expect(view[1]).toBe('One is here.'); expect(view[2]).toContain('I cut in'); expect(view.join()).not.toContain('Four is here. ')
  })
  it('stops an answer that is still being written', async () => {
    s = stage(); await s.start(); s.say('a long one'); await s.until(() => s.pieces.length >= 1)
    s.say(script('Now this.')); await s.until(() => s.pieces.some((p) => p.text === 'Now this.'))
    expect(answers()[0]).toMatch(/^answer\.stopped/); expect(asked()).toHaveLength(2)
    expect(s.events().find((e) => e.type === 'answer.heard')).toMatchObject({ text: '' })
  })
  it('goes on speaking after a short sound', async () => {
    s = stage(); await s.start(); s.say(four); await s.until(() => s.pieces.length === 3)
    s.words.push('mhm'); s.speak(190); await new Promise((r) => setTimeout(r, 80))
    expect(s.pushes.some(([t]) => t === 'talk.quiet')).toBe(false); expect(s.state()).toBe('speaking'); expect(asked()).toHaveLength(1)
  })
  it('hears nothing while the voice speaks when cutting in is off, but the button works', async () => {
    s = stage(); s.service.talk.set({ cutIn: false }); await s.start(); s.say(four); await s.until(() => s.pieces.length === 3)
    s.service.talk.played({ id: 't', n: 0 }); await s.until(() => s.pieces.length === 4); s.speak(2_000); await new Promise((r) => setTimeout(r, 80)); expect(s.pushes.some(([t]) => t === 'talk.quiet')).toBe(false); expect(s.heard).toHaveLength(1)
    s.service.talk.hush({ id: 't' }); await s.until(() => s.state() === 'listening'); await s.until(() => s.events().some((e) => e.type === 'answer.heard'))
    s.say(script('Again.')); await s.until(() => s.pieces.at(-1)!.text === 'Again.')
  })
  it('does not say a sentence that was being made when the person cut in', async () => {
    s = stage(); await s.start(); s.speaker.slow = 80; s.say(four); await s.until(() => s.pieces.length === 1); s.service.talk.played({ id: 't', n: 0 })
    s.service.talk.hush({ id: 't' }); await new Promise((r) => setTimeout(r, 250)); expect(s.pieces).toHaveLength(1)
    s.say(script('New.')); await s.until(() => s.pieces.length === 2); expect(s.pieces[1]!.text).toBe('New.')
  })
  it('writes nothing down about an answer that was heard to its end', async () => {
    s = stage(); s.auto = true; await s.start(); s.say(script('One. Two.')); await s.until(() => s.pieces.length === 2 && s.state() === 'listening')
    s.service.talk.hush({ id: 't' }); s.say(script('Three.')); await s.until(() => s.pieces.length === 3)
    expect(s.events().some((e) => e.type === 'answer.heard')).toBe(false)
  })
})

describe('tools and questions', () => {
  it('says once that it takes a while', async () => {
    s = stage({ limits: { tools: 30 } }); s.auto = true
    await s.start()
    const answer = 'a1', event = (e: object): void => s.service.talk.onEvent({ seq: 0, at: '', sessionId: s.session, ...e } as never)
    s.service.chat.send = (() => ({ messageId: answer, finished: new Promise(() => {}) })) as never
    const step = (tool: string) => event({ type: 'answer.step', messageId: answer, text: '', thinking: '', calls: [{ callId: 'c', tool, input: '{}' }], stats: {} })
    s.say('Look it up'); await s.until(() => s.state() === 'thinking' && s.pushes.some(([t]) => t === 'talk.heard')); await new Promise((r) => setTimeout(r, 10))
    step('web_search'); await s.until(() => s.pieces.length === 1); step('web_search'); await new Promise((r) => setTimeout(r, 90))
    expect(s.pieces.map((p) => p.text)).toEqual([LOOKING]); expect(WORKING).not.toBe(LOOKING)
    // A helper's steps are not the answer's own words, and other chats are none of ours.
    s.service.talk.onDelta({ sessionId: 'other', messageId: answer, text: 'Not here. ' }); s.service.talk.onDelta({ sessionId: s.session, messageId: 'other', text: 'Not here. ' })
    event({ type: 'answer.done', messageId: answer, text: 'Found it.\n```\nx\n```', thinking: 'Not this.', stats: {} }); await s.until(() => s.pieces.length === 3)
    expect(s.pieces.slice(1).map((p) => p.text)).toEqual(['Found it.', CODE])
  })
  it('never takes a spoken yes for a permission', async () => {
    s = stage(); s.auto = true; await s.start()
    const event = (e: object): void => s.service.talk.onEvent({ seq: 0, at: '', sessionId: s.session, ...e } as never), decided: unknown[] = []
    s.service.chat.send = (() => ({ messageId: 'a1', finished: new Promise(() => {}) })) as never
    s.service.chat.decide = ((...a: unknown[]) => { decided.push(a) }) as never
    let stops = 0; s.service.chat.stop = () => { stops++ }
    s.say('Delete it'); await s.until(() => s.pushes.some(([t]) => t === 'talk.heard')); await new Promise((r) => setTimeout(r, 10))
    event({ type: 'tool.asked', callId: 'c', messageId: 'a1', tool: 'run_command', input: {}, risk: 'risky', summary: '', needsYou: true })
    await s.until(() => s.pieces.length === 1); await s.until(() => s.state() === 'thinking'); expect(s.pieces[0]!.text).toBe(ASKS)
    s.say('Yes, always, do it'); await s.until(() => s.pieces.length === 2)
    expect(s.pieces[1]!.text).toBe(STILL); expect([decided, stops, s.heard.length <= 2]).toEqual([[], 0, true])
    expect(s.pushes.filter(([t]) => t === 'talk.heard')).toHaveLength(1)
    // The button still stops everything.
    s.service.talk.hush({ id: 't' }); await s.until(() => stops === 1)
  })
  it('does not stop something else that runs in the chat', async () => {
    s = stage(); s.auto = true; await s.start(); s.service.chat.working = () => true
    s.say('And now'); await s.until(() => s.pieces.length === 1); expect(s.pieces[0]!.text).toBe(BUSY); expect(asked()).toEqual([])
  })
})

describe('limits', () => {
  it('allows one talk at a time, and none when something is missing', async () => {
    s = stage(); s.missing = ['speech']
    await expect(s.service.talk.start({ id: 't', sessionId: s.session })).rejects.toThrow(/speech model/); expect(s.service.talk.status()).toMatchObject({ missing: ['speech'], now: null }); s.missing = []
    await expect(s.service.talk.start({ id: 't', sessionId: 'none' })).rejects.toThrow()
    await s.start(); await expect(s.service.talk.start({ id: 'u', sessionId: s.session })).rejects.toThrow(/already/)
    expect(() => s.service.talk.sound({ id: 'u', sound: '' })).toThrow(/over/); await expect(s.service.talk.remove()).rejects.toThrow(/End the talk/)
    expect(s.lent).toBe(1); s.service.talk.end({ id: 'u' }); expect(s.state()).toBe('listening'); s.service.talk.end({ id: 't' }); expect([s.state(), s.lent]).toEqual([null, 0])
  })
  it('refuses when the memory is short, unless the person chose to go past it', async () => {
    s = stage({ free: 1e9 }); await expect(s.service.talk.start({ id: 't', sessionId: s.session })).rejects.toThrow(/1\.3 GB/); expect([s.state(), s.lent, s.speaker.up]).toEqual([null, 0, 0])
    await s.ask['settings.set']({ overload: true }); await s.start(); expect(s.speaker.up).toBe(1)
  })
  it('ends when the window is gone, but not while muted', async () => {
    s = stage({ limits: { lost: 120 } }); await s.start(); s.service.talk.mute({ id: 't', muted: true }); expect(s.state()).toBe('muted')
    await new Promise((r) => setTimeout(r, 250)); expect(s.state()).toBe('muted'); s.service.talk.mute({ id: 't', muted: false }); await s.until(() => over()); expect(over()).toMatch(/microphone/)
  })
  it('ends after a long time without a word', async () => { s = stage({ limits: { quiet: 120 } }); await s.start(); const t = setInterval(() => { try { s.speak(0, 64) } catch { /* over */ } }, 20); await s.until(() => over()); clearInterval(t); expect(over()).toMatch(/Nobody/) })
  it('ends when the chat is deleted', async () => { s = stage(); await s.start(); await s.ask['sessions.delete']({ id: s.session }); expect([over(), s.state()]).toEqual(['This chat was deleted.', null]) })
  it.each(['start', 'hear', 'say'])('ends with a sentence when the voice breaks: %s', async (what) => {
    s = stage(); if (what === 'start') { s.speaker.broken = what; await s.service.talk.start({ id: 't', sessionId: s.session }) } else { await s.start(); s.speaker.broken = what; s.say(script('Hello.')) }
    await s.until(() => over()); expect(over()).toMatch(/voice|ear/); expect([s.state(), s.lent]).toEqual([null, 0])
    s.speaker.broken = null; await s.start('again')
  })
  it('ends when the model fails', async () => { s = stage(); await s.start(); s.say('please crash'); await s.until(() => over()); expect(over()!.length).toBeGreaterThan(10) })
  it('gives the memory back some time after the talk', async () => {
    s = stage({ limits: { rest: 60 } }); await s.start(); s.service.talk.end({ id: 't' }); await s.start('b'); await new Promise((r) => setTimeout(r, 120)); expect(s.speaker.stops).toBe(0)
    s.service.talk.end({ id: 'b' }); await s.until(() => s.speaker.stops === 1)
    expect(Buffer.from((await s.service.talk.sample({ speed: 1.4 })).sound, 'base64').length).toBeGreaterThan(1_000); await s.until(() => s.speaker.stops === 2)
  })
  it('reads a written answer out, sentence by sentence, and names what is only to look at', async () => {
    s = stage(); await s.start(); s.say(script('It is done.\n\n```js\nlet a = 1\n```\n\nHave a look.')); await s.until(() => answers().length === 1); const read = (n: number, messageId = m.id): Promise<{ sound: string } | null> => s.service.talk.read({ sessionId: s.session, messageId, n }), m = s.service.sessions.messages(s.session).at(-1)!
    await expect(read(0)).rejects.toThrow(/talk is going on/); s.service.talk.end({ id: 't' }); const before = s.speaker.said.length
    let n = 0; while (await read(n)) n++
    expect(n).toBeGreaterThan(1); expect(s.speaker.said.slice(before).join(' ')).not.toContain('let a'); expect(await read(0, 'nobody')).toBeNull()
  })
  it('hangs up without stopping the answer, and drops half a sentence when muted', async () => {
    s = stage(); await s.start(); s.words.push('secret'); s.speak(600, 0); await s.until(() => s.state() === 'hearing'); s.service.talk.mute({ id: 't', muted: true }); s.service.talk.mute({ id: 't', muted: false }); s.speak(0, 1_500); await new Promise((r) => setTimeout(r, 60)); expect(asked()).toEqual([])
    s.words.length = 0; s.say('a long one'); await s.until(() => s.pieces.length > 0); s.service.talk.end({ id: 't' }); await s.until(() => answers().length === 1); expect(answers()[0]).toMatch(/^answer\.done/)
  })
  it('goes on when the window never says that it played something', async () => {
    s = stage(); await s.start(); s.say(script('Hi. There.')); await s.until(() => s.pieces.length === 2)
    const now = Date.now; Date.now = () => now() + 8_000
    try { s.speak(0, 64); await s.until(() => s.state() === 'listening') } finally { Date.now = now }
  })
  it('keeps its settings, and takes only what fits', async () => { s = stage(); s.service.talk.set({ speed: 1.2 }); expect(s.service.talk.status().settings).toEqual({ speed: 1.2, cutIn: true, patience: 800, quick: true, byName: false, phrase: null }) })
})

describe('ending by voice', () => {
  const yes = ['Stop listening.', 'stop listening please', 'Can you stop listening now?', 'Close the live session.', 'End the talk.', 'Please end this conversation now.', 'Close the chat.', `Goodbye ${BRAND.name}.`, `Goodbye, ${BRAND.name}!`, 'Good bye.', 'Bye bye', 'Okay. Thank you. Goodbye.', 'Turn off the microphone.', 'Disable your microphone.', 'Can you mute the mic, please?', 'Turn the mic off, please.', 'Hang up.', 'Um, let\'s end the talk.', 'Hör auf zuzuhören.', 'Auf Wiedersehen!', 'Au revoir.']
  const no = ['Close the chat window in Chrome.', 'Close the chat, the one in Chrome.', 'Don\'t stop listening.', 'Do not end the talk.', 'How do I end the talk?', 'Stop.', 'Thank you.', 'Close the session in my browser and open a new one.', 'Turn off the microphone in Discord.', 'Disable your microphone settings page.', 'Mute the TV.', 'What does goodbye mean?', 'Write goodbye to Lena.', 'End the talk with a joke about birds.', 'Tell me how to turn off the microphone.', 'No.', '', 'Goodbye. And write that to Paul.', 'goodbye '.repeat(40)]
  it('knows a whole turn that means the end, and nothing longer', () => { for (const t of yes) expect(saysEnd(t), t).toBe(true); for (const t of no) expect(saysEnd(t), t).toBe(false) })
  it('says one word of goodbye, then it is over, and no model hears of it', async () => {
    s = stage(); await s.start(); s.say('Stop listening, please.'); await s.until(() => s.pieces.length === 1)
    expect(s.pieces[0]!.text).toBe(GOODBYE); expect(over()).toBeUndefined()
    // Whatever is said now is not heard any more.
    s.say('And one more thing'); await new Promise((r) => setTimeout(r, 30)); expect(s.heard).toHaveLength(1)
    s.service.talk.played({ id: 't', n: 0 }); await s.until(() => over()); expect(over()).toBe(ENDED); expect([s.state(), s.lent, asked()]).toEqual([null, 0, []])
  })
  it('ends for somebody else when the user asks for them by name, and says who comes next', async () => {
    s = stage(); const b = s.service.bots.add({ name: 'Robin', line: '', character: '', modelId: null, effort: null, speed: null, tools: [], memory: 'shared', permission: 'read-only', quiet: null, reads: [] }), others: unknown[] = []
    s.service.onPush((topic, data) => { if (topic === 'talk.over') others.push(data) })
    await s.start(); s.say('Let me talk to Robin, please.'); await s.until(() => s.pieces.length > 0 && /Robin/.test(s.pieces.map((p) => p.text).join(' ')))
    for (const p of s.pieces) s.service.talk.played({ id: 't', n: p.n })
    await s.until(() => others.length === 1); expect(others[0]).toMatchObject({ botId: b.id, why: `${ENDED} The next one is with Robin.` }); expect(asked()).toEqual([])
  })
  it('is over before anything is closed when the app ends during a goodbye', async () => {
    s = stage(); await s.start(); s.say('Stop listening, please.'); await s.until(() => s.pieces.length === 1)
    const { web } = s.service, close = web.close.bind(web); let during: unknown = 'not closed'
    web.close = () => { during = s.state(); close() }
    closed = s; await s.close(); expect(during).toBeNull()
  })
  it('cuts in on an answer, and works while a card waits, without answering it', async () => {
    s = stage(); await s.start(); s.say(script('Paris is nice. It rains today. Take a coat. Go out.')); await s.until(() => s.pieces.length === 3)
    s.say('Goodbye.'); await s.until(() => s.pieces.at(-1)!.text === GOODBYE); s.service.talk.played({ id: 't', n: s.pieces.at(-1)!.n }); await s.until(() => over())
    await s.close(); s = stage(); s.auto = true; await s.start(); const decided: unknown[] = []; let stops = 0
    s.service.chat.send = (() => ({ messageId: 'a1', finished: new Promise(() => {}) })) as never; s.service.chat.decide = ((...a: unknown[]) => { decided.push(a) }) as never; s.service.chat.stop = () => { stops++ }
    s.say('Delete it'); await s.until(() => s.pushes.some(([t]) => t === 'talk.heard')); await new Promise((r) => setTimeout(r, 10))
    s.service.talk.onEvent({ seq: 0, at: '', sessionId: s.session, type: 'tool.asked', callId: 'c', messageId: 'a1', tool: 'run_command', input: {}, risk: 'risky', summary: '', needsYou: true } as never)
    await s.until(() => s.pieces.length === 1); await s.until(() => s.state() === 'thinking'); s.say('Stop listening'); await s.until(() => over()); expect(s.pieces.at(-1)!.text).toBe(GOODBYE); expect([decided, stops]).toEqual([[], 0])
  })
  it('what is said while a card waits is kept nowhere', async () => {
    const lines: string[] = [], was = { log: console.log, warn: console.warn, error: console.error }, note = (...a: unknown[]): void => { lines.push(a.map(String).join(' ')) }, SECRET = 'My sister Quillonia is ill'
    s = stage(); s.auto = true; await s.start(); const sent: unknown[] = [], push: unknown[] = []; s.service.onPush((topic, data) => { push.push([topic, data]) })
    s.service.chat.send = ((...a: unknown[]) => { sent.push(a); return { messageId: 'a1', finished: new Promise(() => {}) } }) as never
    s.say('Delete it'); await s.until(() => sent.length === 1); await new Promise((r) => setTimeout(r, 10))
    s.service.talk.onEvent({ seq: 0, at: '', sessionId: s.session, type: 'tool.asked', callId: 'c', messageId: 'a1', tool: 'run_command', input: {}, risk: 'risky', summary: '', needsYou: true } as never)
    await s.until(() => s.pieces.length === 1); await s.until(() => s.state() === 'thinking')
    Object.assign(console, { log: note, warn: note, error: note })
    try { s.say(SECRET); await s.until(() => s.pieces.length === 2) } finally { Object.assign(console, was) }
    // It was heard, and found to be no goodbye. That is all.
    expect(s.pieces[1]!.text).toBe(STILL); expect(s.words).toEqual([]); expect(sent).toHaveLength(1)
    s.service.talk.onEvent({ seq: 0, at: '', sessionId: s.session, type: 'tool.answered', callId: 'c' } as never); await new Promise((r) => setTimeout(r, 30))
    for (const place of [push, s.events(), sent, lines, s.service.sessions.list()]) expect(JSON.stringify(place)).not.toContain('Quillonia')
    for (const f of readdirSync(s.folder, { recursive: true, withFileTypes: true })) if (f.isFile() && !f.name.endsWith('-shm')) expect(readFileSync(join(f.parentPath, f.name)).includes('Quillonia'), f.name).toBe(false)
  })
  it('the model can end it too, without a card, and its last words are not read', async () => {
    s = stage(); s.auto = true; await s.start(); s.say(script([['change_chat', { talk: 'end' }]], 'I will be quiet now.')); await s.until(() => over()); await s.until(() => answers().length === 1)
    expect(over()).toBe(ENDED); expect(s.pieces.map((p) => p.text)).toEqual([GOODBYE]); expect(s.events().some((e) => e.type === 'tool.asked' && e.needsYou)).toBe(false); expect(answers()[0]).toContain('I will be quiet now.')
  })
  it('ends also when the window never plays the goodbye', async () => { s = stage({ limits: { leave: 60 } }); await s.start(); s.say('Goodbye'); await s.until(() => over()); expect(over()).toBe(ENDED) })
})
it('loads another model right after the answer in which it was chosen, and says that it takes a moment', async () => {
  s = stage(); s.auto = true; await s.start(); await s.until(() => s.service.chat.busy === false)
  const warmed: string[] = [], event = (e: object): void => s.service.talk.onEvent({ seq: 0, at: '', sessionId: s.session, ...e } as never); let finish = (): void => {}
  s.service.chat.warm = (async (id: string) => { warmed.push(id) }) as never; s.service.chat.send = (() => ({ messageId: 'a1', finished: new Promise<void>((r) => { finish = r }) })) as never
  s.say('Switch to the other one'); await s.until(() => s.pushes.some(([t]) => t === 'talk.heard')); await new Promise((r) => setTimeout(r, 10))
  s.other('Second'); event({ type: 'answer.done', messageId: 'a1', text: 'Done.', thinking: '', stats: {} })
  await s.until(() => s.pieces.length === 2); expect(s.pieces.map((p) => p.text)).toEqual(['Done.', LOADS('Second')]); expect(warmed).toEqual([])
  finish(); await s.until(() => warmed.length === 1); expect(warmed).toEqual([s.session])
})
