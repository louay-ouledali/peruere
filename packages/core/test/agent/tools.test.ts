import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { decode, encode, list, replace, search, show, uncounted } from '../../src/agent/files.ts'
import { Place } from '../../src/agent/place.ts'
import { clean, run, shell, shorten, type Shell } from '../../src/agent/run.ts'
import { described, understand, type Doing } from '../../src/agent/tools.ts'

let folder: string
const at = (name: string): string => path.join(folder, name)
beforeAll(() => { folder = mkdtempSync(path.join(tmpdir(), 'tools-')); mkdirSync(at('src/deep'), { recursive: true }); mkdirSync(at('node_modules/x'), { recursive: true }) })
afterAll(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }))
const signal = new AbortController().signal
const doing = (): Doing => ({ place: new Place(folder), shell: shell(), signal, max: 20_000, seen: new Map(), say: () => {}, help: async () => '' })
const use = (name: string, input: unknown, d = doing()): Promise<string> => { const { tool, input: i } = understand(name, JSON.stringify(input)); return tool.run(i, d) }

describe('files', () => {
  it('come back byte for byte, whatever way they are stored', () => {
    for (const data of [Buffer.from('a\r\nb\n'), Buffer.from([0xef, 0xbb, 0xbf, 0x61]), Buffer.from([0xff, 0xfe, 0x61, 0, 0x0a, 0]), Buffer.from([0x63, 0x61, 0x66, 0xe9]), Buffer.from('é中🙂'), Buffer.alloc(0)]) expect(encode(decode(data)!)).toEqual(data)
    expect(decode(Buffer.from([0x89, 0x50, 0, 1]))).toBeNull()
    expect(() => encode({ text: 'é中', encoding: 'latin1' })).toThrow(/old format/)
  })
  it('an edit touches only its own lines, and keeps their line endings', () => {
    expect(replace('one\r\ntwo\r\nthree\n', 'one\ntwo', 'ONE\nTWO\nx').text).toBe('ONE\r\nTWO\r\nx\r\nthree\n')
    expect(replace('a $& b', '$&', '$1 \\1').text).toBe('a $1 \\1 b')
    // A whole file written back with the numbers read_file shows loses them, but a list that had numbers keeps them, and so does one that doesn't count its lines.
    expect(uncounted('1\ta\n2\t\n3\tb\n', 'a\n\nc\n')).toBe('a\n\nb\n'); expect(uncounted('1\ta\r\n2\tb', 'b\nx')).toBe('a\r\nb')
    for (const [text, old] of [['1\ta\n2\tb', '1\tx\n2\ty'], ['1\ta\n5\tb', 'x'], ['1\ta', 'x'], ['1\ta\nb', 'x'], ['1\tAnn\n2\tBen\n3\tKim', 'name,place\nAnn,Rome']] as const) expect(uncounted(text, old)).toBe(text)
    // A small model goes through the file place by place. One that stays as it is must not stop it.
    expect(() => replace('one\ntwo', 'one', 'one')).toThrow(/go on with the next place/)
    expect(replace('x.x', '.', '-').text).toBe('x-x')
    expect(replace('a a a', 'a', 'b', true)).toEqual({ text: 'b b b', count: 3 })
  })
  it('an edit that is unclear changes nothing and says how to do it right', () => {
    expect(() => replace('a a', 'a', 'b')).toThrow(/2 times/)
    expect(() => replace('a', '', 'b')).toThrow(/empty/)
    expect(() => replace('a', 'a', 'a')).toThrow(/same/)
    expect(() => replace('a:\n\tb: 1\na:\n\tb: 1', 'a:\n  b: 1', 'y')).toThrow('from line 1:\na:\n\tb: 1')
    expect(() => replace('const total = 1\nfoo', 'const total = 1\nbar', 'y')).toThrow(/closest place is line 1/)
  })
  it('an edit is understood the way small models write it', async () => {
    const d = doing(), read = (): string => readFileSync(at('src/page.mjs'), 'utf8'), fill = (): void => writeFileSync(at('src/page.mjs'), 'const from = page * size\nconst to = from + size\n')
    // The same change once more in the list: it is meant once.
    fill(); const one = { old_text: 'const from = page * size', new_text: 'const from = (page - 1) * size' }
    expect(await use('edit_file', { path: 'src/page.mjs', ...one, more: [one] }, d)).toMatch(/^Changed\. It now reads:/)
    expect(read()).toBe('const from = (page - 1) * size\nconst to = from + size\n')
    // The first one left empty, and the real ones in the list.
    fill(); await use('edit_file', { path: 'src/page.mjs', old_text: '', new_text: '', more: [one, { old_text: 'from + size', new_text: 'from + size - 1' }] }, d)
    expect(read()).toBe('const from = (page - 1) * size\nconst to = from + size - 1\n')
    // The numbers of read_file copied along, in both texts or only in the old one.
    fill(); expect(await use('edit_file', { path: 'src/page.mjs', old_text: '1\tconst from = page * size\n2\tconst to = from + size', new_text: '1\tconst from = 0\n2\tconst to = size' }, d)).toContain('const from = 0')
    expect(read()).toBe('const from = 0\nconst to = size\n')
    fill(); await use('edit_file', { path: 'src/page.mjs', old_text: '2\tconst to = from + size', new_text: 'const to = size' }, d); expect(read()).toBe('const from = page * size\nconst to = size\n')
    // What is really unclear still changes nothing, and a file that has such numbers keeps them.
    fill(); await expect(use('edit_file', { path: 'src/page.mjs', ...one, more: [{ old_text: 'not there', new_text: 'x' }] }, d)).rejects.toThrow(/Change 2 of 2/); expect(read()).toContain('page * size')
    await expect(use('edit_file', { path: 'src/page.mjs', old_text: '', new_text: 'x' }, d)).rejects.toThrow(/empty/)
    expect(replace('1\ta\n2\tb', '2\tb', '2\tc').text).toBe('1\ta\n2\tc')
  })
  it('long files come in parts', () => {
    const text = Array.from({ length: 900 }, (_, i) => `line ${i + 1}`).join('\n')
    expect(show(text)).toMatch(/^1\tline 1\n[^]*400\tline 400\n\[Lines 1 to 400 of 900\. Read on with from: 401\.\]$/)
    expect(show(text, 899)).toBe('899\tline 899\n900\tline 900')
    expect(show(text, 5_000)).toMatch(/only 900 lines/)
    expect(show('x'.repeat(100_000)).length).toBeLessThan(3_000)
  })
  it('search finds text, leaves out secrets and what tools made, and survives a cruel pattern', async () => {
    writeFileSync(at('src/a.ts'), 'const Total = 1\nfoo(bar)\n'); writeFileSync(at('node_modules/x/i.js'), 'total'); writeFileSync(at('.env'), 'TOTAL=secret'); writeFileSync(at('src/deep/b.md'), 'total\n')
    const all = await search(folder, 'total')
    expect(all).toContain('src/a.ts:1: const Total = 1')
    expect(all).toContain('src/deep/b.md:1')
    expect(all).not.toMatch(/node_modules|secret/)
    expect(all).toMatch(/1 file that may hold passwords or keys was left out/)
    expect(await search(folder, 'total', '*.md')).not.toContain('a.ts')
    expect(await search(folder, 'foo(', undefined)).toContain('foo(bar)')
    writeFileSync(at('src/evil.txt'), `${'a'.repeat(60)}b`)
    await expect(search(folder, '^(a+)+$', 'evil.txt')).rejects.toThrow(/takes too long/)
  })
  it('a search that finds nothing says what is there, and a wrong folder where one stands', async () => {
    const other = mkdtempSync(path.join(tmpdir(), 'tools-names-')), d: Doing = { ...doing(), place: new Place(other) }
    try {
      expect(await use('list_files', { pattern: '**/*.js' }, d)).toBe('There are no files here yet.')
      mkdirSync(path.join(other, 'src')); writeFileSync(path.join(other, 'src/best.mjs'), 'x')
      expect(await use('list_files', { pattern: '**/*.js' }, d)).toBe('No file has a name like this. These are here:\nsrc/best.mjs')
      await expect(use('list_files', { path: path.basename(other) }, d)).rejects.toThrow(/not found\. Paths begin in the working folder, and you are in it\. It has:\nsrc\/\n {2}best\.mjs/)
      await expect(use('list_files', { path: 'nothing', pattern: '*.js' }, d)).rejects.toThrow(/not found/)
      for (let n = 0; n < 40; n++) writeFileSync(path.join(other, `n${n}.txt`), 'x')
      expect((await use('list_files', { pattern: '*.js' }, d)).split('\n')).toHaveLength(31)
    } finally { rmSync(other, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) }
  })
  it('lists a folder, and finds files by name', async () => {
    expect(await list(folder)).toMatch(/node_modules\/ {2}\[not shown\]/)
    expect((await list(folder, '**/*.md')).split('\n')).toEqual(['src/deep/b.md'])
    expect(await list(folder, 'b.md')).toBe('src/deep/b.md')
    await expect(list(at('nothing'))).rejects.toThrow(/not found/)
  })
  it('a file is only replaced when the model knows it as it is now', async () => {
    writeFileSync(at('w.txt'), 'old\r\n')
    const d = doing()
    await expect(use('write_file', { path: 'w.txt', text: 'new\n' }, d)).rejects.toThrow(/haven't read it/)
    await use('read_file', { path: 'w.txt' }, d)
    expect(await use('write_file', { path: 'w.txt', text: 'new\n' }, d)).toMatch(/^Replaced/)
    expect(readFileSync(at('w.txt'), 'utf8')).toBe('new\r\n')
    writeFileSync(at('w.txt'), 'the user was here')
    await expect(use('write_file', { path: 'w.txt', text: 'x' }, d)).rejects.toThrow(/haven't read it/)
    expect(await use('write_file', { path: 'src/new/file.ts', text: 'x' }, d)).toBe('Created src/new/file.ts, 1 line.')
  })
  it('describes every tool, and explains wrong input', () => {
    for (const t of described()) expect(t.function.parameters).toMatchObject({ type: 'object' })
    expect(() => understand('fly', '{}')).toThrow(/no tool called fly/)
    expect(() => understand('constructor', '{}')).toThrow(/no tool called/)
    expect(() => understand('read_file', '{"path":')).toThrow(/not complete/)
    expect(() => understand('read_file', '{}')).toThrow(/path/)
  })
})

const shells: [string, Shell | null][] = [['the usual shell', null], ...(process.platform === 'win32' ? [['PowerShell', { kind: 'powershell', program: path.join(process.env.SystemRoot!, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') }] as [string, Shell]] : [])]
describe.each(shells)('commands in %s', (_, chosen) => {
  const sh = chosen ?? undefined
  const node = (code: string): string => `node -e "${code}"`
  it.concurrent('gives back the output, the code and other languages', async () => {
    expect(await run('echo "é 中 one"', folder, { seconds: 20, signal, shell: sh })).toMatchObject({ output: 'é 中 one', code: 0, ended: 'itself' })
    expect((await run(node('process.exit(3)'), folder, { seconds: 20, signal, shell: sh })).code).toBe(3)
    expect((await run('this-does-not-exist', folder, { seconds: 20, signal, shell: sh })).code).not.toBe(0)
  })
  it.concurrent('ends at the time limit, with everything it started', async () => {
    const mark = at(`mark-${chosen ? 'p' : 'b'}.txt`)
    const start = Date.now()
    const r = await run(node(`console.log('up');require('child_process').spawn(process.execPath,['-e','setTimeout(()=>require(String.fromCharCode(102,115)).writeFileSync(process.argv[1],String(1)),3500)',process.argv[1]],{detached:true,stdio:'ignore'}).unref();setInterval(()=>{},1000)`) + ` "${mark}"`, folder, { seconds: 2, signal, shell: sh })
    expect(r.ended).toBe('time')
    expect(r.output).toBe('up')
    expect(Date.now() - start).toBeLessThan(6_000)
    await new Promise((f) => setTimeout(f, 3_000))
    expect(existsSync(mark)).toBe(false)
  })
  it.concurrent('stops when the user stops it, and shows the output while it runs', async () => {
    const abort = new AbortController()
    let live = ''
    const r = await run(node(`setInterval(()=>console.log('tick'),50)`), folder, { seconds: 20, signal: abort.signal, shell: sh, onOutput: (t) => { live += t; if (live.length > 30) abort.abort() } })
    expect(r.ended).toBe('user')
    expect(live).toContain('tick')
  })
  it.concurrent('does not wait for input, and does not hand on the secrets of the app', async () => {
    const r = await run(node(`process.stdin.on('data',()=>{});process.stdin.on('end',()=>console.log('end',Object.keys(process.env).filter(k=>/^LLAMA_|^ELECTRON_/.test(k)).length))`), folder, { seconds: 10, signal, shell: sh })
    expect(r.output).toBe('end 0')
  })
})
describe('output', () => {
  it('is cleaned and shortened in the middle', () => {
    expect(clean('\u001b[31mred\u001b[0m\r\n10%\r50%\r100%\nend\r')).toBe('red\n100%\nend')
    expect(shorten('a'.repeat(50) + 'b'.repeat(50), 20)).toBe('aaaaaaa\n[80 characters left out]\nbbbbbbbbbbbbb')
  })
  it('a flood does not fill the memory', async () => {
    const r = await run(`node -e "const s='x'.repeat(99)+'\\n';for(let i=0;i<200000;i++)process.stdout.write(s);console.log('last')"`, folder, { seconds: 20, signal })
    expect(r.output.length).toBeLessThan(200_000)
    expect(r.output).toMatch(/characters left out\][^]*last$/)
  })
})
