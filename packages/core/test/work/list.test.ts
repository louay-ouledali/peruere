import { describe, expect, it } from 'vitest'
import type { AppEvent, WorkNote } from '@app/shared'
import { workPart } from '@app/shared'
import { WorkDesk } from '../../src/work/desk.ts'
import { asText, begin, changed, finished, listOf, several, titleIn, written } from '../../src/work/list.ts'
import { counted, doing, kindOfCommand, proves } from '../../src/work/words.ts'

const at = (s: number): Date => new Date(1_700_000_000_000 + s * 1_000), is = (l: WorkNote[]): string[] => l.map((t) => `${t.id} ${t.title} ${t.state}`)
const three = (): WorkNote[] => written([], ['1. Read it', '- [ ] Change it', 'Test it'], at(0), false)

describe('the list a model keeps', () => {
  it('begins with the first one, and goes on by itself', () => {
    expect(is(three())).toEqual(['1 Read it working', '2 Change it open', '3 Test it open'])
    const next = finished(three(), '1', false, false, at(40)); expect(is(next)).toEqual(['1 Read it done', '2 Change it working', '3 Test it open']); expect(next[0]).toMatchObject({ seconds: 40 }); expect(next[0]).not.toHaveProperty('since')
    expect(is(finished(three(), '1', true, true, at(1)))).toEqual(['1 Read it done', '2 Change it open', '3 Test it open'])
  })
  it('counts the time of a task that was put aside', () => { const l = begin(begin(three(), '2', at(10)), '1', at(20)); expect(l[1]).toMatchObject({ state: 'open', seconds: 10 }); expect(finished(l, '1', false, false, at(25))[0]).toMatchObject({ seconds: 15 }) })
  it('keeps what is done and what the user added when it is written anew', () => {
    let l = finished(three(), '1', false, false, at(1)); l = changed(l, { do: 'add', title: 'Call Mia' }, at(2))
    expect(is(written(l, ['Change it', 'Look at it'], at(3), true))).toEqual(['1 Read it done', '2 Change it working', '5 Look at it open', '4 Call Mia open'])
    expect(is(written(l, ['Something else'], at(3), false))).toEqual(['5 Something else working', '4 Call Mia open'])
  })
  it('refuses an empty list and one that is too long', () => { expect(() => written([], [' '], at(0), false)).toThrow('empty'); expect(() => written([], Array.from({ length: 50 }, (_, i) => `Step ${i}`), at(0), false)).toThrow('too many') })
  it('lets the user change what has not begun', () => {
    const l = finished(three(), '1', false, false, at(1))
    expect(is(changed(l, { do: 'move', id: '3', to: 1 }, at(2)))).toEqual(['1 Read it done', '2 Change it working', '3 Test it open'])
    const four = changed(l, { do: 'add', title: 'x\ny' }, at(2)); expect(is(changed(four, { do: 'move', id: '4', to: 3 }, at(2))).at(-2)).toBe('4 x y open')
    expect(is(changed(l, { do: 'skip', id: '2' }, at(2)))).toEqual(['1 Read it done', '2 Change it skipped', '3 Test it working'])
    expect(() => changed(l, { do: 'words', id: '1', title: 'New' }, at(2))).toThrow('done already'); expect(() => changed(l, { do: 'back', id: '3' }, at(2))).toThrow('not skipped')
  })
  it('takes the marks away that stand in front', () => { expect(['1) a', '- [x] a', '* a', '2024 report'].map(titleIn)).toEqual(['a', 'a', 'a', '2024 report']) })
  it('sees when several things are wanted', () => {
    for (const t of ['Add a page, fix the menu and write tests', '1. one\n2. two\n3. three', 'Erstelle eine Seite, ändere das Menü und teste es']) expect(several(t), t).toBe(true)
    for (const t of ['What is the capital of France?', 'Fix the typo', 'I like tea. It is good. Why is that?']) expect(several(t), t).toBe(false)
  })
  it('knows how far it is', () => { const l = three().map((t) => ({ ...t })); expect(workPart({ tasks: l })).toMatchObject({ part: 0.5 / 3, at: 1, all: 3 }) })
})

