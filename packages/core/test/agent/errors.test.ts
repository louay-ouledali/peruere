import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { checkFor, Errors } from '../../src/agent/errors.ts'
import { Place } from '../../src/agent/place.ts'
import type { Ran } from '../../src/agent/run.ts'

let base: string, root: string, place: Place
const put = (name: string, text = ''): string => { const at = join(root, name); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, text); return at }
beforeEach(() => { base = mkdtempSync(join(tmpdir(), 'errors-')); mkdirSync(join(base, 'p')); mkdirSync(join(base, 'app')); place = new Place(join(base, 'p'), join(base, 'app')); root = place.root })
afterEach(() => { rmSync(base, { recursive: true, force: true }) })
const no = new AbortController().signal, ran = (output: string, code = output ? 2 : 0): Promise<Ran> => Promise.resolve({ output, code, ended: 'itself' }), yes = (): boolean => true

describe('which check a project has', () => {
  it('only one that is set up and installed', () => {
    const ts = put('src/a.ts'); expect(checkFor(root, ts)).toBeNull(); put('tsconfig.json', '{}'); expect(checkFor(root, ts)).toBeNull(); put('node_modules/typescript/package.json', '{}'); expect(checkFor(root, ts)).toMatchObject({ command: 'npx tsc --noEmit --pretty false', from: root })
    put('packages/x/tsconfig.json', '{}'); expect(checkFor(root, put('packages/x/b.ts'))?.from).toBe(join(root, 'packages', 'x'))
    const py = put('a.py'); expect(checkFor(root, py)).toBeNull(); put('pyproject.toml', '[tool.mypy]\n'); expect(checkFor(root, py)?.command).toBe('mypy "a.py"'); put('pyproject.toml', '[tool.ruff]\n[tool.mypy]\n'); expect(checkFor(root, py)?.command).toContain('ruff check')
    put('go.mod'); expect(checkFor(root, put('pkg/a.go'))?.command).toBe('go vet ./pkg'); put('Cargo.toml'); expect(checkFor(root, put('src/a.rs'))?.command).toContain('--offline'); expect(checkFor(root, put('notes.md'))).toBeNull()
  })
  it('never lets a name into the shell that means something there', () => { for (const n of ['a$(x).js', 'a`x`.js', 'a;x.js', "a'x.js"]) expect(checkFor(root, join(root, n)), n).toBeNull(); expect(checkFor(root, join(root, 'my file.js'))?.command).toBe('node --check "my file.js"') })
})

describe('what the model hears', () => {
  const project = (): string => { put('tsconfig.json', '{}'); put('node_modules/typescript/package.json', '{}'); return put('src/a.ts') }
  it('new errors only, first those in changed files, and when they are gone', async () => {
    const file = project(), e = new Errors(1_000), go = (output: string): Promise<string> => e.after(place, file, yes, () => ran(output), no)
    const first = await go("src/a.ts(3,5): error TS2322: Type 'string' is wrong.\nsrc/old.ts(1,1): error TS1000: Old trouble.\n"); expect(first).toContain('src/a.ts:3 TS2322'); expect(first).not.toContain('Old trouble'); expect(first).toContain('1 errors in files you did not change')
    // The same error on another line is not new.
    expect(await go("src/a.ts(9,5): error TS2322: Type 'string' is wrong.\nsrc/old.ts(1,1): error TS1000: Old trouble.\n")).toBe('')
    expect(await go("src/b.ts(1,1): error TS2304: Cannot find name 'x'.\nsrc/old.ts(1,1): error TS1000: Old trouble.\n")).toContain('src/b.ts:1'); expect(await go('')).toContain('no errors any more'); expect(await go('')).toBe('')
  })
  it('at most ten at once', async () => { const said = await new Errors(1_000).after(place, project(), yes, () => ran(Array.from({ length: 30 }, (_, i) => `src/a.ts(${i + 1},1): error TS${i}: no ${i}`).join('\n')), no); expect(said.match(/src\/a\.ts:/g)).toHaveLength(10); expect(said).toContain('and 20 more') })
  it('nothing runs where the user would be asked, and the model hears of it once', async () => {
    const file = project(), e = new Errors(1_000); let runs = 0; const go = (): Promise<string> => e.after(place, file, () => false, () => { runs++; return ran('') }, no); expect(await go()).toContain('npx tsc'); expect(await go()).toBe(''); expect(runs).toBe(0)
  })
  it('what takes too long comes later, and only the newest run counts', async () => {
    const file = project(), e = new Errors(20); let end = (_: Ran): void => {}, stopped = false
    expect(await e.after(place, file, yes, (_c, _f, _s, signal) => new Promise((ok) => { signal.addEventListener('abort', () => { stopped = true; ok({ output: 'src/a.ts(1,1): error TS1: old', code: 2, ended: 'user' }) }) }), no)).toBe('')
    expect(await e.after(place, file, yes, () => new Promise((ok) => { end = ok }), no)).toBe(''); expect(stopped).toBe(true); expect(e.late()).toBe('')
    end({ output: 'src/a.ts(2,1): error TS2: new', code: 2, ended: 'itself' }); await new Promise((r) => setTimeout(r, 10)); const late = e.late(); expect(late).toContain('TS2: new'); expect(late).not.toContain('TS1'); expect(e.late()).toBe('')
  })
  it('a check that isn\'t there or says nothing readable is left alone from then on', async () => {
    const file = project(), e = new Errors(1_000); let runs = 0; const go = (): Promise<string> => e.after(place, file, yes, () => { runs++; return ran('command not found', 127) }, no); expect(await go()).toBe(''); expect(await go()).toBe(''); expect(runs).toBe(1)
  })
  it('reads what the other programs say', () => {
    put('pyproject.toml', '[tool.ruff]'); put('go.mod'); put('Cargo.toml'); expect(checkFor(root, put('a.py'))!.read('a.py:1:8: F401 `os` imported but unused\nFound 1 error.')).toEqual([{ file: 'a.py', line: 1, text: 'F401 `os` imported but unused' }])
    expect(checkFor(root, put('a.go'))!.read('# x\nvet: ./a.go:3:2: undefined: y')).toEqual([{ file: 'a.go', line: 3, text: 'undefined: y' }]); expect(checkFor(root, put('a.rs'))!.read('a.rs:1:2: error[E0425]: cannot find value\na.rs:2:2: warning: unused')).toHaveLength(1)
    expect(checkFor(root, join(root, 'a.js'))!.read('C:\\p\\a.js:2\nlet = = 1\n    ^\n\nSyntaxError: Unexpected token\n    at x')).toEqual([{ file: 'a.js', line: 2, text: 'SyntaxError: Unexpected token' }])
  })
})
