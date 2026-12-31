import { describe, expect, it } from 'vitest'
import { provenWords, type AppEvent, type EventBody } from '@app/shared'
import { provenBy } from '../../src/project/proven.ts'

let n = 0
const step = (tool: string, input: object, o: { ok?: boolean; output?: string; after?: string; no?: boolean } = {}): EventBody[] => {
  const callId = `c${n++}`
  return [
    { type: 'answer.step', messageId: 'a', text: 'All tests pass, I promise.', thinking: '', calls: [{ callId, tool, input: JSON.stringify(input) }], stats: {} as never }, ...(o.no ? [{ type: 'tool.answered', callId, decision: 'no', by: 'user' } as const] : []),
    ...(o.after ? [{ type: 'tool.saved', callId, before: 'x' }, { type: 'tool.saved', callId, before: 'x', after: o.after }] as const : []), { type: 'tool.done', callId, ok: o.ok ?? true, output: o.output ?? '' },
  ]
}
const run = (command: string, o?: Parameters<typeof step>[2]): EventBody[] => step('run_command', { command }, o), edit = (): EventBody[] => step('edit_file', { path: 'a.ts' }, { after: 'y' })
const of = (...all: EventBody[][]): ReturnType<typeof provenBy> => provenBy(all.flat().map((e, i) => ({ ...e, seq: i + 1, at: '', sessionId: 's' }) as AppEvent), [{ command: 'npm test', kind: 'tests' }, { command: 'npx tsc --noEmit', kind: 'types' }])
describe('what is proven', () => {
  it('goes by what ran after the last change, not by words', () => {
    expect(of(edit())).toEqual({ changed: true, ran: [], open: [{ command: 'npm test', kind: 'tests' }, { command: 'npx tsc --noEmit', kind: 'types' }] })
    const good = of(edit(), run('npm test', { output: ' Tests  13 passed (13)' })); expect(good.ran[0]).toMatchObject({ kind: 'tests', state: 'passed', tests: { passed: 13, all: 13 } }); expect(good.open.map((c) => c.kind)).toEqual(['types']); expect(provenWords(good.ran[0]!)).toBe('The tests pass. 13 of 13.')
    expect(of(edit(), run('npm test'), edit()).ran[0]!.state).toBe('old'); expect(of(run('npm test'), [{ type: 'project.taken', id: '1', path: 'a', before: 'x', after: 'y' }]).ran[0]!.state).toBe('old')
  })
  it('counts no run that can hide a failure, was refused or never ended', () => {
    expect(of(run('npm test || true')).ran).toEqual([]); expect(of(run('npm test | tail -3')).ran).toEqual([]); expect(of(run('npm test', { ok: false, output: 'The user said no.', no: true })).ran).toEqual([]); expect(of(run('npm test', { ok: false, output: 'It took too long.' })).ran).toEqual([])
    expect(of(run('npm test', { ok: false, output: 'x\n[It ended with code 1.]' })).ran[0]!.state).toBe('failed')
  })
  it('knows what a check leaves behind from what it writes anew', () => {
    expect(of(run('npm test'), run('npm run build', { after: 'z' })).ran.map((r) => r.state)).toEqual(['passed', 'passed']); expect(of(run('npx tsc --noEmit'), run('npx vitest run -u', { after: 'z' })).ran.map((r) => [r.kind, r.state])).toEqual([['tests', 'passed'], ['types', 'old']])
    expect(of(run('npm test'), run('node change.js', { after: 'z' })).ran[0]!.state).toBe('old')
  })
})
