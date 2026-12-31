import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Place } from '../../src/agent/place.ts'
import { Past } from '../../src/project/history.ts'

describe('the history of a project', () => {
  let base: string, root: string, place: Place
  const p = new Past(), put = (n: string, t: string): void => { mkdirSync(path.dirname(path.join(root, n)), { recursive: true }); writeFileSync(path.join(root, n), t) }, read = (n: string): string => readFileSync(path.join(root, n), 'utf8')
  const git = (...a: string[]): string => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), save = (title: string): string => { git('add', '-A'); git('commit', '-q', '-m', title); return git('rev-parse', 'HEAD') }
  beforeEach(() => { base = mkdtempSync(path.join(tmpdir(), 'past-')); root = path.join(base, 'p'); mkdirSync(root); git('init', '-q'); git('config', 'user.name', 'A Person'); git('config', 'user.email', 'a@example.org'); git('config', 'core.autocrlf', 'false'); place = new Place(root) })
  afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

  it('comes in pages, and a new commit in between moves nothing', async () => {
    expect(await p.list(place)).toEqual({ commits: [] })
    for (let i = 0; i < 32; i++) { put('a.txt', `${i}\n`); if (i === 31) put('b c.txt', 'x\n'); save(`Number ${i}`) }
    const one = await p.list(place); expect(one.commits).toHaveLength(30); expect(one.commits[0]).toMatchObject({ title: 'Number 31', who: 'A Person', files: 2 }); expect(one.commits[1]!.files).toBe(1)
    put('a.txt', 'more\n'); save('Later'); const two = await p.list(place, one.next); expect(two.commits.map((c) => c.title)).toEqual(['Number 1', 'Number 0']); expect(two.next).toBeUndefined()
  })
  it('shows the pieces of a commit, and keeps closed what may hold a key', async () => {
    put('a.txt', 'one\ntwo\n'); put('.env', 'X=secret\n'); const first = save('First'); put('a.txt', 'one\n2\n'); put('n.bin', 'a\0b'); const second = save('Second\n\nWhy it was done.')
    const a = await p.look(place, first); expect(a.stays).toContain('first commit'); expect(a.files.find((f) => f.file.path === '.env')).toMatchObject({ file: { only: 'closed' }, pieces: [] }); expect(JSON.stringify(a)).not.toContain('secret')
    const b = await p.look(place, second); expect(b).toMatchObject({ title: 'Second', text: 'Why it was done.', more: 0, outside: 0 }); expect(b.stays).toBeUndefined(); expect(b.files.find((f) => f.file.path === 'n.bin')!.file.only).toBe('binary')
    expect(b.files.find((f) => f.file.path === 'a.txt')).toMatchObject({ file: { kind: 'changed', added: 1, removed: 1 }, pieces: [{ lines: [{ sign: ' ', text: 'one' }, { sign: '-', text: 'two' }, { sign: '+', text: '2' }] }] })
    expect((await p.look(place, second, 'a.txt')).files).toHaveLength(1); await expect(p.look(place, second, 'x.txt')).rejects.toThrow('isn’t in the commit')
  })
  it('counts only words when a commit changed the line ends too', async () => {
    put('a.txt', 'one\r\ntwo\r\nthree\r\n'); save('First'); put('a.txt', 'one\n2\nthree\n'); const [f] = (await p.look(place, save('Second'))).files
    expect(f!.file).toMatchObject({ added: 1, removed: 1 }); expect(f!.pieces[0]!.lines.filter((l) => l.sign !== ' ')).toHaveLength(2)
  })
  it('takes a commit back with a new one, and leaves other open files alone', async () => {
    put('a.txt', 'one\n'); put('b.txt', 'b\n'); save('First'); put('a.txt', 'two\n'); const id = save('Second'); put('b.txt', 'open\n')
    expect(await p.revert(place, id)).toMatchObject({ title: 'Revert "Second"', files: 1 }); expect(read('a.txt')).toBe('one\n'); expect(read('b.txt')).toBe('open\n'); expect(git('rev-list', '--count', 'HEAD')).toBe('3')
  })
  it('refuses when something would be lost', async () => {
    put('a.txt', 'one\n'); put('gone.txt', 'g\n'); save('First'); put('a.txt', 'two\n'); const id = save('Second')
    put('a.txt', 'mine\n'); await expect(p.revert(place, id)).rejects.toThrow('aren’t saved'); expect(read('a.txt')).toBe('mine\n'); git('add', 'a.txt'); await expect(p.revert(place, id)).rejects.toThrow('put aside')
    const third = save('Third'); await expect(p.revert(place, id)).rejects.toThrow('Later commits'); expect(read('a.txt')).toBe('mine\n'); expect(git('status', '--porcelain')).toBe(''); expect(git('rev-parse', 'HEAD')).toBe(third)
    // A file that would come back never lands on one that Git doesn't know.
    git('rm', '-q', 'gone.txt'); const away = save('Away'); writeFileSync(path.join(root, '.git', 'info', 'exclude'), 'gone.txt\n'); put('gone.txt', 'only here\n'); await expect(p.revert(place, away)).rejects.toThrow('in its place'); expect(read('gone.txt')).toBe('only here\n')
  })
  it('knows where a line comes from', async () => {
    put('a.txt', 'one\ntwo\n'); const first = save('First'); put('a.txt', 'one\n2\n'); const second = save('Second'); put('a.txt', 'one\n2\nthree\n'); put('new.txt', 'x\n')
    expect((await p.line(place, 'a.txt', 1)).from).toMatchObject({ id: first, title: 'First', who: 'A Person' }); expect((await p.line(place, 'a.txt', 2)).from!.id).toBe(second); expect(await p.line(place, 'a.txt', 3)).toEqual({}); expect(await p.line(place, 'new.txt', 1)).toEqual({})
    put('.env', 'X=1\n'); await expect(p.line(place, '.env', 1)).rejects.toThrow('passwords')
  })
  it('in a folder that is only a part of the project it stays in that folder', async () => {
    put('in/a.txt', 'one\n'); put('out.txt', 'x\n'); save('First'); put('out.txt', 'y\n'); save('Only outside'); put('in/a.txt', 'two\n'); put('out.txt', 'z\n'); const both = save('Both')
    const part = new Place(path.join(root, 'in')); expect((await p.list(part)).commits.map((c) => [c.title, c.files])).toEqual([['Both', 1], ['First', 1]])
    const look = await p.look(part, both); expect(look.files.map((f) => f.file.path)).toEqual(['a.txt']); expect(look).toMatchObject({ outside: 1 }); await expect(p.revert(part, both)).rejects.toThrow('outside'); expect(existsSync(path.join(root, 'out.txt'))).toBe(true)
  })
})
