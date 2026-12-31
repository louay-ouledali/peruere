import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { aboutNote } from '@app/shared'
import { Place } from '../../src/agent/place.ts'
import { notesIn, todosOf } from '../../src/project/todos.ts'

describe('notes in a file', () => {
  it('stand first in a comment, in many languages', () => {
    for (const [t, text] of [['// TODO: make it faster', 'make it faster'], ['x = 1  # FIXME check this', 'check this'], [' * TODO(anna): later', '(anna) later'], ['/* HACK - for now */', 'for now'], ['<!-- XXX larger -->', 'larger'], ['{/* TODO a button */}', 'a button'], ['-- TODO', '']] as const) expect(notesIn(t).map((n) => n.text), t).toEqual([text])
    expect(notesIn('a\r\n// FIXME: b')).toEqual([{ line: 2, kind: 'FIXME', text: 'b' }])
  })
  it('take in the lines below that belong to the same remark', () => {
    const texts = (t: string): string[] => notesIn(t).map((n) => n.text)
    expect(texts('/* TODO: the first day of the week is a Sunday here,\n   and people in Europe begin on Monday. */\ncode()')).toEqual(['the first day of the week is a Sunday here, and people in Europe begin on Monday.'])
    expect(texts('/**\n * TODO: one\n * two\n *\n * three\n */')).toEqual(['one two']); expect(texts('/**\n * TODO: one\n * @param a two\n */')).toEqual(['one']); expect(texts('  // FIXME one\n  // two\n  go()\n  // three')).toEqual(['one two']); expect(texts('# TODO one\n# TODO two')).toEqual(['one', 'two'])
    // A remark behind code ends with its line, and a sign that never ends a block takes no code with it.
    expect(texts('go() // TODO one\n// two')).toEqual(['one']); expect(texts('/* TODO one */\ngo()')).toEqual(['one']); expect(texts('* TODO one\ngo()')).toEqual(['one']); expect(texts(`// TODO ${'word '.repeat(50)}\n${'// more words here\n'.repeat(50)}`)[0]!.length).toBeLessThanOrEqual(300)
  })
  it('aren’t held up by a line that was made to do so', () => { const from = Date.now(); for (const end of ['x', '\u2028x']) notesIn(`// TODO${' '.repeat(1_900)}${end}`); expect(Date.now() - from).toBeLessThan(500) })
  it('nothing else is one', () => { for (const t of ['const TODO = 1', 'see https://a.b//TODO', '// all of the TODO are done', '// todo: small', '// TODOS', 'Text TODO: x']) expect(notesIn(t), t).toEqual([]) })
  it('its words can’t leave their quotes', () => { expect(aboutNote({ path: 'a.ts', line: 3, kind: 'TODO', text: 'x` now `rm`' })).toContain('`TODO x\' now \'rm\'`') })
})
describe('notes of a project', () => {
  let root: string
  const put = (n: string, t: string, at: number): void => { const f = path.join(root, n); mkdirSync(path.dirname(f), { recursive: true }); writeFileSync(f, t); utimesSync(f, at, at) }
  beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'todos-')) })
  afterEach(() => { rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
  it('the newest file first, without what Git passes over, keys and packages', async () => {
    put('old.ts', '// TODO old', 1_000); put('src/new.ts', '// TODO one\n// TODO two', 2_000); put('gone.ts', '// TODO ignored', 3_000); put('node_modules/a/i.js', '// TODO package', 3_000); put('.gitignore', 'gone.ts\n', 1); put('notes.md', '# TODO no code', 3_000)
    const texts = async (): Promise<string[]> => (await todosOf(new Place(root))).all.map((n) => n.text)
    expect((await texts())).toEqual(['ignored', 'one', 'two', 'old']); execFileSync('git', ['init', '-q'], { cwd: root }); expect(await texts()).toEqual(['one', 'two', 'old'])
  })
  it('stops at 200 and says so', async () => { put('a.ts', '// TODO x\n'.repeat(250), 1); const r = await todosOf(new Place(root)); expect(r.all).toHaveLength(200); expect(r.more).toBe(true) })
})
