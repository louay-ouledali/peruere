import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Place } from '../../src/agent/place.ts'
import { filesOf } from '../../src/plan/files.ts'
import { ProjectFiles, withEnds } from '../../src/project/files.ts'

describe('the files of a project, to look at', () => {
  let base: string, root: string, f: ProjectFiles
  const put = (n: string, t: string | Buffer): void => { mkdirSync(path.dirname(path.join(root, n)), { recursive: true }); writeFileSync(path.join(root, n), t) }
  beforeEach(() => { base = mkdtempSync(path.join(tmpdir(), 'look-')); root = path.join(base, 'p'); mkdirSync(root); const place = new Place(root, path.join(root, 'own')); f = new ProjectFiles({ place: () => place, names: (p) => filesOf(p) }) })
  afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
  it('lists a folder in order, without Git and without the data of the app', async () => {
    put('b10.txt', ''); put('b9.txt', ''); put('src/a.ts', ''); put('node_modules/x/i.js', ''); put('.git/config', ''); put('own/kept.json', '')
    expect(await f.folder('s', '')).toEqual({ path: '', folders: ['src'], files: ['b9.txt', 'b10.txt'], left: ['node_modules'], more: 0 }); expect(await f.folder('s', 'src')).toMatchObject({ path: 'src', files: ['a.ts'] })
    for (const at of ['..', '.git', 'own', 'nothing', 'b9.txt', '\\\\other\\share', 'C:\\Windows']) await expect(f.folder('s', at), at).rejects.toThrow(/isn’t/)
  })
  it('knows which file is meant, and says nothing when it could be two', async () => {
    put('src/prices.ts', ''); put('src/list.ts', ''); put('old/list.ts', ''); put('.git/config', ''); writeFileSync(path.join(base, 'outside.ts'), '')
    expect(await f.where('s', ['src/prices.ts', './src/prices.ts', 'src\\prices.ts', 'prices.ts', 'list.ts', 'gone.ts', '../outside.ts', path.join(root, 'src', 'prices.ts'), path.join(base, 'outside.ts'), '.git/config', 'src', 'ices.ts', 'nul\0'])).toEqual(['src/prices.ts', 'src/prices.ts', 'src/prices.ts', 'src/prices.ts', null, null, null, 'src/prices.ts', null, null, null, null, null])
  })
  it('reads text, and says why it doesn’t', async () => {
    put('a.ts', 'one\r\ntwo\r\n'); put('.env', 'KEY=1'); put('p.png', Buffer.from([0x89, 0x50, 0, 0, 1, 2, 0])); put('big.txt', 'x'.repeat(1_000_001)); put('empty.txt', '')
    expect(await f.read('s', 'a.ts')).toEqual({ path: 'a.ts', text: 'one\ntwo\n', mark: expect.any(String) }); expect(await f.read('s', '.env')).toEqual({ path: '.env', only: 'closed' }); expect(await f.read('s', 'p.png')).toEqual({ path: 'p.png', only: 'binary', picture: expect.stringMatching(/^data:image\/png;base64,iVA/) }); expect(await f.read('s', 'big.txt')).toEqual({ path: 'big.txt', only: 'large' }); expect(await f.read('s', 'empty.txt')).toEqual({ path: 'empty.txt', text: '', mark: expect.any(String) })
    await expect(f.read('s', 'gone.txt')).rejects.toThrow('any more')
  })
  const saved: string[] = [], save = (_: Place, name: string, change: () => void): Promise<string> => { change(); saved.push(name); return Promise.resolve(`way ${saved.length}`) }, raw = (n: string): Buffer => readFileSync(path.join(root, n))
  it('writes what the user wrote, and leaves everything else as it is', async () => {
    saved.length = 0
    put('a.ts', Buffer.from('\ufeffone\r\ntwo\r\nthree\r\n', 'utf8')); const a = await f.read('s', 'a.ts')
    const r = await f.write('s', 'a.ts', a.mark!, a.text!.replace('two', 'zwei\nnoch eins'), save)
    expect(raw('a.ts').toString('utf8')).toBe('\ufeffone\r\nzwei\r\nnoch eins\r\nthree\r\n'); expect(r).toEqual({ path: 'a.ts', mark: (await f.read('s', 'a.ts')).mark, taken: 'way 1' })
    // The same words once more are no change, and need no way back.
    expect(await f.write('s', 'a.ts', r.mark, (await f.read('s', 'a.ts')).text!, save)).toEqual({ path: 'a.ts', mark: r.mark }); expect(saved).toEqual(['a.ts'])
    expect(await f.write('s', 'src/new/b.ts', '', 'x\n', save)).toMatchObject({ path: 'src/new/b.ts', taken: 'way 2' }); expect(raw('src/new/b.ts').toString()).toBe('x\n')
  })
  it('refuses to write over something newer, over a secret, and outside the folder', async () => {
    put('a.ts', 'one\n'); put('.env', 'KEY=1'); put('p.dat', Buffer.from([1, 0, 0, 2])); put('src/x.ts', ''); const { mark } = await f.read('s', 'a.ts'); put('a.ts', 'newer\n')
    await expect(f.write('s', 'a.ts', mark!, 'mine\n', save)).rejects.toThrow('changed since'); expect(raw('a.ts').toString()).toBe('newer\n')
    await expect(f.write('s', 'a.ts', '', 'mine\n', save)).rejects.toThrow('already'); await expect(f.write('s', '.env', '', 'KEY=2', save)).rejects.toThrow('passwords'); await expect(f.write('s', 'src', '', 'x', save)).rejects.toThrow('folder')
    for (const at of ['../b.ts', '.git/hooks/pre-commit', 'own/kept.json', 'C:\\Windows\\a.ts']) await expect(f.write('s', at, '', 'x', save), at).rejects.toThrow(/isn’t|passwords/)
    expect(raw('.env').toString()).toBe('KEY=1')
  })
  it('gives each line its own end back when a file has more than one kind', () => {
    expect(withEnds('a\r\nb\nc\r\nd', 'a\nb\nX\nY\nd')).toBe('a\r\nb\nX\r\nY\r\nd'); expect(withEnds('a\r\nb\r\n', 'b\n')).toBe('b\r\n'); expect(withEnds('a\nb', 'a\nc\nb')).toBe('a\nc\nb'); expect(withEnds('a\r\nb', '')).toBe('')
  })
  it('doesn’t follow a link out of the folder', async () => {
    mkdirSync(path.join(base, 'secret')); writeFileSync(path.join(base, 'secret', 'a.txt'), 'x')
    try { symlinkSync(path.join(base, 'secret'), path.join(root, 'link'), 'junction') } catch { return }
    expect((await f.folder('s', '')).folders).toEqual([]); await expect(f.folder('s', 'link')).rejects.toThrow('isn’t'); expect(await f.where('s', ['link/a.txt'])).toEqual([null])
  })
})
