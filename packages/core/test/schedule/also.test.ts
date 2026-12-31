import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Begins, Schedule, ScheduleInput } from '@app/shared'
import { Schedules, type SchedulesOptions } from '../../src/schedule/schedules.ts'

let folder: string, other: string, db: DatabaseSync, now: Date, printed: string, schedules: Schedules, programs: string[]
const begun: string[] = []
const options = (): SchedulesOptions => ({
  db, every: 0, now: () => now, onChange: () => {}, onNews: () => {}, busy: () => null, problem: () => null, look: () => ({ state: 'done' }),
  begin: async (s) => { begun.push(s.task); return { sessionId: `s${begun.length}`, messageId: `m${begun.length}` } },
  check: async () => ({ ok: true, output: printed }), programs: async () => programs,
})
const open = (): void => { schedules = new Schedules(options()); schedules.begin() }
const later = async (minutes = 6): Promise<void> => { now = new Date(now.getTime() + minutes * 60_000); await schedules.tick() }
const one = (): Schedule => schedules.list()[0]!
const input = (more: Partial<ScheduleInput> = {}): ScheduleInput => ({ title: 'Watch', task: 'Look.', when: { kind: 'days', every: 1, start: '2026-12-29', times: ['18:00'] }, kind: 'chat', folder: null, modelId: 'm1', effort: 'low', permission: 'ask-risky', web: false, into: 'new', missed: 'run', ...more })
const program: Begins = { kind: 'program', name: 'blender.exe', does: 'ends' }
const command = (words = 'node see.js'): Begins => ({ kind: 'check', command: words, folder, every: 5 })

beforeEach(() => {
  begun.length = 0; now = new Date(2026, 11, 29, 12, 0); printed = 'a'; programs = ['blender.exe']
  folder = mkdtempSync(join(tmpdir(), 'also-')); other = join(folder, 'in'); mkdirSync(other)
  writeFileSync(join(folder, 'see.js'), 'one')
  db = new DatabaseSync(':memory:'); open()
})
afterEach(() => { schedules.close(); db.close(); rmSync(folder, { recursive: true, force: true }) })

describe('more than one thing wakes it', () => {
  it('each by its own rules, besides the clock, and the card of it keeps the clock', async () => {
    schedules.add(input({ also: [program, command(), { kind: 'file', folder: other }] }))
    expect(one().next).not.toBeNull(); await later(0); expect(begun).toEqual([])
    programs = []; await later(); expect(begun).toHaveLength(1); expect(begun[0]).toContain('blender.exe has ended.')
    printed = 'b'; await later(); expect(begun).toHaveLength(2); expect(one().runs[0]!.by).toEqual(['When “node see.js” prints something new'])
    writeFileSync(join(other, 'new.pdf'), 'x'); await later(); await later(); expect(begun).toHaveLength(3); expect(begun[2]).toContain('"new.pdf"')
    now = new Date(2026, 11, 29, 18, 0); await schedules.tick(); expect(begun).toHaveLength(4); expect(one().runs[0]!.by).toEqual(['At its time'])
  })
  it('two at the same time make one run that names both, also the clock', async () => {
    schedules.add(input({ also: [program, command()] })); await later(0)
    programs = []; printed = 'b'; await later()
    expect(begun).toHaveLength(1); expect(one().runs).toHaveLength(1); expect(one().runs[0]!.by).toHaveLength(2); expect(begun[0]).toContain('more than one reason'); expect(begun[0]).toContain('blender.exe has ended.'); expect(begun[0]).toContain('> b')
    now = new Date(2026, 11, 29, 17, 59); programs = ['blender.exe']; await schedules.tick()
    now = new Date(2026, 11, 29, 18, 1); programs = []; await schedules.tick()
    expect(begun).toHaveLength(2); expect(one().runs.map((r) => r.state)).toEqual(['done', 'done']); expect(one().runs[0]!.by).toEqual(['When blender.exe ends', 'At its time'])
  })
  it('keeps every command behind its own yes', async () => {
    const s = schedules.add(input({ also: [command(), command('node see.js --two')] }))
    writeFileSync(join(folder, 'see.js'), 'changed'); await later()
    expect(one().on).toBe(false); expect(one().problem).toContain('script was changed')
    schedules.change(s.id, { on: true }); await later(); expect(one().on).toBe(true); expect(one().problem).toBeUndefined()
    // The same form again is no new yes.
    writeFileSync(join(folder, 'see.js'), 'again'); schedules.change(s.id, { also: [command(), command('node see.js --two')] })
    expect(one().on).toBe(false); expect(one().problem).toContain('script was changed')
  })
  it('a command changed behind the back of the user turns it off', async () => {
    schedules.add(input({ also: [command()] })); await later(0)
    schedules.close()
    const row = db.prepare('SELECT id, value FROM schedules').get() as { id: string; value: string }, kept = JSON.parse(row.value) as Schedule
    kept.also = [command('node other.js')]
    db.prepare('UPDATE schedules SET value = ? WHERE id = ?').run(JSON.stringify(kept), row.id); open(); await later()
    expect(one().on).toBe(false); expect(begun).toEqual([]); expect(one().problem).toContain('without your yes')
  })
  it('what one remembered stays when others come or go, also after a restart', async () => {
    const s = schedules.add(input({ begins: command() })); await later(0)
    schedules.change(s.id, { begins: null, also: [command()] }); printed = 'b'; await later(); expect(begun).toHaveLength(1)
    schedules.close(); open(); await later(); expect(begun).toHaveLength(1)
    schedules.change(s.id, { begins: command(), also: [] }); await later(); expect(begun).toHaveLength(1); expect(one().also).toBeUndefined()
  })
  it('says no to too many, twice the same and a circle', () => {
    expect(() => schedules.add(input({ also: [program, program] }))).toThrow('twice')
    expect(() => schedules.add(input({ also: ['a', 'b', 'c', 'd', 'e'].map((name): Begins => ({ kind: 'program', name, does: 'ends' })) }))).toThrow('4')
    const a = schedules.add(input()), b = schedules.add(input({ also: [{ kind: 'after', id: a.id }] }))
    expect(() => schedules.change(a.id, { also: [{ kind: 'after', id: b.id }] })).toThrow('again and again')
  })
})
