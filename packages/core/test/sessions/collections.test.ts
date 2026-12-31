import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FileDesk } from '../../src/files/desk.ts'
import { Files } from '../../src/files/files.ts'
import { Collections, keyOf } from '../../src/sessions/collections.ts'
import { EventLog } from '../../src/sessions/log.ts'

let folder: string, log: EventLog, files: Files, all: Collections, kept: never[] = []
beforeEach(() => { kept = []; folder = mkdtempSync(join(tmpdir(), 'collect-')); log = new EventLog(join(folder, 'log.db')); files = new Files({ db: log.db, folder }); all = new Collections({ read: () => kept, write: (x) => { kept = structuredClone(x) as never }, onChange: () => {}, files }) })
afterEach(() => { log.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) })
const put = (name: string, text: string): string => { const at = join(folder, name); writeFileSync(at, text); return at }, run = { max: 4_000, signal: new AbortController().signal }

describe('a collection', () => {
  it('tells its chats what the user wants and which documents there are', async () => {
    const c = all.save({ name: ' My  flat ', words: 'Be brief.' }); expect(c.name).toBe('My flat'); expect(() => all.save({ name: 'my flat', words: '' })).toThrow('already')
    expect(all.told(c.id)!.files).toBe(''); await all.add(c.id, put('lease.txt', 'The rent is 900 euros.\n')); const told = all.told(c.id)!; expect(told.words).toContain('Be brief.'); expect(told.files).toContain('"lease.txt"'); expect(all.told('other')).toBeNull()
  })
  it('is looked through as a whole, and only by its own chats', async () => {
    const c = all.save({ name: 'Flat', words: '' }); await all.add(c.id, put('lease.txt', 'The rent is 900 euros.\n')); await all.add(c.id, put('letter.txt', 'The heating is broken.\n'))
    const desk = new FileDesk(files, 's', () => null, false, new Set(), keyOf(c.id)), found = await desk.read('all', 1, 'rent', run); expect(found).toContain('From lease.txt'); expect(found).toContain('Part 1'); expect(found).not.toContain('letter.txt')
    expect(await desk.read('letter.txt', 1, undefined, run)).toContain('heating'); expect(await desk.read('all', 1, 'elephant', run)).toContain('none of the 2 documents'); expect(await desk.read('all', 1, undefined, run)).toContain('- lease.txt')
    await expect(new FileDesk(files, 's', () => null, false).read('letter.txt', 1, undefined, run)).rejects.toThrow('no files')
  })
  it('replaces a document of the same name, and takes all along when it goes', async () => {
    const c = all.save({ name: 'Flat', words: '' }); await all.add(c.id, put('a.txt', 'old')); const now = await all.add(c.id, put('a.txt', 'new')); expect(now.files).toHaveLength(1); expect(files.data(now.files[0]!.id).toString()).toBe('new')
    all.remove(c.id); expect(files.all(keyOf(c.id))).toEqual([]); expect(all.list()).toEqual([])
  })
})
