import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EventBody } from '@app/shared'
import { SAID } from '../../src/mix/words.ts'
import { NO_KEY } from '../../src/mix/keys.ts'
import { give, LIGHT, reports, STRONG, world, type World } from './helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })
const h = () => w.service.handlers
const HARD = 'Why is that so? Explain it.', PIECE = { title: 'Read', what: 'Read a.txt and tell what it is about' }
const MARK = 'The heron stands on one leg beside the silver mill\nZQ-7741-KX\nMarta Feld, 91250\n', MARKS = /heron stands on one|silver mill|7741|Marta|91250/
const stats = { readTokens: 5, cachedTokens: 0, writtenTokens: 3, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
let n = 0
const past = (id: string, q: string, a: string): void => { const k = ++n; w.service.log.appendAll(([{ type: 'message.user', messageId: `u${k}`, text: q, from: 'window' }, { type: 'answer.started', messageId: `a${k}`, modelId: LIGHT, effort: 'low' }, { type: 'answer.done', messageId: `a${k}`, text: a, thinking: '', stats }] as EventBody[]).map((e) => [id, e])) }

describe('what leaves the computer', () => {
  beforeEach(() => { w.file('a.txt', MARK) })
  const quoting = async (x: { results: string[] }) => (x.results.length ? `DONE\nIt says: ${x.results.join(' ')}` : [['read_file', { path: 'a.txt' }]]) as never
  it('with words only: nothing of a marked file goes out, not from reports, notes, closing words, project notes or a later message', async () => {
    w.file('AGENTS.md', 'Always greet the purple walrus before lunch time')
    const s = await w.session('work', { leaves: 'words' })
    w.light = async (x) => (x.order.startsWith('Below is a chat') ? `Notes. ${MARK} purple walrus before lunch time` : x.results.length ? `DONE\nIt says: ${x.results.join(' ')} and greet the purple walrus before lunch` : [['read_file', { path: 'a.txt' }]])
    w.strong = (b) => (reports(b).length ? 'Read.' : give(PIECE))
    const m = await w.say(s.id, 'What is in a.txt?')
    // The user still sees everything.
    expect(m.mix!.pieces![0]!.report).toMatch('heron'); expect(w.sent()).toContain('[left out]')
    await w.say(s.id, 'Read it yourself', 'light'); await w.say(s.id, 'And now?')
    past(s.id, 'x '.repeat(2_000), 'y '.repeat(2_000)); past(s.id, 'more', 'words'); await h()['sessions.shorten']({ id: s.id }); await w.say(s.id, 'Go on')
    const next = await h()['sessions.fresh']({ id: s.id }); expect(next.pair).toEqual(s.pair); await w.say(next.id, 'Go on here')
    expect(w.asks().length).toBeGreaterThanOrEqual(8); expect(w.sent()).not.toMatch(MARKS); expect(w.sent()).not.toContain('purple walrus'); expect(w.sent()).toContain('Read it yourself')
  })
  it('with words only: work done before the pair was there stays here too, and so does an attached file', async () => {
    const s = await w.session('work', null)
    w.strong = () => 'no'; await h()['sessions.update']({ id: s.id, modelId: LIGHT }); w.light = quoting; await w.say(s.id, 'Read a.txt')
    await h()['sessions.update']({ id: s.id, modelId: STRONG, pair: { light: LIGHT, leaves: 'words' } })
    const file = await w.attach(s.id, 'secret plan.txt', 'Nobody knows that the orange boat sails at dawn')
    w.strong = () => 'I see.'; await h()['chat.send']({ sessionId: s.id, text: 'Look at this', files: [file.id] }); await w.idle(s.id)
    expect(w.last(s.id)).toMatchObject({ text: 'I see.' }); expect(w.last(s.id).stats).not.toHaveProperty('sentFiles')
    expect(w.sent()).toContain('secret plan.txt'); expect(w.sent()).not.toMatch(MARKS); expect(w.sent()).not.toContain('orange boat')
  })
  it('with everything the work needs: the report goes out as it is, but never the raw output', async () => {
    const s = await w.session('work'); w.light = async (x) => (x.results.length ? 'DONE\nThe heron stands on one leg.' : [['read_file', { path: 'a.txt' }]]); w.strong = (b) => (reports(b).length ? 'Read.' : give(PIECE))
    await w.say(s.id, 'What is in a.txt?'); expect(w.sent()).toContain('heron stands'); expect(w.sent()).not.toContain('91250')
  })
  it('keys never go out, not from the user, a file or a report, and a gap is never written into a file', async () => {
    const key = ['sk-', 'proj-', 'a8Fk29dLwq83Hf72Kd93Jf82'].join(''); w.file('.env.sample', `API=${key}\nrest=1`); w.file('b.txt', `pass ${key} end`)
    for (const leaves of ['needed', 'words'] as const) {
      const s = await w.session('work', { leaves }); w.light = async () => `DONE\nThe key is ${key}`; w.strong = (b) => (reports(b).length ? 'ok' : give(PIECE)); await w.say(s.id, `My key is ${key}`)
    }
    const s = await w.session('work'); w.strong = (b) => { const r = reports(b); return r.length === 0 ? [['read_file', { path: 'b.txt' }]] : r.length === 1 ? [['write_file', { path: 'b.txt', text: `pass ${NO_KEY} fin` }]] : 'ok' }
    await w.say(s.id, 'change it', 'strong'); expect(w.last(s.id).steps![1]!.calls[0]).toMatchObject({ state: 'failed', output: expect.stringContaining('A key was left out') })
    expect(w.sent()).not.toContain(key); expect(w.sent()).toContain(NO_KEY)
  })
})

describe('when the strong one is away', () => {
  it.each([
    ['credits', { status: 402, json: { error: { message: 'Insufficient' } } }], ['failed', { status: 500, json: {}, headers: { 'retry-after': '30' } }], ['failed', { status: 401, json: {} }], ['failed', { sse: [{ choices: [{ delta: { content: 'Half an ans' } }] }], cut: true }], ['failed', { sse: [{ choices: [{ delta: {}, finish_reason: 'stop' }] }] }],
  ] as const)('%s: the light one goes on alone, says so, and the next message asks the strong one again', async (why, said) => {
    const s = await w.session(); w.strong = () => said as never
    const m = await w.say(s.id, HARD); expect(m).toMatchObject({ state: 'done', text: 'DONE\nThe light one did it.', modelId: LIGHT, mix: { by: 'light', alone: { why, text: expect.stringMatching(/light model went on alone\. The strong one is asked again/) } } })
    // It said no, but it has read the words all the same.
    expect(m.stats!.sentTo).toEqual(['DeepSeek'])
    w.strong = () => 'Back again.'; expect((await w.say(s.id, HARD)).text).toBe('Back again.'); expect(w.last(s.id).mix!.alone).toBeUndefined()
  })
  it('without internet, in the middle of the work: what was done stays, and the light one finishes', async () => {
    w.file('a.txt', 'x'); const s = await w.session('work'); w.strong = () => give(PIECE); let closed = false
    w.light = async (x) => { if (!closed) { closed = true; await w.provider.close() } return x.turns.some((t) => t.role === 'tool') ? 'Finished without it.' : 'DONE\nRead.' }
    expect(await w.say(s.id, 'go')).toMatchObject({ text: 'Finished without it.', mix: { pieces: [{ state: 'done' }], alone: { why: 'away' } } })
    // Nobody there any more: not a word went out.
    expect((await w.say(s.id, HARD)).stats!.sentTo).toBeUndefined()
  })
  it('silence for too long counts as away', async () => {
    await w.close(); w = await world({ silence: 80 }); const s = await w.session(); w.strong = () => ({ sse: [], hang: true })
    const m = await w.say(s.id, HARD); expect(m.mix!.alone).toMatchObject({ why: 'failed' }); expect(m.stats!.sentTo).toEqual(['DeepSeek'])
  })
  it('a stop by the user is a stop, and the light one doesn\'t take over', async () => {
    const s = await w.session(); w.strong = () => ({ sse: [], hang: true }); await h()['chat.send']({ sessionId: s.id, text: HARD }); await w.until(() => w.asks().length > 0); await h()['chat.stop']({ sessionId: s.id }); await w.idle(s.id)
    expect(w.last(s.id)).toMatchObject({ state: 'stopped' }); expect(w.last(s.id).mix!.alone).toBeUndefined(); expect(w.lightSeen).toHaveLength(0)
  })
  it('without the light model nothing is sent at all', async () => {
    const s = await w.session('chat', { leaves: 'words' }); w.service.log.append(s.id, { type: 'session.settings', pair: { ...s.pair!, light: 'gone' } })
    await expect(w.say(s.id, HARD)).rejects.toThrow('no longer there'); expect(w.asks()).toHaveLength(0)
  })
})

describe('money', () => {
  it('stops the strong one at the limit of the session, counts what was spent, and other chats go on', async () => {
    const s = await w.session('chat', { limitUsd: 0.05 }); w.usage = { prompt_tokens: 20_000, completion_tokens: 1_000 }
    let m = await w.say(s.id, HARD); expect(m.mix!.alone).toBeUndefined()
    for (let i = 0; i < 4 && !m.mix!.alone; i++) m = await w.say(s.id, HARD)
    expect(m).toMatchObject({ state: 'done', modelId: LIGHT, mix: { alone: { why: 'limit', text: expect.stringContaining('$0.05') } } })
    const spent = await h()['pair.spent']({ sessionId: s.id }); expect(spent).toMatchObject({ limitUsd: 0.05, unpriced: 0 }); expect(spent.usd).toBeGreaterThan(0.02); const asked = w.asks().length
    await w.say(s.id, HARD); expect(w.asks()).toHaveLength(asked)
    await h()['sessions.update']({ id: s.id, pair: { light: LIGHT, limitUsd: 5 } }); expect((await w.say(s.id, HARD)).mix!.alone).toBeUndefined()
    expect(await h()['pair.spent']({ sessionId: (await w.session()).id })).toEqual({ usd: 0, unpriced: 0, limitUsd: null })
  })
  it('lets an answer write only as much as the rest of the limit pays for', async () => { const s = await w.session('chat', { limitUsd: 0.01 }); await w.say(s.id, HARD); expect(w.asks()[0]!.max_tokens).toBeLessThan(2_600) })
  it('the budget of the month still counts', async () => { await h()['settings.set']({ monthlyBudgetUsd: 0.0000001 }); const s = await w.session(); expect((await w.say(s.id, HARD)).mix!.alone).toMatchObject({ why: 'budget' }); expect(w.asks()).toHaveLength(0) })
})

describe('memory', () => {
  it('a fact from the first message is still there at the end, although the light one forgot it in its notes', async () => {
    const s = await w.session(); past(s.id, 'My boat is called Wanda and has a red sail.', 'Nice.')
    for (let i = 0; i < 40; i++) past(s.id, `Question number ${i}`, 'filler words here '.repeat(250))
    w.light = async (x) => (x.order.startsWith('Below is a chat') ? 'The user asked many questions.' : 'ok')
    await w.say(s.id, 'Why? And what is my boat called?')
    expect(w.last(s.id).notes![0]!.text).toContain(SAID); expect(JSON.stringify(w.asks().at(-1)!.messages)).toContain('boat is called Wanda'); expect(JSON.stringify(w.asks().at(-1)).length).toBeLessThan(120_000)
    // Notes come from the light one only, and it read everything, in parts.
    expect(w.asks()).toHaveLength(1); expect(w.lightSeen.map((x) => x.order).join()).toContain('Question number 20')
    await w.say(s.id, 'And what was its sail?', 'light'); expect(JSON.stringify(w.lightSeen.at(-1)!.turns)).toContain('red sail')
    const next = await h()['sessions.fresh']({ id: s.id }); const after = await h()['sessions.fresh']({ id: (await w.say(next.id, 'Why so?'), next.id) }); await w.say(after.id, 'Why? What is my boat called?'); expect(JSON.stringify(w.asks().at(-1))).toContain('boat is called Wanda')
  })
  it('the strong one never reads the steps of the light one, also after answers in between', async () => {
    w.file('a.txt', 'RAWOUTPUT'); const s = await w.session('work'); w.light = async (x) => (x.results.length ? 'Read it.' : [['read_file', { path: 'a.txt' }]]); await w.say(s.id, 'Read', 'light'); await w.say(s.id, HARD); expect(w.sent()).not.toContain('RAWOUTPUT'); expect(w.sent()).toContain('Read it.')
  })
})