describe('what happens now, said by the app', () => {
  it('knows checks, and what can hide a failure', () => {
    expect(['npm test', 'npx vitest run', 'npx tsc --noEmit', 'npm run build', 'npm ci', 'ls'].map(kindOfCommand)).toEqual(['tests', 'tests', 'types', 'build', 'install', 'other'])
    expect(proves('npm test')).toBe(true); for (const c of ['npm test || true', 'npm test | tail', 'npm test; echo ok', 'npx vitest run --passWithNoTests']) expect(proves(c), c).toBe(false)
  })
  it('reads the count of tests', () => { expect(counted('      Tests  1 failed | 13 passed (14)\n')).toEqual({ passed: 13, all: 14 }); expect(counted('==== 1 failed, 2 passed in 0.12s ====')).toEqual({ passed: 2, all: 3 }); expect(counted('hello')).toBeNull() })
  it('says nothing once the answer is there', () => { expect(doing({ state: 'done', steps: [] })).toBe('') })
})

describe('the desk of one answer', () => {
  const world = () => {
    const events: AppEvent[] = []; let seq = 0
    const put = (e: object): void => { events.push({ seq: ++seq, at: at(seq).toISOString(), sessionId: 's', ...e } as AppEvent) }
    put({ type: 'answer.started', messageId: 'a', modelId: 'm', effort: 'low' })
    const desk = new WorkDesk({ messageId: 'a', events: () => events, write: put, now: () => at(seq + 1) })
    const call = (id: string, tool: string, input: object, ok = true): void => { put({ type: 'answer.step', messageId: 'a', text: '', thinking: '', calls: [{ callId: id, tool, input: JSON.stringify(input) }], stats: {} }); put({ type: 'tool.asked', callId: id, messageId: 'a', tool, input, risk: tool === 'tasks' ? 'read' : 'risky', summary: '' }); if (tool !== 'tasks') put({ type: 'tool.done', callId: id, ok, output: '' }); desk.saw(tool) }
    return { events, put, desk, call, list: () => listOf(events)! }
  }
  it('calls a task proven only when a check passed after the last change', () => {
    const w = world(); w.call('1', 'tasks', {}); w.desk.list(['a', 'b', 'c'])
    w.call('2', 'edit_file', { path: 'a' }); w.call('3', 'run_command', { command: 'npm test' }); w.call('4', 'tasks', {}); w.desk.done(undefined, '4'); expect(w.list().tasks[0]).toMatchObject({ state: 'done', proven: true })
    w.call('5', 'edit_file', { path: 'a' }); w.call('6', 'tasks', {}); w.desk.done(undefined, '6'); expect(w.list().tasks[1]).not.toHaveProperty('proven')
  })
  it('rests after the task when the user wants that', () => {
    const w = world(); w.call('1', 'tasks', {}); w.desk.list(['a', 'b']); const l = w.list(); w.put({ type: 'work.changed', messageId: 'a', tasks: l.tasks, by: 'user', stops: true })
    w.call('2', 'tasks', {}); expect(w.desk.done(undefined, '2')).toContain('stop here'); expect(w.desk.rests).toBe(true); expect(asText(w.list().tasks)).toBe('1. a, done\n2. b')
  })
  it('reminds once and never again', () => {
    const w = world(), asked = 'Add a page, fix the menu and write tests'; expect(w.desk.reminder(asked)).toBeNull(); w.call('1', 'edit_file', { path: 'a' }); expect(w.desk.reminder('Fix it')).toBeNull()
    expect(w.desk.reminder(asked)).toContain('Call tasks now'); w.call('2', 'edit_file', { path: 'a' }); expect(w.desk.reminder(asked)).toBeNull()
  })
})
