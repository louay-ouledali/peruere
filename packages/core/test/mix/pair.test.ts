import { readFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyEvent, type AppEvent, type Message } from '@app/shared'
import { near } from '../../src/mix/words.ts'
import { needsOwner } from '../../src/phone/allowed.ts'
import { give, LIGHT, reports, STRONG, world, type World } from './helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })
const h = () => w.service.handlers
const PLAN = { title: 'Say TWO', what: 'Change two to TWO in a.txt', where: 'a.txt', check: 'node -e "process.exit(0)"' }
const EDIT: [string, unknown] = ['edit_file', { path: 'a.txt', old_text: 'two', new_text: 'TWO' }], OK: [string, unknown] = ['run_command', { command: 'node -e "process.exit(0)"' }], BAD: [string, unknown] = ['run_command', { command: 'node -e "process.exit(3)"' }]

describe('choosing a pair', () => {
  it('fills in window and effort, keeps the strong one as the model of the session, and survives a restart', async () => {
    const s = await w.session()
    expect(s).toMatchObject({ modelId: STRONG, pair: { light: LIGHT, leaves: 'needed', limitUsd: null, contextTokens: expect.any(Number) } }); expect(s.pair!.contextTokens).toBeGreaterThanOrEqual(16_384); expect(['off', 'low']).toContain(s.pair!.effort)
    const next = await h()['sessions.update']({ id: s.id, pair: { light: LIGHT, limitUsd: 0.5 } }); expect(next.pair).toEqual({ ...s.pair, limitUsd: 0.5 })
    await w.restart(); expect(w.service.sessions.get(s.id).pair).toEqual(next.pair)
    expect(await h()['sessions.update']({ id: s.id, pair: null })).not.toHaveProperty('pair')
  })
  it('refuses what can\'t work, in words', async () => {
    const s = await w.session('chat', null), set = (o: object, modelId?: string) => h()['sessions.update']({ id: s.id, ...(modelId ? { modelId } : {}), pair: { light: LIGHT, ...o } })
    await expect(set({ light: STRONG })).rejects.toThrow('two different'); await expect(set({ light: 'gone' })).rejects.toThrow('no longer there'); await expect(set({}, 'm2')).rejects.toThrow('Both models run on this computer')
    await expect(set({ light: '@deepseek/deepseek-flash', leaves: 'words' })).rejects.toThrow('has to run here'); expect((await set({ light: '@deepseek/deepseek-flash' })).pair!.light).toBe('@deepseek/deepseek-flash')
    await expect(h()['chat.send']({ sessionId: (await w.session('chat', null)).id, text: 'x', to: 'light' })).rejects.toThrow('only one model')
  })
  it('ends when both would have to run here, and never quietly lets more leave', async () => {
    const s = await w.session('chat', { leaves: 'words' })
    expect((await h()['sessions.update']({ id: s.id, modelId: '@deepseek/deepseek-flash' })).pair!.leaves).toBe('words')
    expect(await h()['sessions.update']({ id: s.id, modelId: 'm2' })).not.toHaveProperty('pair')
  })
  it('a new session begins like the last one with this model, but not like one of a schedule, and not when it no longer goes', async () => {
    const make = async (modelId = STRONG, kind: 'chat' | 'work' = 'chat') => (await h()['sessions.create']({ kind, modelId })).pair
    expect(await make()).toBeUndefined()
    const s = await w.session('chat', { leaves: 'words', limitUsd: 2 }); expect(await make()).toEqual(s.pair); expect(await make(STRONG, 'work')).toBeUndefined(); expect(await make('@deepseek/deepseek-flash')).toBeUndefined()
    const planned = w.service.sessions.create({ kind: 'chat', modelId: STRONG, schedule: { id: 'x', title: 'Morning' } }); w.service.sessions.update(planned.id, { title: 'Morning' }); expect((await make())?.leaves).toBe('words')
    const one = await w.session('chat', null); w.service.sessions.update(one.id, { title: 'Alone' }); expect(await make()).toBeUndefined()
  })
  it('each piece knows the call it came from', async () => {
    const s = await w.session('work'); let n = 0; w.strong = () => (++n === 1 ? give({ title: 'One', what: 'Do one.' }, { title: 'Two', what: 'Do two.' }) : n === 2 ? give({ title: 'Three', what: 'Do three.' }) : 'Done.')
    const m = await w.say(s.id, 'Do three things.'), calls = m.steps!.flatMap((x) => x.calls).filter((c) => c.tool === 'give_work')
    expect(calls).toHaveLength(2); expect(m.mix!.pieces!.map((p) => [p.title, calls.findIndex((c) => c.id === p.call)])).toEqual([['One', 0], ['Two', 0], ['Three', 1]])
  })
  it('offers what goes together, those with a problem last', async () => {
    const all = await h()['pair.offers']({ modelId: STRONG }); expect(all[0]).toMatchObject({ here: true, leaves: ['needed', 'words'] }); expect(all.map((o) => o.modelId)).not.toContain(STRONG)
    const local = await h()['pair.offers']({ modelId: 'm2' }); expect(local[0]).toMatchObject({ here: false }); expect(local.at(-1)).toMatchObject({ modelId: LIGHT, problem: expect.stringContaining('Both') })
  })
  it('a phone may look, but needs the finger to change what leaves', () => { expect(needsOwner('pair.offers', {})).toBe(false); expect(needsOwner('sessions.update', { id: 'x', pair: null })).toBe(true); expect(needsOwner('chat.again', { sessionId: 'x', to: 'light' })).toBe(false) })
})

