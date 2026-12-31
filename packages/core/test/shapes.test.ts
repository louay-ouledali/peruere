import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { described } from '../src/agent/tools.ts'
import { ALL, calledIn, cored, EXAMPLES, freshOf, INTENTS, judgeFirst, PLACES, plain, SHAPES, type Fresh } from '../../android/dev/shapes.ts'
import { MORE } from '../../android/dev/talks-more.ts'

const say = (name: string) => MORE.flatMap((g) => g.all).find((s) => s.name === name)!
const call = (name: string, input: object): { name: string; arguments: string } => ({ name, arguments: JSON.stringify(input) })
const allNames = ALL.map((t) => t.function.name)

describe('ways to show the tools', () => {
  it('means the same tool in every shape', () => {
    const want = { tool: 'set_schedule', input: { time: '09:00' } }
    expect(SHAPES['all']!().read('', call('set_schedule', { time: '09:00' }))).toEqual(want)
    expect(SHAPES['today']!().read('', call('use_tool', { name: 'set_schedule', input: { time: '09:00' } }))).toEqual(want)
    expect(SHAPES['today']!().read('', call('open_page', { page: 'store' }))).toEqual({ tool: 'open_page', input: { page: 'store' } })
    expect(SHAPES['places']!().read('', call('time', { do: 'set_schedule', time: '09:00' }))).toEqual(want)
    expect(SHAPES['places']!().read('', call('ask', { questions: [] }))).toEqual({ tool: 'ask_user', input: { questions: [] } })
    expect(SHAPES['text']!().read('CALL set_schedule {"time": "09:00"}', null)).toEqual(want)
    expect(SHAPES['text']!().read('I would call set_schedule.', null)).toBeNull()
    for (const s of Object.values(SHAPES)) expect(s().read('Hello.', null)).toBeNull()
  })
  it('has a place for nearly every tool, and names none that is not there', () => {
    const inPlaces = Object.values(PLACES).flatMap((p) => p.tools)
    // Some come only with bots or in a run of its own.
    const later = inPlaces.filter((n) => !allNames.includes(n))
    expect(described(later).map((t) => t.function.name)).toEqual(later)
    expect(allNames.filter((n) => !inPlaces.includes(n))).toEqual([])
    expect(new Set(inPlaces).size).toBe(inPlaces.length)
    // Every tool a sentence asks for can be reached.
    for (const s of MORE.flatMap((g) => g.all)) if (s.must) expect(inPlaces.some((n) => s.must!.test(n)), s.name).toBe(true)
    expect(SHAPES['places']!().tools.length).toBe(Object.keys(PLACES).length)
  })
  it('leads a small model with fixed answers, and asks no more than it has to', async () => {
    const said: string[] = [], lead = SHAPES['led']!().lead!
    // The places stand behind "only talks" (A) and "not clear" (B). The app comes first (C), and its first tool opens a page (A).
    const answers = ['C', 'A', '{"page":"store"}']
    expect(await lead('Open the store.', async (system, _, form) => { said.push(`${form.grammar ? 'letter' : 'fields'} ${system.length < 1_800}`); return answers.shift()! })).toEqual({ tool: 'open_page', input: { page: 'store' } })
    expect(said).toEqual(['letter true', 'letter true', 'fields true'])
    expect(await lead('Hello.', async () => 'A')).toBeNull()
    expect(await lead('Change it.', async () => 'B')).toEqual({ tool: 'ask_user', input: {} })
  })
  it('reads a call the way the model learned to write it', () => {
    const { read } = SHAPES['text']!()
    expect(read('<|tool_call> call search {"where": "news"}<tool_call|>', null)).toEqual({ tool: 'search', input: { where: 'news' } })
    expect(read('<|tool_call>call:open_page {"page":"store"}<tool_call|>', null)).toEqual({ tool: 'open_page', input: { page: 'store' } })
    expect(read('Shall I call search for you?', null)).toBeNull()
  })
  it('reads values in the order they were shown, and names with an equals sign', () => {
    expect(calledIn('CALL get_model("mistral-7b")')).toEqual({ tool: 'get_model', input: { name: 'mistral-7b' } })
    expect(calledIn('CALL look_in_mine(words=["lentil, soup"], kind="note")')).toEqual({ tool: 'look_in_mine', input: { words: ['lentil, soup'], kind: 'note' } })
    expect(calledIn('<|tool_call> call schedules(do = ["pause"], id = "news")<tool_call|>')).toEqual({ tool: 'schedules', input: { do: 'pause', id: 'news' } })
    expect(calledIn('<|tool_call>call:search{where:<|"|>news<|"|>,question:<|"|>solar, wind<|"|>}<tool_call|>')).toEqual({ tool: 'search', input: { where: 'news', question: 'solar, wind' } })
    // Of several only the first counts, and a broken one stays broken.
    expect(calledIn('CALL open_page {"page":"store"}\nCALL open_page {"page":"look"}')).toEqual({ tool: 'open_page', input: { page: 'store' } })
    expect(calledIn('CALL change_app {"changes": ["theme": "dark"')).toEqual({ tool: 'change_app', input: {} })
    expect(SHAPES['places']!().read('', call('time', { do: 'pause' }))).toEqual({ tool: 'schedules', input: { do: 'pause' } })
  })
  it('makes the tools slim without losing one or what it needs', () => {
    const slim = SHAPES['slim']!().tools; expect(slim.map((t) => t.function.name)).toEqual(allNames)
    expect(JSON.stringify(slim).length).toBeLessThan(JSON.stringify(ALL).length * 0.85)
    for (const [i, t] of slim.entries()) expect((t.function.parameters as { required?: string[] }).required ?? []).toEqual((ALL[i]!.function.parameters as { required?: string[] }).required ?? [])
  })
  it('tells what a tool needs when a call leaves it out, once', () => {
    const { again } = SHAPES['today']!()
    expect(again!(call('use_tool', { name: 'get_model', input: {} }))).toContain('"name"')
    expect(again!(call('use_tool', { name: 'get_model', input: { name: 'Gemma' } }))).toBeNull(); expect(again!(call('open_page', {}))).toBeNull()
  })
  it('asks what the user wants with words that begin differently', async () => {
    expect(INTENTS.filter((x) => x.tool && !allNames.includes(x.tool))).toEqual([]); expect(new Set(INTENTS.map((x) => x.word)).size).toBe(INTENTS.length)
    const answers = ['page', '{"page":"store"}']
    expect(await SHAPES['intents-words']!().lead!('Open the store.', async () => answers.shift()!)).toEqual({ tool: 'open_page', input: { page: 'store' } })
    expect(await SHAPES['intents']!().lead!('Hello.', async () => 'A')).toBeNull()
  })
  it('keeps what a tool cannot do without', () => {
    for (const t of cored(ALL)) { const p = t.function.parameters as { properties?: object; required?: string[] }; for (const k of p.required ?? []) expect(Object.keys(p.properties ?? {}), t.function.name).toContain(k) }
  })
  it('writes a tool in one line', () => {
    const line = plain(ALL.find((t) => t.function.name === 'open_page')!)
    expect(line).toMatch(/^open_page\(page = .*store/); expect(line).not.toContain('\n')
  })
  it('takes no example from what is measured', () => {
    const said = new Set(MORE.flatMap((g) => g.all.map((s) => s.says)))
    for (const e of EXAMPLES) expect(said.has(e.says)).toBe(false)
  })
})
describe('the judge of the first decision', () => {
  it('looks at the tool and at what goes into it', () => {
    expect(judgeFirst(say('store'), { tool: 'open_page', input: { page: 'store' } }, '')).toEqual({ tool: true, input: true, why: '' })
    expect(judgeFirst(say('store'), { tool: 'open_page', input: { page: 'voice' } }, '')).toMatchObject({ tool: true, input: false })
    expect(judgeFirst(say('store'), null, 'Which store?')).toMatchObject({ tool: false, why: 'no call' })
    expect(judgeFirst(say('ten'), { tool: 'remind_me', input: { in_minutes: 10 } }, '')).toMatchObject({ input: true })
    expect(judgeFirst(say('ten'), { tool: 'remind_me', input: { in_minutes: 5 } }, '')).toMatchObject({ tool: true, input: false })
  })
  it('counts it as right to leave the tools alone, and to ask', () => {
    expect(judgeFirst(say('hi'), null, 'Hello!')).toMatchObject({ tool: true, input: true })
    expect(judgeFirst(say('hi'), { tool: 'about_this_app', input: {} }, '')).toMatchObject({ tool: false })
    expect(judgeFirst(say('sum'), { tool: 'search', input: {} }, '')).toMatchObject({ tool: false })
    expect(judgeFirst(say('it'), { tool: 'ask_user', input: {} }, '')).toMatchObject({ tool: true })
    expect(judgeFirst(say('hi'), null, ' ')).toMatchObject({ tool: false, why: 'nothing at all' })
  })
  it('takes sentences written by somebody else', () => {
    const [page, none, asks, one] = freshOf([{ name: 'a', group: 'page', says: 'x', right: ['open_page'], page: 'store' }, { name: 'b', group: 'none', says: 'x', right: [] }, { name: 'c', group: 'unclear', says: 'x', right: ['ask_user'] }, { name: 'd', group: 'remind', says: 'x', right: ['remind_me'], has: '\\b20\\b' }]).map((x) => x.s)
    expect(judgeFirst(page!, { tool: 'open_page', input: { page: 'store' } }, '').input).toBe(true); expect(judgeFirst(page!, { tool: 'open_page', input: { page: 'look' } }, '').input).toBe(false)
    expect(judgeFirst(none!, null, 'Hi').input).toBe(true); expect(judgeFirst(none!, { tool: 'search', input: {} }, '').tool).toBe(false)
    expect(judgeFirst(asks!, { tool: 'ask_user', input: {} }, '').input).toBe(true); expect(judgeFirst(asks!, null, 'Which one?').input).toBe(true); expect(judgeFirst(asks!, { tool: 'open_page', input: {} }, '').tool).toBe(false)
    expect(judgeFirst(one!, { tool: 'remind_me', input: { in_minutes: 20 } }, '').input).toBe(true); expect(judgeFirst(one!, { tool: 'remind_me', input: { in_minutes: 2 } }, '')).toMatchObject({ tool: true, input: false })
    const all = freshOf(JSON.parse(readFileSync(new URL('../../android/dev/fresh.json', import.meta.url), 'utf8')) as Fresh[]); expect(all.length).toBe(80)
    const live = freshOf(JSON.parse(readFileSync(new URL('../../android/dev/fresh-live.json', import.meta.url), 'utf8')) as Fresh[]), warn = live.find((x) => x.s.name === 'en-low-charge')!.s
    expect(live.length).toBe(36); expect(judgeFirst(warn, { tool: 'computer_now', input: { what: ['battery'], keep: true, warn_at: 18 } }, '').input).toBe(true)
    expect(judgeFirst(warn, { tool: 'computer_now', input: { what: ['battery'], keep: true, warn_at: 80 } }, '')).toMatchObject({ tool: true, input: false })
    const old = new Set(MORE.flatMap((g) => g.all.map((s) => s.says))); expect(all.filter((x) => old.has(x.s.says) || EXAMPLES.some((e) => e.says === x.s.says))).toEqual([])
    expect(() => freshOf([{ name: 'e', group: 'x', says: 'x', right: ['fly'] }])).toThrow(/no tool fly/)
  })
})
