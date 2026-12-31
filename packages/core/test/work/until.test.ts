import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { applyEvent, untilWords, type AppEvent, type EventBody, type Message } from '@app/shared'
import { Place } from '../../src/agent/place.ts'
import { checksOf, faultOf, Rounds } from '../../src/work/until.ts'

const bad = (output: string) => ({ ok: false, refused: false, output }), good = { ok: true, refused: false, output: 'Tests  3 passed (3)' }
describe('until it is right', () => {
  it('goes on while something moves, and ends when it is right', () => {
    const r = new Rounds({ check: 'npm test', rounds: 5, minutes: 10 }); expect(r.heard(bad('Tests  2 failed | 1 passed (3)\nError: a is 1 (12 ms)'))).toBeNull(); expect(r.note()).toContain('check 1 of 5')
    expect(r.heard(bad('Tests  1 failed | 2 passed (3)\nError: a is 1 (15 ms)'))).toBeNull(); expect(r.state().passed).toEqual({ passed: 2, all: 3 }); expect(r.heard(good)).toBe('right'); expect(r.state('right', ['a.test.ts'])).toMatchObject({ round: 3, end: 'right', touched: ['a.test.ts'] })
  })
  it('ends at the same fault, at the limits, and at a no', () => {
    const u = { check: 'x', rounds: 2, minutes: 1 }, a = new Rounds(u); a.heard(bad('Error: x in 12 ms')); expect(a.heard(bad('Error: x in 90 ms'))).toBe('circles')
    const b = new Rounds(u); b.heard(bad('Error: x')); expect(b.heard(bad('Error: y'))).toBe('rounds'); expect(new Rounds(u).heard({ ok: false, refused: true, output: '' })).toBe('refused')
    let now = 0; const c = new Rounds(u, () => now); now = 61_000; expect(c.late).toBe(true); expect(c.heard(bad('Error: x'))).toBe('time')
  })
  it('tells faults apart by what they say, not by when they came', () => { expect(faultOf('ok\nError: a at 10:20:11')).toBe(faultOf('fine\nError: a at 11:00:00')); expect(faultOf('Error: 1 is not 2')).not.toBe(faultOf('Error: 1 is not 3')) })
  it('an answer that ends before it is right says so', () => {
    const e = (seq: number, b: EventBody): AppEvent => ({ ...b, seq, sessionId: 's', at: '' }), until = { check: 'x', rounds: 2, minutes: 1 }
    const all = [e(1, { type: 'message.user', messageId: 'u', text: 'q', from: 'window', until }), e(2, { type: 'answer.started', messageId: 'a', modelId: 'm', effort: 'low' }), e(3, { type: 'answer.until', messageId: 'a', until: { ...until, round: 1 } }), e(4, { type: 'answer.stopped', messageId: 'a', text: '', thinking: '' })].reduce<Message[]>(applyEvent, [])
    expect(all[0]!.until).toMatchObject(until); expect(all[1]!.until!.end).toBe('ended'); expect(untilWords(all[1]!.until!)).toContain('Not right yet')
  })
})
describe('what a project can check with', () => {
  let root: string
  beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'checks-')) }); afterEach(() => { rmSync(root, { recursive: true, force: true }) })
  it('comes from its own files', () => {
    expect(checksOf(new Place(root))).toEqual([]); writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run', 'test:watch': 'vitest', typecheck: 'tsc', build: 'vite build', dev: 'vite', 'a b': 'x', lint: 'eslint .' } }))
    expect(checksOf(new Place(root)).map((c) => c.command)).toEqual(['npm test', 'npm run typecheck', 'npm run build', 'npm run lint']); writeFileSync(path.join(root, 'pnpm-lock.yaml'), ''); expect(checksOf(new Place(root))[0]!.command).toBe('pnpm test')
    writeFileSync(path.join(root, 'package.json'), '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}'); mkdirSync(path.join(root, 'x')); writeFileSync(path.join(root, 'go.mod'), ''); expect(checksOf(new Place(root))).toEqual([{ command: 'go test ./...', kind: 'tests' }])
  })
})
