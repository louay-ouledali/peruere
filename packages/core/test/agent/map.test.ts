import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LIGHT, world } from '../mix/helpers.ts'
import { drawMap, findNamed, ignored, Maps, readNames, roomFor, type Known } from '../../src/agent/map.ts'
import { Place } from '../../src/agent/place.ts'
import { pieces } from '../../src/sessions/context.ts'
import { forStrong } from '../../src/mix/leave.ts'
import type { AppEvent } from '@app/shared'

const known = (all: Record<string, [names: string[], asks: string[]]>): Map<string, Known> => new Map(Object.entries(all).map(([f, [names, asks]]) => [f, { names, asks }]))
describe('names in files', () => {
  it('are found in the usual languages', () => {
    const cases: [string, string, string[]][] = [
      ['a.ts', "import { x } from './b.ts'\nexport async function one() {}\nexport class Two {}\nexport const three = 1\nfunction four() {}\n  function inner() {}\n", ['one', 'Two', 'three', 'four']], ['a.py', 'def one():\n  def inner(): pass\nclass Two:\n  def method(self): pass\nasync def three(): pass\ndef _hidden(): pass\n', ['one', 'Two', 'three']],
      ['a.go', 'func One() {}\nfunc (s *S) Two() {}\nfunc small() {}\ntype Three struct {}\n', ['One', 'Two', 'Three']], ['a.rs', 'pub fn one() {}\npub(crate) struct Two;\nfn three() {}\n', ['one', 'Two']], ['A.java', 'public final class One {\n  private enum Two { A }\n}\n', ['One']], ['a.c', 'int one(int a) {\n  if (a) {\n  }\n}\nstruct two {\n};\nint three(void);\n', ['one', 'two']], ['a.txt', 'function no() {}', []],
    ]
    for (const [file, text, names] of cases) expect(readNames(file, text).names, file).toEqual(names)
    expect(readNames('a.ts', "import a from '../lib/store.ts'\nconst b = require('./util')\n").asks).toEqual(['store', 'util']); expect(readNames('a.py', 'from app.models import User\n').asks).toContain('models')
  })
  it('take no time in a file made to be slow', () => { const from = Date.now(); for (const f of ['a.c', 'A.java', 'a.ts', 'a.rs']) readNames(f, `${'a '.repeat(40_000)}\n${' \n'.repeat(40_000)}${'x('.repeat(20_000)}`); expect(Date.now() - from).toBeLessThan(3_000) })
})

describe('the map', () => {
  it('names what others need most first, and tests not at all', () => {
    const all = known({ 'src/a.ts': [['a'], ['store']], 'src/b.ts': [['b'], ['store']], 'src/store.ts': [['open', 'save'], []], 'test/store.test.ts': [['t'], ['store']], 'src/main.ts': [['run'], ['a']] }), map = drawMap([...all.keys(), 'README.md'], all, ['test', 'build'])
    expect(map.indexOf('src/store.ts: open, save')).toBeGreaterThan(0); expect(map.indexOf('src/store.ts')).toBeLessThan(map.indexOf('src/a.ts')); expect(map).not.toContain('store.test'); expect(map).toContain('Scripts: test, build'); expect(map).toContain('src 4')
  })
  it('stays small, is the same for the same files, and says nothing about a tiny project', () => {
    const all = known(Object.fromEntries(Array.from({ length: 2_000 }, (_, i) => [`src/part${i % 90}/file${i}.ts`, [['one', 'two'], []]]))), map = drawMap([...all.keys()], all); expect(map.length).toBeLessThanOrEqual(1_300); expect(drawMap([...all.keys()], all)).toBe(map); expect(drawMap(['a.ts', 'b.ts', 'c.md'], new Map())).toBe('')
  })
  it('lets no line break of a name in', () => { expect(drawMap(['x\ny/a.ts', 'x\ny/b.ts', 'c.ts', 'd.ts'], known({ 'x\ny/a.ts': [['a'], []] })).split('\n').some((l) => l.startsWith('y'))).toBe(false) })
})

it('what is named with @ comes with the best first, and tests come later', () => {
  const files = ['README.md', 'src/store.ts', 'src/ui/Store.tsx', 'test/store.test.ts', 'src/ui/list.ts'], all = known({ 'src/store.ts': [['openStore', 'save'], []] })
  expect(findNamed(files, all, 'store').map((n) => n.name)).toEqual(['src/store.ts', 'src/ui/Store.tsx', 'test/store.test.ts', 'openStore']); expect(findNamed(files, all, 'opens')[0]).toEqual({ kind: 'name', name: 'openStore', in: 'src/store.ts' })
  expect(findNamed(files, all, 'ui')[0]).toEqual({ kind: 'folder', name: 'src/ui' }); expect(findNamed(files, all, 'src\\st')[0]!.name).toBe('src/store.ts'); expect(findNamed(files, all, 'zzz')).toEqual([]); expect(findNamed(files, all, '')).toHaveLength(5)
})

