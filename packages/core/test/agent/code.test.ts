import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CODE_TOOLS, knowsCode, look, weight, type Ask } from '../../src/agent/code.ts'
import { Place } from '../../src/agent/place.ts'
import { Frames, typescriptFor, type Knows, type Spot } from '../../src/agent/server.ts'

let base: string, place: Place
const put = (name: string, text = ''): string => { const at = join(place.root, name); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, text); return at }
beforeEach(() => { base = mkdtempSync(join(tmpdir(), 'code-')); mkdirSync(join(base, 'p')); place = new Place(join(base, 'p')) })
afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) })
const signal = new AbortController().signal
const install = (at = ''): void => { put(`${at}node_modules/typescript/package.json`, '{"version":"5.9.2"}'); put(`${at}node_modules/typescript/lib/tsserver.js`) }
/** Stands in for the server and notes what it was asked. */
function stand(answers: Partial<Knows>): { ask: Ask; opened: string[]; at: Spot[] } {
  const opened: string[] = [], at: Spot[] = []
  const k: Knows = { open: (f) => { opened.push(place.look(f).shown) }, definition: async () => [], uses: async () => [], rename: async () => [], names: async () => [], faults: async () => [], ...answers }
  const all: Knows = { ...k, definition: (s) => { at.push(s); return k.definition(s) }, uses: (s) => { at.push(s); return k.uses(s) } }
  return { ask: async (_ts, _root, _s, _signal, question) => question(all), opened, at }
}

describe('which TypeScript answers', () => {
  it('only one that is installed inside the project', () => {
    expect(knowsCode(place.root)).toBe(false); install('packages/a/'); expect(knowsCode(place.root)).toBe(true); expect(typescriptFor(place.root, place.root)).toBeNull(); expect(typescriptFor(place.root, join(place.root, 'packages', 'a', 'src'))).toMatchObject({ kind: 'old' })
    rmSync(join(place.root, 'packages'), { recursive: true }); mkdirSync(join(base, 'node_modules', 'typescript', 'lib'), { recursive: true }); writeFileSync(join(base, 'node_modules', 'typescript', 'package.json'), '{"version":"5.9.2"}'); expect(knowsCode(place.root)).toBe(false)
  })
  it('is judged like the type check, and noted as a look', async () => { install(); put('node_modules/.bin/tsc'); const p = await CODE_TOOLS['code']!.plan!({ do: 'uses', name: 'x' } as never, { place, signal }); expect(p).toMatchObject({ reads: true, line: 'Look who uses x', verdict: { risk: 'risky', runs: true } }) })
})
describe('where a name is made', () => {
  it('is told from where it is used', () => { expect(['export function use(a) {', '  const use = 1', '  async use(a: string): void {', '  use(a)', '// use it', 'x.use()'].map((l) => weight(l, 'use'))).toEqual([4, 3, 2, 1, 0, 1]) })
  it('is looked up at the likeliest place, and other places are named', async () => {
    install(); put('src/a.ts', '// use it\nimport { use } from "./b"\nuse()\n'); const b = put('src/b.ts', 'export function use() {\n  return 1\n}\n'); put('src/c.ts', 'export const use = 2\n')
    const s = stand({ definition: async (x) => [x] }), said = await look({ do: 'definition', name: 'use()' }, place, signal, s.ask)
    expect(s.at[0]).toMatchObject({ file: b, line: 1, col: 17 }); expect(said).toContain('src/b.ts:1: export function use() {'); expect(said).toContain('return 1'); expect(said).toContain('src/c.ts:1:')
  })
  it('follows the class that was named', async () => { install(); put('a.ts', 'class A {\n  go() {\n  }\n}\n'); const b = put('b.ts', 'class B {\n  go() {\n  }\n}\n'), s = stand({ definition: async (x) => [x] }); await look({ do: 'definition', name: 'B.go' }, place, signal, s.ask); expect(s.at[0]).toMatchObject({ file: b, line: 2 }) })
})
describe('who uses a name', () => {
  it('opens every part of the project, and says what was not reached', async () => {
    install(); put('packages/a/tsconfig.json', '{}'); put('packages/b/tsconfig.json', '{}'); const a = put('packages/a/x.ts', 'export const use = 1\n'), b = put('packages/b/y.ts', 'use\n'); put('packages/b/z.ts', 'const o = { use: 2 }\n')
    const s = stand({ uses: async () => [{ file: b, line: 1, col: 1 }, { file: a, line: 1, col: 14 }, { file: a, line: 1, col: 14 }] }), said = await look({ do: 'uses', name: 'use' }, place, signal, s.ask)
    expect(s.opened).toHaveLength(2); expect(said).toContain('stands in 2 lines of 2 files'); expect(said).toContain('packages/a/x.ts:1: export const use = 1\npackages/b/y.ts:1: use'); expect(said).toContain('also stands in packages/b/z.ts')
  })
  it('says plainly what is missing', async () => { install(); put('a.ts', 'const a = 1\n'); const { ask } = stand({}); await expect(look({ do: 'uses', name: 'nothing' }, place, signal, ask)).rejects.toThrow('no JavaScript or TypeScript file'); await expect(look({ do: 'uses' }, place, signal, ask)).rejects.toThrow('Say with name'); await expect(look({ do: 'names', path: '../x.ts' }, place, signal, ask)).rejects.toThrow('can\'t be looked at') })
  it('never shows a line of a file outside', async () => { install(); put('a.ts', 'const a = 1\n'); const out = join(base, 'secret.ts'); writeFileSync(out, 'const key = 1\n'); expect(await look({ do: 'definition', name: 'a' }, place, signal, stand({ definition: async () => [{ file: out, line: 1, col: 1 }] }).ask)).not.toContain('const key') })
})
it('messages come whole, however they are cut', () => {
  const text = JSON.stringify({ id: 1, result: 'é' }), all = Buffer.from(`Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}\nContent-Length: 2\r\n\r\n{}`), f = new Frames(), out: unknown[] = []
  for (const b of all) out.push(...f.take(Buffer.from([b]))); expect(out).toEqual([{ id: 1, result: 'é' }, {}])
})
// The only one that starts the real program, on this project itself.
it('answers about this very project', async () => {
  const here = new Place(resolve(import.meta.dirname, '../../../..')); if (!knowsCode(here.root)) return
  expect(await look({ do: 'definition', name: 'typescriptFor' }, here, signal)).toContain('packages/core/src/agent/server.ts:'); const uses = await look({ do: 'uses', name: 'typescriptFor' }, here, signal); expect(uses).toContain('packages/core/src/agent/code.ts:'); expect(uses).toContain('packages/core/test/agent/code.test.ts')
  expect(await look({ do: 'names', path: 'packages/core/src/agent/code.ts' }, here, signal)).toContain('knowsCode'); expect(await look({ do: 'faults', path: 'packages/core/src/agent/code.ts' }, here, signal)).toContain('No errors')
}, 120_000)