describe('in a chat', () => {
  it('sends easy messages to the light one and hard ones to the strong one, and says why and what it cost', async () => {
    const s = await w.session()
    const easy = await w.say(s.id, 'What is the capital of Peru?'); expect(easy).toMatchObject({ modelId: LIGHT, mix: { by: 'light', chosen: 'rule', why: expect.stringContaining('one fact') } }); expect(w.asks()).toHaveLength(0)
    expect(easy.stats).toMatchObject({ shares: [{ modelId: LIGHT, half: 'light', calls: 1, writtenTokens: 50 }] }); expect(easy.stats!.cost).toBeUndefined(); expect(easy.stats!.sentTo).toBeUndefined(); expect(easy.stats!.strongAloneUsd).toBeGreaterThan(0)
    const hard = await w.say(s.id, 'Why does bread rise? Compare yeast and sourdough.'); expect(hard).toMatchObject({ text: 'STRONG SAYS HI', modelId: STRONG, mix: { by: 'strong' }, stats: { sentTo: ['DeepSeek'], shares: [{ half: 'strong', cost: { usd: expect.any(Number) } }] } })
    expect(hard.stats!.strongAloneUsd).toBeCloseTo(hard.stats!.cost!.usd)
    // The strong one knows what the light one answered.
    expect(JSON.stringify(w.asks()[0])).toContain('The light one did it.')
  })
  it('sends one message or one more try to the other one', async () => {
    const s = await w.session()
    expect((await w.say(s.id, 'Hi', 'strong')).mix).toMatchObject({ by: 'strong', chosen: 'user' })
    await h()['chat.again']({ sessionId: s.id, to: 'light' }); await w.idle(s.id); expect(w.last(s.id)).toMatchObject({ modelId: LIGHT, mix: { by: 'light', chosen: 'user' } }); expect(w.service.sessions.messages(s.id)).toHaveLength(2)
    expect((await w.say(s.id, 'Hello')).mix).toMatchObject({ by: 'light', chosen: 'rule' })
  })
  it('the window builds the same messages from the events', async () => {
    const s = await w.session(); let live: Message[] = []
    w.service.onPush((topic, d) => { if (topic === 'event') live = applyEvent(live, d as AppEvent) })
    w.strong = (b) => (reports(b).length ? 'All good.' : give(PLAN)); await w.say(s.id, 'Why is the sky blue?')
    expect(live).toEqual(w.service.sessions.messages(s.id)); expect(live[1]!.mix!.pieces).toHaveLength(1)
  })
})

