import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Ask } from '../../src/agent/code.ts'
import { Place } from '../../src/agent/place.ts'
import type { Fix, Knows } from '../../src/agent/server.ts'
import { changed, rename, usesOf, wordIn } from '../../src/project/uses.ts'

let base: string, place: Place
const put = (name: string, text = ''): string => { const at = join(place.root, name); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, text); return at }, raw = (name: string): string => readFileSync(join(place.root, name), 'utf8')
beforeEach(() => { base = mkdtempSync(join(tmpdir(), 'uses-')); mkdirSync(join(base, 'p')); place = new Place(join(base, 'p')) })
afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) })
const { signal } = new AbortController(), install = (): void => { put('node_modules/typescript/package.json', '{"version":"5.9.2"}'); put('node_modules/typescript/lib/tsserver.js') }
const stand = (o: Partial<Knows>): Ask => async (_ts, _root, _s, _signal, question) => question({ open: () => {}, definition: async () => [], uses: async () => [], rename: async () => [], names: async () => [], faults: async () => [], ...o })
const kept: string[][] = [], save = async (names: string[], change: () => void): Promise<string> => { change(); kept.push(names); return 'way' }

describe('where a name stands', () => {
  it('counts whole words only', () => {
    expect(wordIn('use(user) + $use\r\n  re.use', 'use')).toEqual([{ line: 1, col: 1, text: 'use(user) + $use' }, { line: 2, col: 6, text: 're.use' }])
    expect(wordIn('.big-box .box', 'box').map((w) => w.col)).toEqual([6, 11]); expect(wordIn('.big-box .box', 'big-box').map((w) => w.col)).toEqual([2]); expect(wordIn('$a a', '$a')).toHaveLength(1); expect(wordIn('größe', 'gr')).toEqual([])
  })
  it('takes the word where no TypeScript is, and says so', async () => {
    put('a.py', 'def first(): pass\n'); put('b/c.py', 'first()\n'); put('.env', 'first=1'); put('node_modules/x/a.py', 'first'); const u = await usesOf(place, { name: 'first' }, true, signal)
    expect(u).toMatchObject({ by: 'words', left: [], more: false, all: [{ path: 'a.py', line: 1, col: 5 }, { path: 'b/c.py', line: 1, col: 1 }] }); expect(Object.keys(u.marks)).toEqual(['a.py', 'b/c.py']); expect(u.can).toBeUndefined(); await expect(usesOf(place, { name: 'a b' }, true, signal)).rejects.toThrow('one name')
  })
  it('asks the TypeScript only when it may', async () => {
    install(); const a = put('a.ts', 'export const first = 1\n'); put('b.ts', 'const o = { first: 2 }\n'); let asked = 0
    const ask = stand({ rename: async (at, to) => { asked++; return [{ file: a, line: at.line, col: at.col, end: at.col + 5, text: to }] } })
    expect(await usesOf(place, { name: 'first' }, false, signal, ask)).toMatchObject({ by: 'words', can: true, all: [{}, {}] }); expect(asked).toBe(0)
    expect(await usesOf(place, { name: 'first', path: 'a.ts', line: 1 }, true, signal, ask)).toMatchObject({ by: 'code', all: [{ path: 'a.ts', line: 1, col: 14 }], from: { path: 'a.ts', line: 1, col: 14 }, left: ['b.ts'] })
  })
  it('says why something can’t be renamed, and falls back to the word when nobody answers', async () => {
    install(); const a = put('a.ts', 'first()\n'); const no = async (): Promise<Fix[]> => { throw new Error('You cannot rename this element.') }
    expect(await usesOf(place, { name: 'first' }, true, signal, stand({ rename: no, uses: async () => [{ file: a, line: 1, col: 1 }] }))).toMatchObject({ by: 'code', stuck: true, why: 'You cannot rename this element.', all: [{ path: 'a.ts' }] })
    const u = await usesOf(place, { name: 'first' }, true, signal, async () => { throw new Error('It took too long. Use search_files instead.') }); expect(u).toMatchObject({ by: 'words', why: 'It took too long. So only the word was looked for.' }); expect(u.stuck).toBeUndefined()
  })
})
describe('another name', () => {
  it('goes into all places at once, and leaves the rest of each file as it is', async () => {
    kept.length = 0; put('a.py', '\ufefffirst = 1\r\nfirst += first\r\n'); put('b.py', 'print(first)  # first\n'); const u = await usesOf(place, { name: 'first' }, true, signal), last = u.all.at(-1)!
    expect(await rename(place, { name: 'first', to: 'begin', marks: u.marks, without: [last] }, signal, save)).toEqual({ taken: 'way', places: 4, files: 2 }); expect(raw('a.py')).toBe('\ufeffbegin = 1\r\nbegin += begin\r\n'); expect(raw('b.py')).toBe('print(begin)  # first\n'); expect(kept).toEqual([['a.py', 'b.py']])
  })
  it('keeps the name of a field where TypeScript says so', async () => {
    install(); const a = put('a.ts', 'const first = 1\nexport default { first }\n'), ask = stand({ rename: async (_, to) => [{ file: a, line: 1, col: 7, end: 12, text: to }, { file: a, line: 2, col: 18, end: 23, text: `first: ${to}` }] }), u = await usesOf(place, { name: 'first' }, true, signal, ask)
    await rename(place, { name: 'first', to: 'begin', from: u.from!, marks: u.marks }, signal, save, ask); expect(raw('a.ts')).toBe('const begin = 1\nexport default { first: begin }\n')
  })
  it('changes nothing when a file is newer than the list, or was never shown', async () => {
    put('a.py', 'first\n'); put('b.py', 'first\n'); const u = await usesOf(place, { name: 'first' }, true, signal), r = { name: 'first', to: 'begin', marks: u.marks }
    put('b.py', 'first # new\n'); await expect(rename(place, r, signal, save)).rejects.toThrow('changed since'); expect(raw('a.py')).toBe('first\n'); put('b.py', 'first\n'); put('c.py', 'first\n'); await expect(rename(place, r, signal, save)).rejects.toThrow('changed since')
    // Also when it happens while the files are being kept.
    rmSync(join(place.root, 'c.py')); await expect(rename(place, r, signal, async (_, change) => { put('b.py', 'late\n'); change(); return 'way' })).rejects.toThrow('changed since'); expect(raw('a.py')).toBe('first\n')
  })
  it('asks once more when the new name stands there already, and refuses what is no name', async () => {
    put('a.py', 'first = begin\n'); const u = await usesOf(place, { name: 'first' }, true, signal), r = { name: 'first', to: 'begin', marks: u.marks }
    expect(await rename(place, r, signal, save)).toEqual({ places: 0, files: 0, clash: ['a.py'] }); expect(raw('a.py')).toBe('first = begin\n'); for (const to of ['first', 'a b', '1a', 'class', 'a-b', 'a;b']) await expect(rename(place, { ...r, to }, signal, save), to).rejects.toThrow(/name/)
    expect(await rename(place, { ...r, sure: true }, signal, save)).toMatchObject({ places: 1 }); expect(raw('a.py')).toBe('begin = begin\n')
  })
  it('leaves a file alone that Git ignores or that lies outside', async () => {
    install(); const a = put('a.ts', 'export const first = 1\n'), made = put('dist/a.d.ts', 'first\n'), out = join(base, 'b.ts'); writeFileSync(out, 'first\n')
    const ask = stand({ rename: async (_, to) => [{ file: a, line: 1, col: 14, end: 19, text: to }, { file: made, line: 1, col: 1, end: 6, text: to }, { file: out, line: 1, col: 1, end: 6, text: to }] }), u = await usesOf(place, { name: 'first' }, true, signal, ask)
    expect(u.all.map((x) => x.path)).toEqual(['a.ts']); expect(u.left).toContain('dist/a.d.ts'); expect(await rename(place, { name: 'first', to: 'begin', from: u.from!, marks: u.marks }, signal, save, ask)).toMatchObject({ places: 1, files: 1 }); expect(raw('dist/a.d.ts')).toBe('first\n'); expect(readFileSync(out, 'utf8')).toBe('first\n')
  })
  it('refuses a place that holds something else', () => { expect(changed('a b a', 'a', [{ line: 1, col: 1, end: 2, text: 'c' }, { line: 1, col: 1, end: 2, text: 'c' }, { line: 1, col: 5, end: 6, text: 'c' }])).toEqual({ text: 'c b c', places: 2 }); expect(() => changed('a b', 'a', [{ line: 1, col: 3, end: 4, text: 'c' }])).toThrow('nothing was renamed'); expect(() => changed('a b', 'a', [{ line: 9, col: 1, end: 2, text: 'c' }])).toThrow('nothing was renamed') })
})
