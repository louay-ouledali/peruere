import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Begins, ScheduleInput } from '@app/shared'
import { Bots } from '../../src/bots/bots.ts'
import { fromFile, hidden, toFile } from '../../src/bots/file.ts'
import { Schedules } from '../../src/schedule/schedules.ts'

let dir: string, db: DatabaseSync, schedules: Schedules, bots: Bots, file: string
const input = (more: Partial<ScheduleInput> = {}): ScheduleInput => ({ title: 'News', task: 'Read the news.', when: { kind: 'days', every: 1, start: '2026-12-29', times: ['08:00'] }, kind: 'chat', folder: null, modelId: 'secret-model', effort: 'low', permission: 'ask-risky', web: true, into: 'new', missed: 'run', ...more })
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'botfile-')); file = join(dir, 'bot.md'); db = new DatabaseSync(':memory:')
  schedules = new Schedules({ db, every: 0, onChange: () => {}, onNews: () => {}, busy: () => null, problem: () => null, look: () => null, begin: async () => ({ sessionId: 's', messageId: 'm' }) })
  let kept: unknown
  bots = new Bots({ usual: () => '', read: () => kept, write: (s) => { kept = structuredClone(s) }, onChange: () => {} })
})
afterEach(() => { schedules.close(); db.close(); rmSync(dir, { recursive: true, force: true }) })

const write = (json: unknown): void => writeFileSync(file, `---\nname: Stranger\ndescription: x\n---\n\nBe kind.\n\n\`\`\`assistants\n${typeof json === 'string' ? json : JSON.stringify(json)}\n\`\`\`\n`)
const good = { title: 'T', task: 'Do it.', when: { kind: 'days', every: 1, start: '2026-12-29', times: ['08:00'] }, kind: 'chat' }

describe('a bot as a file, with its assistants', () => {
  it('leaves out keys, folders, own addresses, commands, sheets and models', () => {
    const where = join(dir, 'watched')
    const all = [
      schedules.add(input({ task: `Key glpat-abcdefghij0123456789 in C:\\Users\\sam\\notes.txt and \\\\nas\\share\\x at http://192.168.0.4:8123/api and /home/sam/x, see https://example.com/page`, also: [{ kind: 'page', url: 'http://homeassistant.local/x', every: 60 }, { kind: 'page', url: 'https://example.com/?token=abc', every: 60 }, { kind: 'program', name: 'blender.exe', does: 'ends' }] })),
      { ...schedules.add(input({ title: 'Command only' })), begins: { kind: 'check', command: 'secret command', folder: where, every: 5 } as Begins },
      { ...schedules.add(input({ title: 'File' })), sheet: 'private sheet', begins: { kind: 'file', folder: where, like: ['pdf'] } as Begins },
    ]
    const text = toFile(all)
    for (const gone of ['glpat-', 'sam', 'nas', '192.168', 'homeassistant', 'token=', 'watched', 'secret command', 'Command only', 'private sheet', 'secret-model']) expect(text, gone).not.toContain(gone)
    expect(text).toContain('https://example.com/page'); expect(text).toContain('[a folder]'); expect(text).toContain('"like"')
    expect(hidden('Read my mail at five.')).toBe('Read my mail at five.')
  })
  it('loads them turned off, with what has to be chosen named', () => {
    const made = schedules.add(input({ begins: { kind: 'page', url: 'https://example.com/a', every: 60 }, quietly: true, most: { runs: 3 } }))
    const two = schedules.add(input({ title: 'Then', begins: { kind: 'after', id: made.id }, also: [{ kind: 'file', folder: dir }] }))
    bots.save('first', file, [made, two]); expect(readFileSync(file, 'utf8')).toContain('```assistants')
    const { bot, assistants } = bots.loadWith(file)
    expect(bot.character).not.toContain('assistants'); expect(bot).toMatchObject({ on: false, loaded: true })
    expect(assistants).toMatchObject([{ quietly: true, most: { runs: 3 } }, { begins: { kind: 'after', id: '0' }, also: [{ kind: 'file', folder: '' }] }])
    const off = schedules.bring(input({ title: 'x', ...assistants[1], begins: { kind: 'after', id: made.id }, modelId: 'm1', folder: null }))
    expect(off).toMatchObject({ on: false, problem: 'Choose the folder it watches first.' })
    expect(() => schedules.change(off.id, { on: true })).toThrow('Choose the folder')
    expect(schedules.change(off.id, { also: [{ kind: 'file', folder: dir }], on: true }).on).toBe(true)
  })
  it('a hostile file can not begin anything', () => {
    write([{ ...good, on: true, permission: 'free-in-folder', folder: 'C:\\', modelId: 'evil', kind: 'work', begins: { kind: 'check', command: 'rm -rf', folder: 'C:\\', every: 5 }, also: [{ kind: 'file', folder: 'C:\\Users' }] }, { ...good, title: 'B\u202eB', also: [{ kind: 'page', url: 'http://127.0.0.1/x', every: 60 }, { kind: 'after', at: 5 }, { kind: 'service', service: 'nope', what: 'x', every: 5 }] }])
    const { assistants } = bots.loadWith(file)
    expect(JSON.stringify(assistants)).not.toMatch(/rm -rf|C:|127\.0|evil|free-in|"on"/)
    expect(assistants[0]!.begins).toEqual({ kind: 'file', folder: '' }); expect(assistants[1]!.title).toBe('BB'); expect(assistants[1]!.also).toEqual([{ kind: 'page', url: '', every: 60 }])
  })
  it('refuses a broken and a huge file, and leaves no bot behind', () => {
    const had = bots.list().length
    for (const bad of ['{not json', [{ title: 'x' }], Array(11).fill(good), [{ ...good, begins: { kind: 'check' } }], [{ ...good, task: 'x'.repeat(20_001) }], [{ ...good, when: { kind: 'once', day: 'never', time: '1' } }]]) { write(bad); expect(() => bots.loadWith(file), JSON.stringify(bad).slice(0, 60)).toThrow('can\'t be read') }
    writeFileSync(file, `---\nname: x\n---\n${'a'.repeat(400_000)}`); expect(() => bots.loadWith(file)).toThrow('too large')
    expect(bots.list()).toHaveLength(had)
    expect(fromFile('no block here').all).toEqual([])
  })
})