let base: string
beforeEach(() => { base = mkdtempSync(join(tmpdir(), 'map-')) })
afterEach(() => { rmSync(base, { recursive: true, force: true }) })
describe('maps that are kept', () => {
  it('leave out packages and secrets, and come with the first message only', async () => {
    mkdirSync(join(base, 'p', 'src'), { recursive: true }); mkdirSync(join(base, 'p', 'node_modules', 'x'), { recursive: true }); mkdirSync(join(base, 'app'))
    for (const n of ['one', 'two', 'three', 'four']) writeFileSync(join(base, 'p', 'src', `${n}.ts`), `export function ${n}Works() {}\n`)
    writeFileSync(join(base, 'p', 'node_modules', 'x', 'index.js'), 'export function foreign() {}\n')
    const maps = new Maps(() => []), place = new Place(join(base, 'p'), join(base, 'app')); expect(maps.get(place.root)).toBe(''); await maps.prepare(place, 10_000); expect(maps.get(place.root)).toContain('src/one.ts: oneWorks'); expect(maps.get(place.root)).not.toContain('foreign')
  })
  const said = { type: 'message.user', messageId: 'm', text: 'Hello', from: 'window', map: 'Map of src/secret-name.ts', seq: 1, at: '2026-12-28T10:00:00Z', sessionId: 's' } as unknown as AppEvent
  it('stand before the words of the user, and never go out when only words may', () => {
    const turns = pieces([said], 'x', {} as Parameters<typeof pieces>[2]).map((p) => p.turn.content); expect(turns[0]).toContain('secret-name'); expect(turns[1]).toContain('Hello'); expect(turns[1]).not.toContain('secret-name')
    expect(JSON.stringify(forStrong([said], 'words'))).not.toContain('secret-name'); expect(JSON.stringify(forStrong([said], 'needed'))).toContain('secret-name')
  })
})

describe('a map that fits the model and the question', () => {
  const all = known(Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`src/part/file${String(i).padStart(3, '0')}.ts`, [[`name${i}`], []]])))
  it('is small for a small model and never more than a small part of what it holds', () => {
    const files = [...all.keys()]
    for (const tokens of [4_000, 8_000, 16_000, 32_000, 128_000]) {
      const first = drawMap(files, all, [], roomFor(tokens)).length, under = drawMap(files, all, [], roomFor(tokens, true)).length
      expect((first + under) / 3, `${tokens}`).toBeLessThanOrEqual(tokens * (tokens < 16_000 ? 0.04 : 0.06))
    }
    expect(roomFor(8_000) / 8_000).toBeLessThan(roomFor(32_000) / 32_000)
  })
  it('puts first what was changed lately and what the question speaks of', () => {
    const files = [...all.keys()], map = drawMap(files, all, [], 600, { changed: new Map([['src/part/file250.ts', 2], ['src/part/file100.ts', 1]]), words: 'Why is name299 wrong?' })
    expect(map.indexOf('file299')).toBeGreaterThan(0); expect(map.indexOf('file299')).toBeLessThan(map.indexOf('file250')); expect(map.indexOf('file250')).toBeLessThan(map.indexOf('file000'))
  })
  it('reads pages and styles, and names nothing that looks like a key', () => {
    expect(readNames('a.html', '<div id="cart"></div><p id=\'total\'>').names).toEqual(['cart', 'total'])
    expect(readNames('a.css', '.price { color: red }\n#cart .row:hover { }\na { background: url(x.png) }').names).toEqual(['price', 'cart', 'row'])
    const key = `ghp_${'a1B2'.repeat(9)}`
    expect(drawMap(['a.ts', 'b.ts', 'c.ts', 'd.ts'], known({ 'a.ts': [[key, 'open'], []] }))).not.toContain(key)
  })
  it('leaves out what git ignores', () => {
    const out = ignored('# c\n*.gen.ts\n/dist\nbuild/\nsecret/**\n!keep.gen.ts\ndocs/*.js\n')
    expect(['a.gen.ts', 'x/b.gen.ts', 'dist/a.ts', 'x/build/a.ts', 'secret/a/b.ts', 'docs/a.js'].filter((f) => !out(f))).toEqual([])
    expect(['keep.gen.ts', 'x/dist/a.ts', 'src/a.ts', 'docs/x/a.js', 'rebuild.ts'].filter(out)).toEqual([])
  })
})

it('stands under the list of the files of a project, and under no list of a folder in it', async () => {
  const w = await world()
  try {
    mkdirSync(join(w.project, 'src'))
    for (const n of ['one', 'two', 'three', 'four']) writeFileSync(join(w.project, 'src', `${n}.ts`), `export function ${n}Works() {}\n`)
    w.light = async (s) => (s.results.length ? 'Seen.' : [['list_files', {}], ['list_files', { path: 'src' }]])
    const s = await w.service.handlers['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })
    await w.say(s.id, 'What is here?'); await w.idle(s.id)
    const out = w.service.log.ofSession(s.id).flatMap((e) => (e.type === 'tool.done' ? [e.output] : []))
    expect(out[0]).toContain('src/one.ts: oneWorks'); expect(out[1]).not.toContain('oneWorks')
  } finally { await w.close() }
})