describe('in a folder', () => {
  beforeEach(() => { w.file('a.txt', 'one\ntwo\n') })
  const work = (...steps: (string | [string, unknown][])[]): void => { let i = 0; w.light = async () => steps[Math.min(i++, steps.length - 1)]! }
  const lead = (...pieces: unknown[]): void => { w.strong = (b) => (reports(b).length ? 'It is done.' : give(...pieces)) }
  const text = (): string => readFileSync(join(w.project, 'a.txt'), 'utf8')

  it('the strong one plans, the light one works with an empty memory, and only the report goes back', async () => {
    const s = await w.session('work'); lead(PLAN, { title: 'Look', what: 'Read a.txt and say how many lines it has' })
    work([['read_file', { path: 'a.txt' }]], [EDIT], [OK], 'DONE\nI changed one word.', [['read_file', { path: 'a.txt' }]], 'DONE\nIt has two lines.')
    const m = await w.say(s.id, 'Please make two loud')
    expect(m).toMatchObject({ state: 'done', text: 'It is done.', modelId: STRONG, changes: [{ path: 'a.txt' }], mix: { by: 'strong', chosen: 'app', pieces: [{ id: 'p1', state: 'done', by: 'light', tries: 1, report: 'I changed one word.', checked: { ok: true } }, { id: 'p2', state: 'done', report: 'It has two lines.' }] } }); expect(text()).toBe('one\nTWO\n')
    const [first, second] = w.asks(); expect(first!.tools!.map((t) => t.function.name)).toEqual(['give_work', 'ask_user', 'about_this_app', 'compact_memory', 'remember', 'forget', 'change_chat', 'open_page', 'get_model', 'change_app', 'make_bot', 'start_chat', 'look_in_mine', 'old_chats', 'my_notes', 'look_back']); expect(reports(second!)[0]).toMatch(/Piece 1, "Say TWO": done\.\nReport: I changed one word\.\nThe app saw: changed a\.txt; the last command worked\.\n\nPiece 2/)
    expect(JSON.stringify(second)).not.toContain('one\\\\ttwo'); expect(second!.messages.filter((x) => x.role === 'tool')).toHaveLength(1)
    // The second piece knows nothing of the first or of the chat.
    const last = w.lightSeen.at(-1)!; expect(last.order).toContain('how many lines'); expect(JSON.stringify(last.turns)).not.toContain('make two loud'); expect(JSON.stringify(last.turns)).not.toContain('Say TWO')
    expect(m.steps!.filter((x) => x.by === 'light').map((x) => x.piece)).toEqual(['p1', 'p1', 'p1', 'p2'])
    expect(m.stats!.shares).toMatchObject([{ half: 'strong', calls: 2 }, { half: 'light', calls: 6 }]); expect(m.stats!.strongAloneUsd!).toBeGreaterThan(m.stats!.cost!.usd)
    await h()['changes.undo']({ sessionId: s.id, messageId: m.id }); expect(text()).toBe('one\ntwo\n')
  })
  it('asks the user the same questions, and a no is not tried again', async () => {
    const s = await w.session('work'); await h()['sessions.update']({ id: s.id, permission: 'ask-always' }); lead(PLAN, { title: 'Later', what: 'x' })
    let n = 0; w.light = async () => (n++ ? 'NOT DONE\nThe user said no.' : [EDIT])
    await h()['chat.send']({ sessionId: s.id, text: 'go' }); await w.until(() => w.service.sessions.get(s.id).state === 'needs-you')
    const call = w.last(s.id).steps!.flatMap((x) => x.calls).find((c) => c.state === 'asking')!; expect(call.summary).toBe('Change a.txt')
    await h()['tools.answer']({ sessionId: s.id, callId: call.id, decision: 'no' }); await w.idle(s.id)
    expect(w.last(s.id).mix!.pieces).toMatchObject([{ state: 'refused', tries: 1 }, { state: 'stopped', tries: 0 }]); expect(n).toBe(2); expect(text()).toBe('one\ntwo\n'); expect(reports(w.asks()[1]!)[0]).toContain('the user said no')
  })
  it('a check that failed counts more than what the light one says, and after two tries the strong one does it', async () => {
    const s = await w.session('work'); let n = 0
    w.light = async () => ([[EDIT], [BAD], 'DONE\nAll works!', [BAD], 'DONE\nReally!'] as const)[n++] as never
    w.strong = (b) => (b.tools?.some((t) => t.function.name === 'edit_file') ? (reports(b).length ? 'DONE\nRepaired.' : [OK]) : reports(b).length ? 'Fine.' : give(PLAN))
    const m = await w.say(s.id, 'go'); expect(m.mix!.pieces).toMatchObject([{ state: 'done', by: 'strong', tries: 3, report: 'Repaired.' }])
    expect(w.lightSeen.find((x) => x.order.includes('tried before'))!.order).toContain('All works!'); expect(m.text).toBe('Fine.')
  })
  it('when only words may leave, a failed piece never reaches the strong one', async () => {
    const s = await w.session('work', { leaves: 'words' }); lead(PLAN); w.light = async () => 'NOT DONE\nNo idea.'
    expect((await w.say(s.id, 'go')).mix!.pieces).toMatchObject([{ state: 'failed', by: 'light', tries: 2 }]); expect(w.asks().some((a) => a.tools!.some((t) => ['edit_file', 'read_file', 'old_chats'].includes(t.function.name)))).toBe(false)
  })
  it('asks once for the check when it was left out', async () => {
    const s = await w.session('work'); lead(PLAN); work([['write_file', { path: 'b.js', text: '1' }]], 'DONE', [OK], 'DONE\nChecked now.')
    expect((await w.say(s.id, 'go')).mix!.pieces).toMatchObject([{ state: 'done', tries: 1, checked: { ok: true } }]); expect(w.lightSeen.some((x) => x.turns.at(-1)!.content.includes('nothing was run after that'))).toBe(true)
  })
  it('gets through a light one that repeats itself, breaks its calls, says nothing or fails', async () => {
    const s = await w.session('work', { leaves: 'words' }); lead(PLAN)
    w.light = async (x) => (x.turns.at(-1)!.content.startsWith('Stop using tools') ? 'I am stuck.' : [['read_file', { path: 'a.txt' }]]); expect((await w.say(s.id, 'one')).mix!.pieces).toMatchObject([{ state: 'failed', report: expect.stringContaining('repeated') }])
    w.light = async (x) => (x.results.length ? 'DONE\nOk.' : [['nonsense', '{broken'], ['read_file', '{"pa']]); expect((await w.say(s.id, 'two')).state).toBe('done')
    w.light = async () => ''; expect((await w.say(s.id, 'three')).mix!.pieces).toMatchObject([{ state: 'failed' }])
    w.light = async () => { throw new Error('The engine stopped.') }; expect((await w.say(s.id, 'four')).mix!.pieces).toMatchObject([{ state: 'failed', report: expect.stringContaining('The engine stopped') }])
  })
  it('tells the strong one short paths, never where the folder lies or who the user is', async () => {
    for (const leaves of ['needed', 'words'] as const) {
      const s = await w.session('work', { leaves }), full = join(w.project, 'a.txt'); w.file('a.txt', 'one\ntwo\n'); lead({ ...PLAN, check: '' })
      w.light = async (x) => (x.results.length ? `DONE\nChanged ${full} and ${full.replaceAll('\\', '/')} in ${w.project}` : [['edit_file', { path: full, old_text: 'two', new_text: 'TWO' }]])
      expect((await w.say(s.id, 'go')).mix!.pieces).toMatchObject([{ state: 'done' }]); const back = reports(w.asks().at(-1)!)[0]!; expect(back).toContain('changed a.txt'); expect(back).toMatch(/Changed a\.txt and a\.txt in \.\n/)
      await w.say(s.id, `And now ${full}?`); if (leaves === 'words') expect(JSON.stringify(w.asks().slice(-2))).not.toContain(basename(w.base))
    }
    expect(near('see C:/Users/Ann/x.txt and C:\\\\Users\\\\Ann\\\\y, C:/Users/Anna', null, 'C:\\Users\\Ann')).toBe('see ~/x.txt and ~/y, C:/Users/Anna'); expect(near('in /home/ann/shop/a.js', '/home/ann/shop')).toBe('in a.js')
  })
  it('a report that doesn\'t say whether the piece is done is asked about, and "I cannot find it" is not done', async () => {
    const s = await w.session('work', { leaves: 'words' }), asked = (x: { turns: { content: string }[] }) => x.turns.at(-1)!.content.startsWith('Is the piece done?'); lead({ title: 'Read', what: 'Read the notes' })
    w.light = async (x) => (asked(x) ? 'NOT DONE' : 'I cannot find notes.txt. Could you send it?'); expect((await w.say(s.id, 'one')).mix!.pieces).toMatchObject([{ state: 'failed', tries: 2, report: expect.stringContaining('I cannot find') }])
    w.light = async (x) => (asked(x) ? 'DONE' : 'It has two lines.'); expect((await w.say(s.id, 'two')).mix!.pieces).toMatchObject([{ state: 'done', tries: 1, report: 'It has two lines.' }])
    w.light = async () => 'Hm.'; expect((await w.say(s.id, 'three')).mix!.pieces).toMatchObject([{ state: 'failed', report: expect.stringContaining('did not say') }])
  })
  it('understands a plan in another form', async () => {
    const s = await w.session('work'); lead('unused')
    for (const input of ['{"tasks":["Read a.txt"]}', { task: 'Read a.txt', files: ['a.txt'], test: 'none' }, { pieces: '[{"what":"Read a.txt"}]' }, { plan: { description: 'Read a.txt', name: 'Read' } }]) {
      w.strong = (b) => (reports(b).length ? 'ok' : [['give_work', input]]); expect((await w.say(s.id, 'go')).mix!.pieces).toMatchObject([{ what: 'Read a.txt', state: 'done' }])
    }
    let n = 0; w.strong = () => (n++ ? 'ok' : [['give_work', { pieces: [] }]]); expect((await w.say(s.id, 'go')).mix!.pieces).toBeUndefined()
  })
  it('a stop in the middle of a piece ends all of it, and a crash leaves nothing open', async () => {
    const s = await w.session('work'); lead(PLAN, PLAN); w.light = (_, signal) => new Promise((_ok, no) => signal.addEventListener('abort', () => no(new Error('aborted'))))
    await h()['chat.send']({ sessionId: s.id, text: 'go' }); await w.until(() => w.lightSeen.length > 0); await h()['chat.stop']({ sessionId: s.id }); await w.idle(s.id)
    expect(w.last(s.id)).toMatchObject({ state: 'stopped', mix: { pieces: [{ state: 'stopped' }, { state: 'stopped' }] } }); expect(w.asks()).toHaveLength(1)
    await h()['chat.send']({ sessionId: s.id, text: 'go' }); await w.until(() => w.lightSeen.length > 1)
    await w.restart(); expect(w.last(s.id)).toMatchObject({ state: 'stopped', mix: { pieces: [{ state: 'stopped' }, { state: 'stopped' }] } }); expect(w.service.sessions.get(s.id).state).toBe('idle')
  })
  it('asked for by name, the strong one does the work itself', async () => {
    const s = await w.session('work'); w.strong = (b) => (reports(b).length ? 'Did it.' : [EDIT])
    expect(await w.say(s.id, 'go', 'strong')).toMatchObject({ text: 'Did it.', mix: { chosen: 'user' } }); expect(text()).toBe('one\nTWO\n'); expect(w.lightSeen).toHaveLength(0)
  })
})
