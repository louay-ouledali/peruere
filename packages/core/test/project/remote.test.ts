import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Place } from '../../src/agent/place.ts'
import { besideIt, Remote } from '../../src/project/remote.ts'

/** The other place is a folder on this computer, so nothing leaves it. */
describe('sending and taking in', () => {
  let base: string, one: string, two: string, there: string
  const r = new Remote(), git = (at: string, ...a: string[]): string => execFileSync('git', a, { cwd: at, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), put = (at: string, n: string, t: string): void => writeFileSync(path.join(at, n), t)
  const person = (at: string): void => { git(at, 'config', 'user.name', 'A Person'); git(at, 'config', 'user.email', 'a@example.org'); git(at, 'config', 'core.autocrlf', 'false') }, save = (at: string, t: string): string => { git(at, 'add', '-A'); git(at, 'commit', '-q', '-m', t); return git(at, 'rev-parse', 'HEAD') }
  beforeEach(() => {
    base = mkdtempSync(path.join(tmpdir(), 'remote-')); one = path.join(base, 'one'); two = path.join(base, 'two'); there = path.join(base, 'there.git'); mkdirSync(one); git(base, 'init', '-q', '--bare', '-b', 'main', there); git(one, 'init', '-q', '-b', 'main'); person(one); put(one, 'a.txt', '1\n')
  })
  afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
  const begun = async (): Promise<void> => { const head = save(one, 'First'); git(one, 'remote', 'add', 'origin', there); await r.send(new Place(one), head, false); git(base, 'clone', '-q', there, two); person(two) }

  it('says what is missing, and makes the branch there the first time', async () => {
    const p = new Place(one); expect(await r.look(p)).toBeNull(); const head = save(one, 'First'); expect((await r.look(p))!.problem).toContain('no other place'); git(one, 'remote', 'add', 'origin', there)
    const look = (await r.look(p))!; expect(look).toMatchObject({ branch: 'main', remote: 'origin', ahead: 1, behind: 0, held: [], head }); expect(look.there).toBeUndefined(); expect(await r.send(p, head, false)).toBe(1); expect(git(there, 'rev-parse', 'main')).toBe(head); expect(await r.look(p)).toMatchObject({ there: 'main', ahead: 0, behind: 0 })
  })
  it('takes in only what fits, and writes over nothing', async () => {
    await begun(); const p = new Place(one); put(two, 'a.txt', '2\n'); put(two, 'new.txt', 'n\n'); save(two, 'Second'); git(two, 'push', '-q'); expect((await r.look(p))!.behind).toBe(0); await r.fetch(p); expect(await r.look(p)).toMatchObject({ behind: 1, coming: [{ title: 'Second' }] })
    put(one, 'a.txt', 'open\n'); await expect(r.take(p)).rejects.toThrow('aren’t saved'); expect(readFileSync(path.join(one, 'a.txt'), 'utf8')).toBe('open\n'); put(one, 'a.txt', '1\n')
    writeFileSync(path.join(one, '.git', 'info', 'exclude'), 'new.txt\n'); put(one, 'new.txt', 'only here\n'); await expect(r.take(p)).rejects.toThrow(); expect(readFileSync(path.join(one, 'new.txt'), 'utf8')).toBe('only here\n'); rmSync(path.join(one, 'new.txt'))
    expect(await r.take(p)).toBe(1); expect(existsSync(path.join(one, 'new.txt'))).toBe(true)
  })
  it('sends nothing when both have new commits, when more was saved since, or when a key may be in it', async () => {
    await begun(); const p = new Place(one); put(one, 'b.txt', `ghp_${'a1B2'.repeat(9)}\n`); const old = save(one, 'With a key'); rmSync(path.join(one, 'b.txt')); const head = save(one, 'Without it')
    expect((await r.look(p))!.held).toEqual(['b.txt']); await expect(r.send(p, old, true)).rejects.toThrow('since you looked'); await expect(r.send(p, head, false)).rejects.toThrow('password or a key')
    put(two, 'c.txt', 'c\n'); const theirs = save(two, 'Theirs'); git(two, 'push', '-q'); await expect(r.send(p, head, true)).rejects.toThrow('newer commits'); expect(git(there, 'rev-parse', 'main')).toBe(theirs)
    await r.fetch(p); const now = (await r.look(p))!; expect(now).toMatchObject({ ahead: 2, behind: 1 }); expect(now.notTake).toContain('Both places'); await expect(r.take(p)).rejects.toThrow('Both places')
  })
  it('takes no option for the name of a place, and sends nothing to a folder that came along', async () => {
    const p = new Place(one), head = save(one, 'First'); writeFileSync(path.join(one, '.git', 'config'), `${readFileSync(path.join(one, '.git', 'config'), 'utf8')}[remote "--upload-pack=evil"]\n\turl = x\n[branch "main"]\n\tremote = --upload-pack=evil\n\tmerge = refs/heads/main\n`)
    expect((await r.look(p))!.problem).toContain('no other place'); await expect(r.fetch(p)).rejects.toThrow('no other place'); git(one, 'remote', 'add', 'origin', '../there.git'); await expect(r.send(p, head, false)).rejects.toThrow('beside itself')
    expect(['sub/x.git', '../x', '.'].every(besideIt)).toBe(true); expect(['https://a.b/c', 'git@a.b:c/d.git', 'ssh://a/b', there].some(besideIt)).toBe(false)
  })
})
