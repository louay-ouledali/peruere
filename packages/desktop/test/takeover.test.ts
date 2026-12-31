import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { markOf, Note, takePlace } from '../src/main/takeover.ts'

let folder: string, note: Note
const OPEN = process.platform === 'win32' ? 'lockfile' : 'SingletonLock', me = { mark: 'new', pid: 2 }
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'takeover-')); note = new Note(folder); writeFileSync(join(folder, OPEN), '') })
afterEach(() => { rmSync(folder, { recursive: true, force: true }) })
/** Time goes by without waiting. `then` is what the open app does after so many milliseconds. */
const world = (then: Record<number, () => void> = {}) => {
  let t = 0
  return { lock: vi.fn(() => true), ask: vi.fn(), sleep: (ms: number) => { t += ms; for (const [at, run] of Object.entries(then)) if (Number(at) <= t) { delete then[Number(at)]; run() } }, spent: () => t }
}
const leave = (): void => rmSync(join(folder, OPEN))

describe('a second start', () => {
  it('leaves the open window alone when it is the same build', () => {
    note.write({ pid: 1, mark: 'new' }); const w = world()
    expect(takePlace(note, me, w)).toBe(false); expect(w.lock).not.toHaveBeenCalled(); expect(w.spent()).toBe(0)
  })
  it('takes the place of another build as soon as that one is gone', () => {
    note.write({ pid: 1, mark: 'old' }); const w = world({ 1_000: leave })
    expect(takePlace(note, me, w)).toBe(true); expect(w.lock).toHaveBeenCalledOnce(); expect(w.ask).not.toHaveBeenCalled(); expect(w.spent()).toBeLessThan(1_500)
  })
  it('waits while the user decides, and until the work is done', () => {
    note.write({ pid: 1, mark: 'old' }); const w = world({ 200: () => note.write({ pid: 1, mark: 'old', stays: -2 }), 120_000: leave })
    expect(takePlace(note, me, w)).toBe(true); expect(w.ask).not.toHaveBeenCalled(); expect(w.spent()).toBeGreaterThanOrEqual(120_000)
  })
  it('gives up when the user keeps the open one, and not because of an answer to somebody else', () => {
    note.write({ pid: 1, mark: 'old', stays: 7 }); const w = world({ 1_000: () => note.write({ pid: 1, mark: 'old', stays: -2 }), 30_000: () => note.write({ pid: 1, mark: 'old', stays: 2 }) })
    expect(takePlace(note, me, w)).toBe(false); expect(w.lock).not.toHaveBeenCalled(); expect(w.spent()).toBeGreaterThan(29_000)
  })
  it('asks the user when the open one is too old to know about this, or hangs', () => {
    const w = world(); w.ask.mockImplementation(leave)
    expect(takePlace(note, me, w)).toBe(true); expect(w.ask).toHaveBeenCalledExactlyOnceWith('old')
    writeFileSync(join(folder, OPEN), ''); note.write({ pid: 1, mark: 'old' }); const x = world()
    expect(takePlace(note, me, x)).toBe(false); expect(x.ask.mock.calls).toEqual([['stuck'], ['stuck']])
  })
})
it('gives the same mark to the same build, and another to a changed one', () => {
  for (const [name, text] of [['a', 'x'], ['b', 'x'], ['c', 'y']]) { mkdirSync(join(folder, name!, 'main'), { recursive: true }); writeFileSync(join(folder, name!, 'main', 'index.js'), text!); writeFileSync(join(folder, name!, 'note.txt'), name!) }
  expect(markOf(join(folder, 'a'))).toBe(markOf(join(folder, 'b'))); expect(markOf(join(folder, 'a'))).not.toBe(markOf(join(folder, 'c')))
})
