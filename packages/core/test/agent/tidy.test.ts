import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { judge } from '../../src/agent/command.ts'
import { Place } from '../../src/agent/place.ts'
import type { Ran } from '../../src/agent/run.ts'
import { formatterFor, Tidy } from '../../src/agent/tidy.ts'

let base: string, root: string, place: Place
const put = (name: string, text = ''): string => { const at = join(root, name); mkdirSync(dirname(at), { recursive: true }); writeFileSync(at, text); return at }
beforeEach(() => { base = mkdtempSync(join(tmpdir(), 'tidy-')); mkdirSync(join(base, 'p')); mkdirSync(join(base, 'app')); place = new Place(join(base, 'p'), join(base, 'app')); root = place.root })
afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) })
const command = (file: string): string | undefined => formatterFor(root, file)?.command, yes = (): boolean => true

describe('which formatter a project has', () => {
  it('Prettier and Biome only with settings and installed', () => {
    const ts = put('src/a.ts'); put('package.json', '{"devDependencies":{"prettier":"3"}}'); put('node_modules/prettier/package.json', '{}'); expect(command(ts)).toBeUndefined()
    put('package.json', '{"prettier":{"semi":false}}'); expect(formatterFor(root, ts)).toEqual({ command: 'npx prettier --write "src/a.ts"', from: root }); put('packages/x/package.json', '{}'); expect(formatterFor(root, put('packages/x/b.css'))?.from).toBe(root); put('packages/x/.prettierrc'); expect(formatterFor(root, join(root, 'packages/x/b.css'))).toEqual({ command: 'npx prettier --write "b.css"', from: join(root, 'packages', 'x') })
    put('biome.json', '{}'); put('node_modules/@biomejs/biome/package.json', '{}'); expect(command(ts)).toBe('npx biome format --write "src/a.ts"'); put('biome.json', '{"formatter": {"enabled": false}}'); expect(command(ts)).toContain('prettier'); expect(command(put('a$(x).ts'))).toBeUndefined()
  })
  it('those of the other languages', () => {
    const py = put('a.py'); put('pyproject.toml', '[tool.ruff]\nline-length = 90\n'); expect(command(py)).toBeUndefined(); put('pyproject.toml', '[tool.ruff.format]\n'); expect(command(py)).toBe('ruff format "a.py"'); put('pyproject.toml', '[tool.black]\n'); expect(command(py)).toBe('black -q "a.py"')
    expect(command(put('a.go'))).toBeUndefined(); put('go.mod'); expect(command(join(root, 'a.go'))).toBe('gofmt -w "a.go"'); put('Cargo.toml', '[package]\nedition = "2021"\n'); expect(command(put('src/a.rs', 'fn a() {}'))).toBe('rustfmt --edition 2021 "src/a.rs"'); expect(command(put('src/lib.rs', 'pub mod a;\n'))).toBeUndefined()
    put('Cargo.toml', '[workspace.package]\nedition = "2024"\n'); put('one/Cargo.toml', '[package]\nedition.workspace = true\n'); expect(command(put('one/a.rs'))).toBe('rustfmt --edition 2024 "a.rs"'); expect(command(put('a.cs'))).toBeUndefined(); put('.editorconfig', '[*.{cs,vb}]\nindent_size = 4\n'); expect(command(join(root, 'a.cs'))).toContain('--include "a.cs"')
  })
  it('is judged as a program of the project', () => { for (const c of ['gofmt -w "a.go"', 'rustfmt --edition 2021 "a.rs"', 'ruff format "a.py"', 'black -q "a.py"']) expect(judge(c, 'bash', place), c).toMatchObject({ runs: true }) })
})
describe('after a change', () => {
  const lines = (n: number, of = (i: number): string => `line ${i}`): string => `${Array.from({ length: n }, (_, i) => of(i + 1)).join('\n')}\n`
  const go = (t: Tidy, file: string, before: string | null, text: string, code = 0, output = '', may = yes): ReturnType<Tidy['after']> => t.after(place, file, before === null ? null : Buffer.from(before), may, (): Promise<Ran> => { if (text) writeFileSync(file, text); return Promise.resolve({ output, code, ended: 'itself' }) })
  beforeEach(() => { put('go.mod') })
  it('tells what it set anew', async () => { const mine = lines(50).replace('line 25', 'x=1'), file = put('a.go', mine), r = await go(new Tidy(), file, lines(50), mine.replace('x=1', 'x = 1')); expect(r.said).toContain('25\tx = 1'); expect(r).toMatchObject({ wrote: mine }); expect(r.text).toBe(readFileSync(file, 'utf8')) })
  it('leaves a file alone that was never set this way', async () => {
    const mine = lines(50).replace('line 25', 'x=1'), file = put('a.go', mine), t = new Tidy(); expect(await go(t, file, lines(50), lines(50, (i) => `  line ${i}`))).toEqual({ said: '' }); expect(readFileSync(file, 'utf8')).toBe(mine)
    let ran = 0; await t.after(place, file, null, yes, () => { ran++; return Promise.reject(new Error()) }); expect(ran).toBe(0); expect((await go(new Tidy(), file, null, lines(50, (i) => `  line ${i}`))).said).toContain('Read the file again')
  })
  it('takes a block that moved in, but not a whole file around one change', async () => {
    const was = lines(60), moved = (from: number, to: number): string => lines(60, (i) => (i === 30 ? 'x=1' : i >= from && i <= to ? `  line ${i}` : `line ${i}`)), mine = was.replace('line 30', 'x=1')
    const near = put('a.go', mine); expect((await go(new Tidy(), near, was, moved(25, 48))).text).toBe(moved(25, 48))
    const all = put('b.go', mine); expect(await go(new Tidy(), all, was, moved(1, 60))).toEqual({ said: '' }); expect(readFileSync(all, 'utf8')).toBe(mine)
  })
  it('puts the file back when it fails, and says where', async () => { const file = put('a.go', 'x'), r = await go(new Tidy(), file, null, 'half', 2, 'a.go:1:1: expected package'); expect(r.said).toContain('expected package'); expect(readFileSync(file, 'utf8')).toBe('x') })
  it('never runs where the user would be asked, and says so once', async () => { const file = put('a.go', 'x'), t = new Tidy(); expect((await go(t, file, null, 'y', 0, '', () => false)).said).toContain('gofmt -w'); expect(await go(t, file, null, 'y', 0, '', () => false)).toEqual({ said: '' }); expect(readFileSync(file, 'utf8')).toBe('x') })
})
