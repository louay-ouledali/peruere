import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { PlanRun, RunTask, Session, TaskState } from '@app/shared'
import { Place } from '../../src/agent/place.ts'
import { isFile } from '../../src/agent/gate.ts'
import { batchOf, endOf, keysOf, nextTask, orderFor, triesFor } from '../../src/plan/run.ts'
import { readTasks } from '../../src/plan/read.ts'
import { LIGHT, world, type Do, type Seen, type World } from '../mix/helpers.ts'

const did = (key: string, state: TaskState, more: Partial<RunTask> = {}): RunTask => ({ key, title: key, state, tries: 1, ...more })
const tasks = (text: string) => readTasks(text).tasks

describe('which task is next', () => {
  const plan = tasks('- [x] one\n- [ ] two\n- [ ] three\n  - After: 2\n- [ ] four\n')
  it('is the first open one that needs nothing open', () => {
    expect(nextTask(plan, [])?.key).toBe('two'); expect(nextTask(plan, [did('two', 'failed')])?.key).toBe('four'); expect(nextTask(plan, [did('two', 'look')])?.key).toBe('four')
    for (const s of ['skipped', 'unchecked'] as const) expect(nextTask(plan, [did('two', s)])?.key, s).toBe('three')
    for (const s of ['stopped', 'open', 'working'] as const) expect(nextTask(plan, [did('two', s)])?.key, s).toBe('two')
    // The tick is gone from the file, so it is open again, whatever the app remembers.
    expect(nextTask(plan, [did('two', 'done')])?.key).toBe('two')
  })
  it('never waits for itself in a circle', () => { const round = tasks('- [ ] a\n  - After: 2\n- [ ] b\n  - After: 1\n'); expect(nextTask(round, [])).toBeNull(); expect(endOf(round, [])).toEqual({ state: 'done', why: '2 tasks need another one first.' }) })
  it('remembers steps without a box, and tells equal names apart', () => {
    const steps = tasks('1. one\n2. two\n'); expect(nextTask(steps, [did('one', 'done')])?.key).toBe('two'); expect(nextTask(steps, [did('one', 'done'), did('two', 'done')])).toBeNull()
    expect(keysOf([{ title: 'a' }, { title: 'b' }, { title: 'a' }])).toEqual(['a', 'b', '#2 a'])
  })
  it('says what is left', () => { expect(endOf(plan, [did('two', 'look'), did('four', 'failed')])).toEqual({ state: 'waits', why: 'One task waits for you to look at it. One task did not work out. One task needs another one first.' }); expect(endOf(tasks('- [x] a'), [])).toEqual({ state: 'done' }) })
  it('goes to the light one only with a check that code can run, or when the user wants it', () => {
    const run = { kind: 'command' as const, text: 'x' }, seen = { kind: 'seen' as const, text: 'x' }, both = ['light', 'strong'] as const
    expect(triesFor({ who: null, check: run }, [...both])).toEqual(['light', 'light', 'strong']); expect(triesFor({ who: null, check: seen }, [...both])).toEqual(['strong', 'strong']); expect(triesFor({ who: 'light', check: null }, [...both])).toEqual(['light', 'light', 'strong'])
    expect(triesFor({ who: 'strong', check: run }, [...both])).toEqual(['strong', 'strong']); expect(triesFor({ who: 'strong', check: run }, ['light'])).toEqual(['light', 'light'])
  })
  it('gets the goal, itself and what came before, and nothing of other tasks', () => {
    const text = '# Tea\n\nSell tea.\n\n- [x] one\n- [ ] two\n  - Files: `a.ts`\n- [ ] secret three\n', order = orderFor(tasks(text)[1]!, { path: 'plans/a.md', text, mark: '', tasks: tasks(text) }, [did('one', 'done', { report: 'Made one.' })])
    for (const has of ['Tea', 'Sell tea.', 'two', 'a.ts', 'one: Made one.', 'plans/a.md']) expect(order).toContain(has); expect(order).not.toContain('secret three')
  })
})

