import { describe, expect, it } from 'vitest'
import { brief, meant, narrow, sent, USE } from '../../src/engine/few.ts'
import { FRONT, WORK_FRONT } from '../../src/agent/later.ts'
import { described } from '../../src/agent/tools.ts'

const tools = described(['search', 'read_page', 'open_page', 'about_this_app', 'ask_user', 'set_schedule', 'remind_me', 'make_chart', 'change_app', 'make_bot', 'forget']), { tools: few, behind } = narrow(tools, FRONT)
describe('few tools in front, all others through one', () => {
  it('keeps what is needed most and names the rest in one line each', () => {
    expect(few.map((t) => t.function.name)).toEqual(['search', 'read_page', 'open_page', 'about_this_app', 'ask_user', USE])
    expect([...behind]).toEqual(['set_schedule', 'remind_me', 'make_chart', 'change_app', 'make_bot', 'forget'])
    const words = few.at(-1)!.function.description
    for (const n of behind) expect(words.split('\n').find((l) => l.startsWith(`${n}: `))!.length).toBeLessThan(110)
    expect(JSON.stringify(few).length).toBeLessThan(JSON.stringify(tools).length)
  })
  it('stays as it is when hardly anything would go behind it', () => { const some = tools.slice(0, 7); expect(narrow(some, FRONT).tools).toBe(some) })
  it('keeps what belongs to a talk with the app behind the one tool at work', () => {
    const all = described(['read_file', 'edit_file', 'run_command', 'open_page', 'about_this_app', 'remember', 'look_in_mine']), work = narrow(all, WORK_FRONT)
    expect(work.tools.map((t) => t.function.name)).toEqual(['read_file', 'edit_file', 'run_command', USE])
    expect([...work.behind]).toEqual(['open_page', 'about_this_app', 'remember', 'look_in_mine'])
    expect(narrow(all, FRONT).tools).toBe(all)
  })
  it('reads a call in every way a small model writes it', () => {
    const want = [{ id: '1', tool: 'change_app', input: '{"changes":[{"key":"web","value":false}]}' }], changes = [{ key: 'web', value: false }]
    for (const input of [{ name: 'change_app', input: { changes } }, { name: 'change_app', input: JSON.stringify({ changes }) }, { name: 'change_app', changes }, { tool: 'change_app', input: { changes } }]) expect(meant([{ id: '1', tool: USE, input: JSON.stringify(input) }], behind)).toEqual(want)
    expect(meant([{ id: '1', tool: USE, input: '{"name":"make_bot"}' }], behind)[0]).toMatchObject({ tool: 'make_bot', input: '{}' })
    expect(meant([{ id: '1', tool: 'search', input: '{"question":"x"}' }], behind)[0]!.tool).toBe('search')
  })
  it('shows earlier calls the way they have to be written now, and back again they are the same', () => {
    const call = { id: '1', type: 'function' as const, function: { name: 'forget', arguments: '{"numbers":[3]}' } }, [turn] = sent([{ role: 'assistant', content: '', tool_calls: [call] }], behind)
    expect(turn!.tool_calls![0]!.function).toEqual({ name: USE, arguments: '{"name":"forget","input":{"numbers":[3]}}' })
    expect(meant([{ id: '1', tool: USE, input: turn!.tool_calls![0]!.function.arguments }], behind)[0]).toEqual({ id: '1', tool: 'forget', input: '{"numbers":[3]}' })
  })
  it('makes one short line of what a tool says', () => {
    expect(brief('Sets up a new bot, only when the user asks for one. They see it first.')).toBe('Sets up a new bot, only when the user asks for one')
    expect(brief('x'.repeat(30) + ' ' + 'word '.repeat(40)).length).toBeLessThanOrEqual(90)
  })
})
