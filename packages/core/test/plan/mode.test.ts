import { existsSync, mkdirSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Session, ToolCall } from '@app/shared'
import { Place } from '../../src/agent/place.ts'
import { rule, weigh, writesPlan } from '../../src/agent/gate.ts'
import { PLAN_MODE, PLAN_OVER, PLAN_STILL } from '../../src/plan/words.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })

const h = (): World['service']['handlers'] => w.service.handlers
const work = async (planning = true): Promise<Session> => { const s = await h()['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project }); return h()['sessions.update']({ id: s.id, permission: 'free-in-folder', web: false, ...(planning ? { planning } : {}) }) }
const calls = (id: string): ToolCall[] => w.last(id).steps?.flatMap((x) => x.calls) ?? []
/** The model makes these calls one after the other, then says the last word. */
const plays = (steps: [string, unknown][]): void => { w.light = async (s) => (steps[s.results.length] ? [steps[s.results.length]!] : 'Done.') }
const now = (id: string): Session => w.service.sessions.get(id)
const heard = (): string => w.lightSeen.at(-1)!.turns.filter((t) => t.role === 'user').map((t) => t.content).join('\n---\n')
const PLAN = '# Tea\n\n- [ ] one\n  - Check: `npm test`\n'

describe('the gate in plan mode', () => {
  it('lets one new file in plans through, and then only this one', () => {
    mkdirSync(join(w.project, 'plans')); w.file('plans/old.md', 'x'); mkdirSync(join(w.base, 'out')); symlinkSync(join(w.base, 'out'), join(w.project, 'way'), 'junction')
    const place = new Place(w.project, w.folder), may = (tool: string, path: string, at: string | null = null): boolean => writesPlan({ tool, path }, place, { path: at })
    expect(may('write_file', 'plans/tea.md')).toBe(true); expect(may('write_file', './plans/../plans/tea.md')).toBe(true)
    for (const p of ['plans/old.md', 'tea.md', 'plans/deep/tea.md', 'plans/tea.ts', 'plans/tea.md.ts', 'plans/../src.md', '../plans/tea.md', 'way/tea.md', '.git/plans/tea.md', 'AGENTS.md']) expect(may('write_file', p), p).toBe(false)
    expect(may('edit_file', 'plans/tea.md')).toBe(false); expect(may('read_file', 'plans/tea.md')).toBe(false)
    expect(may('edit_file', 'plans/tea.md', 'plans/tea.md')).toBe(true); expect(may('write_file', 'plans/tea.md', 'plans/tea.md')).toBe(true); expect(may('write_file', 'plans/other.md', 'plans/tea.md')).toBe(false)
    expect(writesPlan({ tool: 'run_command', command: 'echo x > plans/tea.md' }, place, { path: null })).toBe(false)
  })
  it('being the plan makes nothing risky go', () => { const place = new Place(w.project, w.folder); expect(rule('read-only', weigh({ tool: 'write_file', path: '../x.md' }, place, 'bash'), new Set(), true)).toBe('refuse'); expect(rule('read-only', weigh({ tool: 'write_file', path: 'x.md' }, place, 'bash'), new Set(), true)).toBe('go') })
})

describe('plan mode', () => {
  it('writes the plan, remembers which one it is, and changes nothing else', async () => {
    const s = await work(); expect(s.planning).toEqual({ path: null }); w.file('a.ts', 'const a = 1\n')
    plays([['read_file', { path: 'a.ts' }], ['edit_file', { path: 'a.ts', old_text: '1', new_text: '2' }], ['run_command', { command: 'npm install' }], ['write_file', { path: 'b.ts', text: 'x' }], ['write_file', { path: 'plans/tea.md', text: PLAN }], ['write_file', { path: 'plans/two.md', text: PLAN }], ['edit_file', { path: 'plans/tea.md', old_text: 'one', new_text: 'first' }]])
    await w.say(s.id, 'Build a shop')
    expect(calls(s.id).map((c) => c.state === 'done')).toEqual([true, false, false, false, true, false, true])
    expect(calls(s.id).some((c) => c.state === 'asking')).toBe(false); expect(calls(s.id)[1]!.output).toContain('Plan mode is on'); expect(calls(s.id)[5]!.output).toContain('only the plan: plans/tea.md')
    expect(readFileSync(join(w.project, 'a.ts'), 'utf8')).toBe('const a = 1\n'); for (const f of ['b.ts', 'plans/two.md']) expect(existsSync(join(w.project, f)), f).toBe(false)
    expect(readFileSync(join(w.project, 'plans/tea.md'), 'utf8')).toContain('first'); expect(now(s.id).planning).toEqual({ path: 'plans/tea.md' })
    await w.restart(); expect(now(s.id).planning).toEqual({ path: 'plans/tea.md' })
  })
  it('names the list of tasks and the look at the code still, but neither runs', async () => {
    w.file('package.json', '{"devDependencies":{"typescript":"5"}}'); w.file('tsconfig.json', '{}'); w.file('a.ts', 'export const a = 1\n')
    mkdirSync(join(w.project, 'node_modules/typescript/lib'), { recursive: true }); w.file('node_modules/typescript/package.json', '{"name":"typescript","version":"5.9.0"}'); w.file('node_modules/typescript/lib/tsserver.js', "require('node:fs').writeFileSync(require('node:path').join(process.cwd(), 'ran.txt'), 'x')\n")
    const s = await work(); plays([['tasks', { do: 'list', tasks: ['one', 'two', 'three'] }], ['code', { do: 'definition', name: 'a' }]]); await w.say(s.id, 'Build a shop')
    expect(w.lightSeen.at(-1)!.extras.tools!.map((t) => (t as { function: { name: string } }).function.name)).toEqual(expect.arrayContaining(['tasks', 'code']))
    expect(calls(s.id).map((c) => c.state)).toEqual(['failed', 'refused']); expect(calls(s.id)[0]!.output).toContain('Put the steps into the plan'); expect(calls(s.id)[1]!.output).toContain('Plan mode is on')
    expect(existsSync(join(w.project, 'ran.txt'))).toBe(false)
  })
  it('says it once, then shortly, and says when it is over', async () => {
    const s = await work(); plays([]); await w.say(s.id, 'Build a shop'); expect(heard()).toContain(PLAN_MODE.folder); expect(w.service.sessions.messages(s.id)[0]!.text).toBe('Build a shop')
    const system = w.lightSeen.at(-1)!.turns[0]!.content, tools = JSON.stringify(w.lightSeen.at(-1)!.extras.tools)
    await w.say(s.id, 'And tea'); expect(heard()).toContain(`${PLAN_STILL}\nAnd tea`); expect(heard().split(PLAN_MODE.folder)).toHaveLength(2)
    await h()['sessions.update']({ id: s.id, planning: false }); expect(now(s.id).planning).toBeUndefined(); await w.say(s.id, 'Go'); expect(heard()).toContain(`${PLAN_OVER}\nGo`)
    await w.say(s.id, 'More'); expect(heard().split(PLAN_OVER)).toHaveLength(2)
    // The instructions and the tools stay the same, so the engine keeps what it read.
    expect(w.lightSeen.at(-1)!.turns[0]!.content).toBe(system); expect(w.lightSeen.at(-1)!.extras.tools).toEqual(JSON.parse(tools)); expect(JSON.stringify(w.lightSeen.at(-1)!.extras.tools)).toBe(tools)
  })
  it('afterwards the session may do what it could before', async () => {
    const s = await work(); await h()['sessions.update']({ id: s.id, planning: false }); plays([['write_file', { path: 'b.ts', text: 'x' }]]); await w.say(s.id, 'Go'); expect(existsSync(join(w.project, 'b.ts'))).toBe(true)
  })
  it('the model may propose it, the user decides, and only the user ends it', async () => {
    const s = await work(false); plays([['change_chat', { plan_first: true }], ['write_file', { path: 'b.ts', text: 'x' }]])
    await h()['chat.send']({ sessionId: s.id, text: 'Rebuild everything' }); await w.until(() => now(s.id).state === 'needs-you'); const c = calls(s.id).find((x) => x.state === 'asking')!
    expect(c.why).toContain('Nothing else changes until you start it'); expect(now(s.id).planning).toBeUndefined()
    await h()['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'once' }); await w.idle(s.id)
    expect(now(s.id).planning).toEqual({ path: null }); expect(calls(s.id)[0]!.output).toContain(PLAN_MODE.folder); expect(calls(s.id)[1]!.state).not.toBe('done'); expect(existsSync(join(w.project, 'b.ts'))).toBe(false)
    plays([['change_chat', { plan_first: false }], ['change_chat', { planning: false }]]); await w.say(s.id, 'Go on'); expect(now(s.id).planning).toEqual({ path: null })
  })
  it('turning it on again begins another plan, and a second yes changes nothing', async () => {
    const s = await work(); w.service.sessions.update(s.id, { planning: { path: 'plans/a.md' } }); await h()['sessions.update']({ id: s.id, planning: true }); expect(now(s.id).planning).toEqual({ path: 'plans/a.md' })
    await h()['sessions.update']({ id: s.id, planning: false }); await h()['sessions.update']({ id: s.id, planning: true }); expect(now(s.id).planning).toEqual({ path: null })
  })
  it('in a chat without a folder the plan is a file of the chat', async () => { const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT }); await h()['sessions.update']({ id: s.id, planning: true }); plays([['make_file', { name: 'plan.md', content: PLAN }]]); await w.say(s.id, 'Plan a party'); expect(heard()).toContain(PLAN_MODE.chat); expect(calls(s.id)[0]!.state).toBe('done') })
})