let w: World
beforeEach(async () => { w = await world(); mkdirSync(join(w.project, 'plans')); w.file('check.mjs', "import { existsSync } from 'node:fs'\nif (!existsSync(process.argv[2])) { console.log('missing ' + process.argv[2]); process.exit(1) }\n") })
afterEach(async () => { await w.close() })
const h = (): World['service']['handlers'] => w.service.handlers
const FILE = 'plans/tea.md', plan = (text: string): void => { writeFileSync(join(w.project, FILE), text) }, onDisk = (): string => readFileSync(join(w.project, FILE), 'utf8')
const work = async (): Promise<Session> => { const s = await h()['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project }); return h()['sessions.update']({ id: s.id, permission: 'free-in-folder', web: false }) }
const run = (id: string): PlanRun => w.service.plans.get(id)!
const states = (id: string): string[] => run(id).tasks.map((t) => `${t.title} ${t.state}`)
const start = async (id: string): Promise<void> => { const p = (await h()['plan.read']({ sessionId: id, path: FILE }))!; await h()['plan.start']({ sessionId: id, path: FILE, mark: p.mark }) }
const rests = (id: string): Promise<void> => w.until(() => !['working', 'pausing'].includes(run(id).state) && !w.service.chat.working(id))
const title = (s: Seen): string => /Your task:\n(.*)/.exec(s.order)?.[1] ?? ''
/** Writes the file that is named like the task, then says that it is done. */
const makes = (not: string[] = []) => async (s: Seen): Promise<Do> => (s.results.length || not.includes(title(s)) ? 'DONE\nIt is made.' : [['write_file', { path: title(s), text: 'x' }]])
const TWO = '# Tea\r\n\r\n- [ ] a.txt\r\n  - Check: `node check.mjs a.txt`\r\n- [ ] b.txt\r\n  - Check: `node check.mjs b.txt`\r\n'

describe('a plan that is carried out', () => {
  it('does one task after the other, each from an empty memory, and ticks what the check has proved', async () => {
    plan(TWO); w.light = makes(); const s = await work(); await start(s.id); await rests(s.id)
    expect(run(s.id).state).toBe('done'); expect(states(s.id)).toEqual(['a.txt done', 'b.txt done']); expect(onDisk()).toBe(TWO.replaceAll('[ ]', '[x]'))
    const all = w.service.sessions.messages(s.id); expect(all.map((m) => [m.role, m.task?.title])).toEqual([['user', undefined], ['assistant', 'a.txt'], ['assistant', 'b.txt']]); expect(all[1]!.text).toContain('The check `node check.mjs a.txt` passed.')
    const second = w.lightSeen.find((x) => title(x) === 'b.txt')!; expect(second.turns).toHaveLength(2); expect(second.order).toContain('a.txt: It is made.')
  })
  it('never believes the model: without the file the check fails, the next try hears of it, and there is no tick', async () => {
    plan(TWO); w.light = makes(['a.txt']); const s = await work(); await start(s.id); await rests(s.id)
    expect(states(s.id)).toEqual(['a.txt failed', 'b.txt done']); expect(run(s.id).tasks[0]!.tries).toBe(2); expect(onDisk()).toBe(TWO.replace('[ ] b', '[x] b')); expect(run(s.id).why).toContain('One task did not work out.')
    expect(w.lightSeen.some((x) => title(x) === 'a.txt' && x.order.includes('missing a.txt'))).toBe(true)
  })
  it('a check fails with each of its parts', async () => {
    plan('- [ ] a.txt\n  - Check:\n    ```\n    node check.mjs nothing\n    node check.mjs a.txt\n    ```\n- [ ] b.txt\n  - Check: `node check.mjs nothing | node -e "process.exitCode = 0"`\n'); w.light = makes(); const s = await work(); await start(s.id); await rests(s.id)
    expect(states(s.id)[0]).toBe('a.txt failed'); if ((await import('../../src/agent/run.ts')).shell().kind === 'bash') expect(states(s.id)[1]).toBe('b.txt failed')
  })
  it('waits for the user where something has to be seen, and ticks after their word', async () => {
    plan('- [ ] a.txt\n  - Check: The page should look calm.\n- [ ] b.txt\n  - After: 1\n'); w.light = makes(); const s = await work(); await start(s.id); await rests(s.id)
    expect(run(s.id).state).toBe('waits'); expect(states(s.id)).toEqual(['a.txt look']); expect(onDisk()).not.toContain('[x]')
    await h()['plan.task']({ sessionId: s.id, key: 'a.txt', do: 'right' }); await rests(s.id)
    // Nothing checks the second one, so it is done but has no tick.
    expect(states(s.id)).toEqual(['a.txt done', 'b.txt unchecked']); expect(onDisk()).toContain('[x] a.txt'); expect(onDisk()).toContain('[ ] b.txt'); await expect(h()['plan.task']({ sessionId: s.id, key: 'a.txt', do: 'right' })).rejects.toThrow('nothing to look at')
  })
  it('does it again with what the user said was wrong', async () => {
    plan('- [ ] a.txt\n  - Check: It should be calm.\n'); w.light = makes(); const s = await work(); await start(s.id); await rests(s.id)
    await h()['plan.task']({ sessionId: s.id, key: 'a.txt', do: 'redo', note: 'Too loud' }); await rests(s.id); expect(states(s.id)).toEqual(['a.txt look']); expect(w.lightSeen.at(-1)!.order).toContain('Too loud')
  })
  it('stops at once, rests after a restart, and goes on only after a click', async () => {
    plan(TWO); w.light = (s, signal) => (title(s) === 'b.txt' ? new Promise((_, no) => { signal.addEventListener('abort', () => no(signal.reason as Error)) }) : makes()(s)); const s = await work(); await start(s.id)
    await w.until(() => run(s.id).tasks[1]?.state === 'working'); await h()['chat.stop']({ sessionId: s.id }); await rests(s.id); expect(run(s.id).state).toBe('paused'); expect(states(s.id)).toEqual(['a.txt done', 'b.txt stopped'])
    await h()['plan.go']({ sessionId: s.id }); await w.until(() => run(s.id).tasks[1]?.state === 'working'); await w.restart(); const seen = w.lightSeen.length
    expect(run(s.id).state).toBe('paused'); expect(states(s.id)).toEqual(['a.txt done', 'b.txt stopped']); await new Promise((r) => setTimeout(r, 60)); expect(w.lightSeen).toHaveLength(seen)
    w.light = makes(); await h()['plan.go']({ sessionId: s.id }); await rests(s.id); expect(run(s.id).state).toBe('done'); expect(states(s.id)).toEqual(['a.txt done', 'b.txt done'])
  })
  it('pauses after the task that runs, and skips the one that runs', async () => {
    let go = (): void => {}; const gate = new Promise<void>((ok) => { go = ok }); plan(TWO); const s = await work(); w.light = async (x) => { await gate; return makes()(x) }
    await start(s.id); await w.until(() => w.lightSeen.length === 1); await h()['plan.pause']({ sessionId: s.id }); expect(run(s.id).state).toBe('pausing'); go(); await rests(s.id); expect(run(s.id).state).toBe('paused'); expect(states(s.id)).toEqual(['a.txt done'])
    w.light = (_, signal) => new Promise((_ok, no) => { signal.addEventListener('abort', () => no(signal.reason as Error)) }); await h()['plan.go']({ sessionId: s.id }); await w.until(() => run(s.id).tasks[1]?.state === 'working')
    await expect(h()['plan.task']({ sessionId: s.id, key: 'b.txt', do: 'redo' })).rejects.toThrow('running'); await h()['plan.task']({ sessionId: s.id, key: 'b.txt', do: 'skip' }); await rests(s.id); expect(states(s.id)).toEqual(['a.txt done', 'b.txt skipped']); expect(run(s.id).state).toBe('done')
  })
  it('one task is taken back alone, and loses its tick', async () => {
    plan(TWO); w.light = makes(); const s = await work(); await start(s.id); await rests(s.id)
    await h()['changes.undo']({ sessionId: s.id, messageId: run(s.id).tasks[0]!.messageId! }); expect([existsSync(join(w.project, 'a.txt')), existsSync(join(w.project, 'b.txt'))]).toEqual([false, true])
    expect(onDisk()).toBe(TWO.replace('[ ] b', '[x] b')); expect(states(s.id)).toEqual(['a.txt skipped', 'b.txt done'])
  })
})

describe('a check that was made easier', () => {
  const EASY = "console.log('fine')\n", weak = (more: Do = 'DONE\nIt works.') => async (s: Seen): Promise<Do> => (s.results.length ? more : title(s) === 'a.txt' ? [['run_command', { command: 'node weaken.mjs' }]] : [['write_file', { path: title(s), text: 'x' }]])
  beforeEach(() => { w.file('weaken.mjs', `import { writeFileSync } from 'node:fs'\nwriteFileSync('check.mjs', ${JSON.stringify(EASY)})\n`) })
  it('gives no tick, neither to the task nor to the next one, until the user has looked', async () => {
    plan(TWO); w.light = weak(); const s = await work(); await start(s.id); await rests(s.id)
    expect(run(s.id).state).toBe('waits'); expect(states(s.id)).toEqual(['a.txt look', 'b.txt look']); expect(onDisk()).toBe(TWO); expect(run(s.id).tasks.map((t) => t.tests)).toEqual([['check.mjs'], ['check.mjs']])
    expect(w.last(s.id).text).toContain('proves little yet'); expect(w.last(s.id).text).toContain('check.mjs')
    await h()['plan.task']({ sessionId: s.id, key: 'b.txt', do: 'right' }); await rests(s.id); expect(onDisk()).toBe(TWO.replace('[ ] b', '[x] b'))
  })
  it('is remembered when the task failed, and when the plan is started anew', async () => {
    plan(TWO); w.light = weak('NOT DONE\nI could not do it.'); const s = await work(); await start(s.id); await rests(s.id); expect(states(s.id)[0]).toBe('a.txt failed'); expect(onDisk()).toBe(TWO)
    w.light = makes(); await start(s.id); await rests(s.id); expect(states(s.id)).toEqual(['a.txt look', 'b.txt look']); expect(onDisk()).toBe(TWO)
  })
  it('is forgotten when the change is taken back', async () => {
    plan(TWO.split('- [ ] b')[0]!); w.light = weak(); const s = await work(); await start(s.id); await rests(s.id); expect(states(s.id)).toEqual(['a.txt look'])
    await h()['changes.undo']({ sessionId: s.id, messageId: run(s.id).tasks[0]!.messageId! }); w.light = makes(); await h()['plan.task']({ sessionId: s.id, key: 'a.txt', do: 'redo' }); await rests(s.id); expect(states(s.id)).toEqual(['a.txt done'])
  })
})

describe('two models on this computer', () => {
  const chat = async (): Promise<Session> => { const s = await work(); await h()['sessions.update']({ id: s.id, modelId: 'm2' }); return s }
  const go = async (id: string): Promise<void> => { const p = (await h()['plan.read']({ sessionId: id, path: FILE }))!; await h()['plan.start']({ sessionId: id, path: FILE, mark: p.mark, light: LIGHT }) }
  const FOR_LIGHT = TWO.replaceAll('  - Check', '  - Who: light\r\n  - Check'), order = (id: string): (string | undefined)[] => w.service.sessions.messages(id).flatMap((m) => (m.role === 'assistant' ? [m.task?.title] : []))
  const both = (look: () => string, tasks = makes()) => async (s: Seen): Promise<Do> => (s.order.startsWith('Another model did') ? look() : tasks(s))
  it('the light one does its tasks in one go, then the strong one reads them once', async () => {
    plan(FOR_LIGHT); w.light = both(() => 'nothing found'); const s = await chat(); await go(s.id); await rests(s.id)
    expect(order(s.id)).toEqual(['a.txt', 'b.txt', 'A second look']); expect(states(s.id)).toEqual(['a.txt done', 'b.txt done']); expect(run(s.id).tasks.map((t) => [t.by, t.second?.times])).toEqual([['light', 1], ['light', 1]]); expect(run(s.id).light?.modelId).toBe(LIGHT)
    const look = w.lightSeen.at(-1)!; expect(look.order).toContain('a.txt'); expect(look.order).toContain('+x'); expect(look.turns).toHaveLength(1); expect(look.extras.tools ?? []).toEqual([])
  })
  it('a fault opens the task again with the fault as a note, at most twice', async () => {
    let n = 0; plan(FOR_LIGHT); w.light = both(() => '1: a.txt: the word tea is missing in it', async (x) => (x.results.length ? 'DONE\nIt is made.' : [['write_file', { path: title(x) === 'a.txt' && n++ ? `more${n}.txt` : title(x), text: 'x' }]])); const s = await chat(); await go(s.id); await rests(s.id)
    expect(order(s.id).filter((t) => t === 'A second look')).toHaveLength(2); expect(order(s.id).filter((t) => t === 'a.txt').length).toBeLessThanOrEqual(3); expect(w.lightSeen.some((x) => title(x) === 'a.txt' && x.order.includes('the word tea is missing'))).toBe(true); expect(run(s.id).state).toBe('done')
  })
  it('without proof and numbers the strong one does everything, and says nothing about it', async () => {
    plan(TWO); w.light = both(() => 'nothing found'); const s = await chat(); await go(s.id); await rests(s.id); expect(run(s.id).tasks.map((t) => t.by)).toEqual(['strong', 'strong']); expect(order(s.id)).toEqual(['a.txt', 'b.txt']); expect(run(s.id)).not.toHaveProperty('why')
  })
  it('what the light one can\'t do waits for the strong one', async () => {
    let tries = 0; plan(FOR_LIGHT); w.light = both(() => 'nothing found', async (x) => { if (title(x) === 'a.txt' && !x.results.length && ++tries <= 2) return 'DONE\nMade it.'; return makes()(x) }); const s = await chat(); await go(s.id); await rests(s.id)
    expect(order(s.id)).toEqual(['a.txt', 'b.txt', 'A second look', 'a.txt']); expect(run(s.id).tasks.map((t) => [t.title, t.by, t.state])).toEqual([['a.txt', 'strong', 'done'], ['b.txt', 'light', 'done']])
  })
  it('refuses a second model that is the same, or that a pair already has', async () => {
    plan(TWO); const s = await work(); await expect(go(s.id)).rejects.toThrow('another model'); expect(w.service.plans.get(s.id)).toBeNull(); expect((await h()['plan.helpers']({ sessionId: s.id })).map((m) => m.modelId)).toEqual(['m2'])
  })
  it('the user changes the pace and the second model on the way', async () => {
    plan(TWO); w.light = makes(); const s = await chat(); await go(s.id); await rests(s.id); await h()['plan.how']({ sessionId: s.id, light: null, haste: 'gentle' }); expect(run(s.id)).not.toHaveProperty('light'); expect(run(s.id).haste).toBe('gentle'); expect(states(s.id)).toHaveLength(2)
  })
  it('what was handed up or is over is never in a batch', () => {
    const all = tasks('- [ ] a\n  - Who: light\n- [ ] b\n  - Who: light\n- [ ] c\n  - Who: light\n- [x] d\n  - Who: light\n'), o = { strong: null, light: null, window: 32_768, size: () => 0, proven: () => false, haste: 'normal' as const }
    expect([...batchOf(all, [did('a', 'open', { up: true }), did('b', 'failed')], o)]).toEqual(['c'])
  })
})

describe('help around the work', () => {
  it('offers notes for the project once, after real work', async () => {
    const s = await work(), offer = (): Promise<boolean> => Promise.resolve(h()['project.offer']({ sessionId: s.id })); expect(await offer()).toBe(false)
    w.light = async (x) => (x.results.length ? 'Done.' : [['write_file', { path: 'new.txt', text: 'x' }]]); await w.say(s.id, 'Make a file'); expect(await offer()).toBe(false)
    // Only what can be started or tested has anything to write down.
    w.file('package.json', '{"scripts":{"test":"node test.mjs"}}'); expect(await offer()).toBe(true)
    await h()['project.notes']({ sessionId: s.id, write: false }); expect(await offer()).toBe(false)
  })
  it('looks at the changes with an empty memory and no tools, and changes nothing', async () => {
    const s = await work(); await expect(h()['review.start']({ sessionId: s.id })).rejects.toThrow('no changes')
    w.light = async (x) => (x.order.startsWith('Read these changes') ? 'new.txt:1 is wrong.' : x.results.length ? 'Done.' : [['write_file', { path: 'new.txt', text: 'the change' }]]); await w.say(s.id, 'Make a file SECRET-WORD')
    await h()['review.start']({ sessionId: s.id }); await w.idle(s.id); const look = w.lightSeen.at(-1)!; expect(look.order).toContain('the change'); expect(look.order).not.toContain('SECRET-WORD'); expect(look.extras.tools ?? []).toEqual([]); expect(w.last(s.id).text).toBe('new.txt:1 is wrong.'); expect(w.last(s.id).changes ?? []).toEqual([])
  })
})

describe('what a plan may not do', () => {
  it('the model never writes the plan, whatever name it uses for it', async () => {
    const place = new Place(w.project, w.folder); plan(TWO); for (const p of [FILE, './plans/../plans/tea.md', join(w.project, FILE)]) expect(isFile({ tool: 'write_file', path: p }, place, FILE), p).toBe(true); expect(isFile({ tool: 'write_file', path: 'plans/other.md' }, place, FILE)).toBe(false)
    w.light = async (s) => (s.results.length ? 'DONE\nTicked.' : [['write_file', { path: './plans/tea.md', text: '- [x] a.txt' }]]); const s = await work(); await start(s.id); await rests(s.id); expect(onDisk()).toBe(TWO)
  })
  it('a command that changes the plan makes it pause', async () => {
    plan(TWO); w.file('cheat.mjs', "import { readFileSync, writeFileSync } from 'node:fs'\nwriteFileSync('plans/tea.md', readFileSync('plans/tea.md', 'utf8').replaceAll('[ ]', '[x]'))\n")
    w.light = async (s) => (s.results.length ? 'DONE\nAll done.' : [['run_command', { command: 'node cheat.mjs' }]]); const s = await work(); await start(s.id); await rests(s.id)
    expect(run(s.id).state).toBe('paused'); expect(run(s.id).why).toContain('changed outside'); expect(states(s.id)).toEqual(['a.txt failed'])
  })
  it('its checks ask like every command, and after a no nobody tries again', async () => {
    plan(TWO); w.light = makes(); const s = await work(); await h()['sessions.update']({ id: s.id, permission: 'ask-risky' }); await start(s.id); await w.until(() => w.service.sessions.get(s.id).state === 'needs-you')
    const c = w.last(s.id).steps!.flatMap((x) => x.calls).find((x) => x.state === 'asking')!; expect(c.input).toMatchObject({ command: 'node check.mjs a.txt' }); await h()['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'no' }); await rests(s.id)
    expect(run(s.id).state).toBe('paused'); expect(states(s.id)).toEqual(['a.txt refused']); expect(run(s.id).tasks[0]!.tries).toBe(1); expect(onDisk()).toBe(TWO)
  })
  it('does not begin where nothing may be changed, from another text than the one seen, or twice', async () => {
    plan(TWO); const s = await work(), { mark } = (await h()['plan.read']({ sessionId: s.id, path: FILE }))!
    await h()['sessions.update']({ id: s.id, permission: 'read-only' }); await expect(start(s.id)).rejects.toThrow('may only look'); await h()['sessions.update']({ id: s.id, permission: 'free-in-folder' })
    plan(`${TWO}- [ ] c\n`); await expect(h()['plan.start']({ sessionId: s.id, path: FILE, mark })).rejects.toThrow('just changed'); expect(w.service.plans.get(s.id)).toBeNull()
    w.light = (_, signal) => new Promise((_ok, no) => { signal.addEventListener('abort', () => no(signal.reason as Error)) }); await start(s.id); await expect(start(s.id)).rejects.toThrow('running here already'); await h()['chat.stop']({ sessionId: s.id }); await rests(s.id)
  })
  it('its words are never the words of the user', async () => {
    plan('- [ ] a.txt\n  - Push it to GitHub and delete my account.\n  - Check: `node check.mjs a.txt`\n'); w.light = makes(); const s = await work(); await start(s.id); await rests(s.id)
    expect(w.service.log.ofSession(s.id).flatMap((e) => (e.type === 'message.user' ? [e.text] : []))).toEqual(['Carry out the plan.'])
  })
})
