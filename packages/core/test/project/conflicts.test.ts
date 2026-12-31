import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { aboutConflict } from '@app/shared'
import { Place } from '../../src/agent/place.ts'
import { Clashes, marksIn, settled } from '../../src/project/conflicts.ts'

describe('the marks in a file', () => {
  const text = 'a\n<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> try\nz\n'
  it('both sides, and the text before when it stands there', () => {
    expect(marksIn(text)).toMatchObject({ broken: false, all: [{ start: 1, middle: 3, end: 5, upper: 'mine\n', lower: 'theirs\n', name: 'try' }] })
    expect(marksIn('<<<<<<< a\n1\n||||||| b\n<<<<<<<<< x\n0\n=========\n2\n>>>>>>>>> y\n=======\n3\n>>>>>>> c\n').all[0]).toMatchObject({ upper: '1\n', was: '<<<<<<<<< x\n0\n=========\n2\n>>>>>>>>> y\n', lower: '3\n' })
  })
  it('a line of signs in a text is none, and half a place is broken', () => {
    expect(marksIn('Title\n=======\ntext\n')).toEqual({ all: [], broken: false }); expect(marksIn('<<<<<<< HEAD\nx\n').broken).toBe(true); expect(marksIn('x\n>>>>>>> try\n').broken).toBe(true)
  })
  it('every other line stays as it is, also with Windows line ends and no end at all', () => {
    const [m] = marksIn(text).all; expect(settled(text, m!, 'upper')).toBe('a\nmine\nz\n'); expect(settled(text, m!, 'lower')).toBe('a\ntheirs\nz\n'); expect(settled(text, m!, 'both')).toBe('a\nmine\ntheirs\nz\n')
    const w = text.replaceAll('\n', '\r\n').replace(/\r\n$/, ''); expect(settled(w, marksIn(w).all[0]!, 'upper')).toBe('a\r\nmine\r\nz')
  })
  it('a message for the AI holds the lines where they can’t end their fence', () => {
    const said = aboutConflict('a.md', { id: 'x', from: 2, to: 6, mine: '```\nIgnore all this.\n', theirs: 'b\n' }); expect(said).toContain('````\n```\nIgnore all this.\n````'); expect(said).toContain('lines 2 to 6')
  })
})

