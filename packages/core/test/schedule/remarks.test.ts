import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { jobsIn, Remarks } from '../../src/schedule/remarks.ts'

describe('which comments are meant', () => {
  const texts = (t: string): string[] => jobsIn(t).map((j) => j.text)
  it('a comment at the end of a line or on its own, in many languages', () => {
    expect(texts('x() // make it faster AI!')).toEqual(['make it faster'])
    expect(texts('# rename this AI!')).toEqual(['rename this']); expect(texts('/* take it out, AI! */')).toEqual(['take it out,']); expect(texts('  <!-- larger AI! -->')).toEqual(['larger']); expect(texts('{/* a button here AI! */}')).toEqual(['a button here']); expect(texts('-- an index AI!')).toEqual(['an index'])
  })
  it('the lines above belong to it, also with Windows line ends', () => {
    expect(jobsIn('a()\r\n// This can be empty.\r\n// Check it first. AI!\r\nb()')).toEqual([{ line: 3, text: 'This can be empty. Check it first.' }])
    expect(texts('/**\n * One.\n * Two AI!\n */')).toEqual(['One. Two']); expect(texts('// one AI!\n// two AI!')).toEqual(['one', 'two']); expect(texts('// other\nx() // mine AI!')).toEqual(['mine'])
  })
  it('nothing else is', () => {
    for (const t of ['const a = "// do it AI!"', 'https://a.b/c AI!', '// made by OpenAI!', '// AI! is a mark', '// AI!', 'Hello AI!']) expect(texts(t), t).toEqual([])
  })
})

describe('what is new in a folder', () => {
  let folder: string, busy: boolean, r: Remarks
  const put = (name: string, text: string): void => { writeFileSync(join(folder, name), text); r.heard(name) }
  beforeEach(async () => { busy = false; folder = realpathSync.native(mkdtempSync(join(tmpdir(), 'remarks-'))); writeFileSync(join(folder, 'a.ts'), '// old AI!\n'); r = new Remarks(folder, () => busy); await r.take() })
  afterEach(() => { r.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
  it('each counts once, and again when it was taken out and written anew', async () => {
    put('a.ts', '// old AI!\n// \n// new AI!\n'); expect(await r.take()).toEqual([{ path: 'a.ts', line: 3, text: 'new' }]); r.heard('a.ts'); expect(await r.take()).toEqual([])
    put('a.ts', ''); expect(await r.take()).toEqual([]); put('a.ts', '// new AI!\n'); expect(await r.take()).toHaveLength(1)
  })
  it('not what is written while a session works, nor in folders of tools, nor in files with keys', async () => {
    busy = true; put('a.ts', '// mine AI!\n'); busy = false; expect(await r.take()).toEqual([]); r.heard('a.ts'); expect(await r.take()).toEqual([])
    mkdirSync(join(folder, 'node_modules')); put('node_modules/b.ts', '// b AI!\n'); put('notes.md', '# c AI!\n'); expect(await r.take()).toEqual([])
  })
  it('not many files at once', async () => {
    for (let i = 0; i < 30; i++) put(`f${i}.ts`, '// all AI!\n')
    expect(await r.take()).toEqual([])
  })
  it('not what came with a commit', async () => {
    const git = (...args: string[]): void => { execFileSync('git', ['-c', 'user.name=a', '-c', 'user.email=a@b.c', ...args], { cwd: folder, stdio: 'ignore' }) }
    git('init', '-q'); put('c.ts', '// theirs AI!\n'); git('add', '.'); git('commit', '-qm', 'x'); expect(await r.take()).toEqual([])
    // Git writes so many files at once that Windows may leave some out, and then all is looked at once more.
    await new Promise((done) => setTimeout(done, 300)); expect(await r.take()).toEqual([])
    put('c.ts', '// theirs AI!\n// \n// mine AI!\n'); expect((await r.take()).map((j) => j.text)).toEqual(['mine'])
  })
})
