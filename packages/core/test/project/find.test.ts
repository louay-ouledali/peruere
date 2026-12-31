import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Place } from '../../src/agent/place.ts'
import { findIn, placesIn, replaceIn } from '../../src/project/find.ts'

let base: string, place: Place
const put = (name: string, text: string | Buffer = ''): void => { const at = join(place.root, name); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, text) }, raw = (name: string): string => readFileSync(join(place.root, name), 'utf8')
beforeEach(() => { base = mkdtempSync(join(tmpdir(), 'find-')); mkdirSync(join(base, 'p')); place = new Place(join(base, 'p')) })
afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) })
const { signal } = new AbortController(), kept: string[][] = [], save = async (names: string[], change: () => void): Promise<string> => { change(); kept.push(names); return 'way' }
describe('words in all files', () => {
  it('mean large letters too, when only small ones were typed', () => {
    expect(placesIn('  One one\r\nONE', 'one').places).toEqual([{ line: 1, col: 3, text: 'One one', from: 0, to: 3 }, { line: 1, col: 7, text: 'One one', from: 4, to: 7 }, { line: 2, col: 1, text: 'ONE', from: 0, to: 3 }]); expect(placesIn('One one ONE', 'One').all).toBe(1)
    expect(placesIn('a.b axb (a.b)', 'a.b').all).toBe(2); expect(placesIn('[x] $& \\d', '$& \\d').all).toBe(1); expect(placesIn('a\nb', 'a\nb').all).toBe(0); expect(placesIn('x x x', 'x', 2)).toMatchObject({ all: 3, places: [{}, {}] })
  })
  it('show the part of a long line in which they stand', () => { const [p] = placesIn(`${'a '.repeat(3_000)}needle${' b'.repeat(3_000)}`, 'needle').places; expect(p!.text.slice(p!.from, p!.to)).toBe('needle'); expect(p!.text.length).toBeLessThan(260); expect(p!.col).toBe(6_001) })
  it('come from every open file, code first', async () => {
    put('notes.md', 'needle\n'); put('z.ts', 'needle\n'); put('.env', 'needle=1'); put('node_modules/a.js', 'needle'); put('p.bin', Buffer.from([0, 1, 2])); const is = await findIn(place, 'needle', signal)
    expect(is.more).toBe(false); expect(is.files.map((f) => f.path)).toEqual(expect.arrayContaining(['z.ts', 'notes.md'])); expect(is.files).toHaveLength(2); expect(is.files[0]!.path).toBe('z.ts'); expect(await findIn(place, '  ', signal)).toEqual({ files: [], more: false })
  })
  it('end when another search begins', async () => { put('a.ts', 'x'); const c = new AbortController(); c.abort(); await expect(findIn(place, 'x', c.signal)).rejects.toThrow('Another search') })
})
describe('other words in their place', () => {
  it('in whole files and in single places, with every line end as it was', async () => {
    kept.length = 0; put('a.ts', 'One one\r\none\n'); put('b.ts', 'one one\n'); const { files } = await findIn(place, 'one', signal), mark = (p: string): string => files.find((f) => f.path === p)!.mark
    expect(await replaceIn(place, { words: 'one', to: '$& $1', only: [{ path: 'a.ts', mark: mark('a.ts') }, { path: 'b.ts', mark: mark('b.ts'), at: [{ line: 1, col: 5 }] }] }, save)).toEqual({ taken: 'way', places: 4, files: 2 })
    expect(raw('a.ts')).toBe('$& $1 $& $1\r\n$& $1\n'); expect(raw('b.ts')).toBe('one $& $1\n'); expect(kept).toEqual([['a.ts', 'b.ts']])
  })
  it('all or none', async () => {
    put('a.ts', 'one\n'); put('b.ts', 'one\n'); put('.env', 'one'); const { files } = await findIn(place, 'one', signal), only = files.map(({ path, mark }) => ({ path, mark })), r = { words: 'one', to: 'two', only }
    put('b.ts', 'one more\n'); await expect(replaceIn(place, r, save)).rejects.toThrow('changed since'); expect(raw('a.ts')).toBe('one\n')
    await expect(replaceIn(place, { ...r, only: [{ ...only[0]!, at: [{ line: 1, col: 2 }] }] }, save)).rejects.toThrow('changed since'); await expect(replaceIn(place, { ...r, only: [{ path: '.env', mark: 'x' }] }, save)).rejects.toThrow('changed since'); await expect(replaceIn(place, { ...r, only: [{ path: '../x', mark: '' }] }, save)).rejects.toThrow('changed since')
    await expect(replaceIn(place, { ...r, to: 'one', only: [only[0]!] }, save)).rejects.toThrow('different'); await expect(replaceIn(place, { ...r, to: 'a\nb', only: [only[0]!] }, save)).rejects.toThrow('one line')
  })
})