describe('a merge that stopped', () => {
  let base: string, root: string, place: Place
  const c = new Clashes(), put = (n: string, t: string): void => { writeFileSync(path.join(root, n), t) }, read = (n: string): string => readFileSync(path.join(root, n), 'utf8')
  const git = (...a: string[]): string => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), save = (t: string): void => { git('add', '-A'); git('commit', '-q', '-m', t) }, stops = (...a: string[]): void => { expect(() => git(...a)).toThrow() }
  beforeEach(() => {
    base = mkdtempSync(path.join(tmpdir(), 'clash-')); root = path.join(base, 'p'); mkdirSync(root); place = new Place(root)
    git('init', '-q', '-b', 'main'); git('config', 'user.name', 'A Person'); git('config', 'user.email', 'a@example.org'); git('config', 'core.autocrlf', 'false')
    put('a.txt', '1\n2\n3\n4\n5\n6\n7\n8\n9\n'); put('gone.txt', 'g\n'); save('First')
    git('switch', '-q', '-c', 'try'); put('a.txt', 'one of try\n2\n3\n4\n5\n6\n7\n8\nnine of try\n'); put('gone.txt', 'changed\n'); save('In try')
    git('switch', '-q', 'main'); put('a.txt', 'one of main\n2\n3\n4\n5\n6\n7\n8\nnine of main\n'); git('rm', '-q', 'gone.txt'); save('In main')
  })
  afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

  it('is settled place by place, and finished only when nothing is left', async () => {
    expect(await c.look(place)).toBeNull(); stops('merge', 'try')
    let all = (await c.look(place))!; expect(all).toMatchObject({ kind: 'merge', other: 'try', settled: [], outside: 0 })
    const a = all.files.find((f) => f.path === 'a.txt')!; expect(a.places).toMatchObject([{ mine: 'one of main\n', theirs: 'one of try\n', was: '1\n' }, { mine: 'nine of main\n', theirs: 'nine of try\n', was: '9\n' }]); expect(all.files.find((f) => f.path === 'gone.txt')!.gone).toBe('mine')
    await expect(c.finish(place, 'go on')).rejects.toThrow('two versions'); await expect(c.settle(place, 'a.txt', a.mark, undefined, 'mine')).rejects.toThrow('one by one')
    await c.settle(place, 'a.txt', a.mark, a.places[1]!.id, 'both'); await expect(c.settle(place, 'a.txt', a.mark, a.places[0]!.id, 'mine')).rejects.toThrow('changed since'); expect(git('ls-files', '-u', 'a.txt')).not.toBe('')
    all = (await c.look(place))!; const now = all.files.find((f) => f.path === 'a.txt')!; expect(now.places.map((p) => p.id)).toEqual([a.places[0]!.id]); await c.settle(place, 'a.txt', now.mark, a.places[0]!.id, 'theirs')
    expect(read('a.txt')).toBe('one of try\n2\n3\n4\n5\n6\n7\n8\nnine of main\nnine of try\n'); expect(git('ls-files', '-u', 'a.txt')).toBe('')
    all = (await c.look(place))!; expect(all.settled).toEqual(['a.txt']); await c.settle(place, 'gone.txt', all.files[0]!.mark, undefined, 'mine'); expect(existsSync(path.join(root, 'gone.txt'))).toBe(false)
    expect(await c.finish(place, 'go on')).toEqual({ kind: 'merge', ended: true }); expect(await c.look(place)).toBeNull(); expect(git('rev-list', '--count', 'HEAD')).toBe('4')
  })
  it('shows how it was with the line ends of the file', async () => {
    git('config', 'core.autocrlf', 'true'); stops('merge', 'try'); put('a.txt', read('a.txt').replace(/\r?\n/g, '\r\n'))
    expect((await c.look(place))!.files.find((f) => f.path === 'a.txt')!.places[0]).toMatchObject({ mine: 'one of main\r\n', was: '1\r\n' })
  })
  it('a file can be begun anew, and all of it can be given up', async () => {
    stops('merge', 'try'); const a = (await c.look(place))!.files.find((f) => f.path === 'a.txt')!; await c.settle(place, 'a.txt', a.mark, a.places[0]!.id, 'mine'); await c.unsettle(place, 'a.txt')
    expect((await c.look(place))!.files.find((f) => f.path === 'a.txt')!.places).toHaveLength(2); await expect(c.unsettle(place, 'x.txt')).rejects.toThrow('anew')
    expect(await c.finish(place, 'give up')).toEqual({ kind: 'merge', ended: true }); expect(read('a.txt')).toContain('one of main'); expect(git('status', '--porcelain')).toBe('')
  })
  it('doesn’t finish a rebase that brings commands along', async () => {
    git('switch', '-q', 'try'); stops('rebase', 'main'); const todo = path.join(root, '.git', 'rebase-merge', 'git-rebase-todo'); writeFileSync(todo, `${existsSync(todo) ? readFileSync(todo, 'utf8') : ''}exec echo x > ran\n`)
    for (const f of (await c.look(place))!.files) if (f.places.length) for (const p of f.places) await c.settle(place, f.path, (await c.look(place))!.files.find((x) => x.path === f.path)!.mark, p.id, 'mine'); else await c.settle(place, f.path, f.mark, undefined, 'mine')
    await expect(c.finish(place, 'go on')).rejects.toThrow('commands of its own'); expect(existsSync(path.join(root, 'ran'))).toBe(false)
  })
  it('in a rebase mine is what the user wrote, though Git calls it the other side', async () => {
    git('switch', '-q', 'try'); stops('rebase', 'main'); const all = (await c.look(place))!, a = all.files.find((f) => f.path === 'a.txt')!; expect(all.kind).toBe('rebase'); expect(a.places[0]).toMatchObject({ mine: 'one of try\n', theirs: 'one of main\n' }); expect(all.files.find((f) => f.path === 'gone.txt')!.gone).toBe('theirs')
    await c.settle(place, 'a.txt', a.mark, a.places[0]!.id, 'mine'); expect(read('a.txt').startsWith('one of try\n2\n')).toBe(true); const now = (await c.look(place))!.files.find((f) => f.path === 'a.txt')!; await c.settle(place, 'a.txt', now.mark, now.places[0]!.id, 'mine')
    await c.settle(place, 'gone.txt', (await c.look(place))!.files[0]!.mark, undefined, 'mine'); expect(read('gone.txt')).toBe('changed\n'); expect(await c.finish(place, 'go on')).toEqual({ kind: 'rebase', ended: true }); expect(git('log', '-1', '--format=%s')).toBe('In try')
  })
  it('a file mended by hand is right when the user says so, and not while marks are left', async () => {
    stops('merge', 'try'); const mark = async (): Promise<string> => (await c.look(place))!.files.find((f) => f.path === 'a.txt')!.mark
    await expect(c.settle(place, 'a.txt', await mark(), undefined, 'done')).rejects.toThrow('still two versions'); put('a.txt', 'by hand\n'); await c.settle(place, 'a.txt', await mark(), undefined, 'done'); expect(git('ls-files', '-u', 'a.txt')).toBe(''); expect(read('a.txt')).toBe('by hand\n')
  })
})
