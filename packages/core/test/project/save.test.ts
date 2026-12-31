import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Place } from '../../src/agent/place.ts'
import { Changes } from '../../src/project/changes.ts'
import { Saving, titleOf } from '../../src/project/save.ts'

it('a name is one short line', () => {
  expect(titleOf('"Add a login page."\n\nBecause it was missing.')).toBe('Add a login page'); expect(titleOf('Commit message: Repair the clock')).toBe('Repair the clock'); expect(titleOf('\n\n')).toBe('')
  expect(titleOf('word '.repeat(40)).length).toBeLessThanOrEqual(72)
})
describe('saving', () => {
  let base: string, root: string, place: Place, s: Saving
  const put = (n: string, t: string): void => { mkdirSync(path.dirname(path.join(root, n)), { recursive: true }); writeFileSync(path.join(root, n), t) }, git = (...a: string[]): string => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(), me = { name: 'A Person', mail: 'a@example.org' }
  const key = `ghp_${'a1B2'.repeat(9)}`
  beforeEach(() => { base = mkdtempSync(path.join(tmpdir(), 'save-')); root = path.join(base, 'p'); mkdirSync(root); place = new Place(root); s = new Saving(new Changes({ place: () => place, events: () => [], undo: () => null, read: () => null, write: () => {} })) })
  afterEach(() => { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
  it('begins with Git, and leaves out what may hold a key until the user says so', async () => {
    put('a.txt', 'one\n'); put('.env', 'X=1\n'); put('b.txt', `token ${key}\n`)
    const look = await s.look(place); expect(look).toMatchObject({ begins: true, files: 1, title: 'First version' }); expect(look.held).toEqual(expect.arrayContaining([{ path: '.env', why: 'name' }, { path: 'b.txt', why: 'key' }]))
    expect(await s.save(place, 'First version', [], me)).toMatchObject({ files: 1, left: 2 }); expect(git('ls-files')).toBe('a.txt')
    await s.save(place, 'With b', ['b.txt']); expect(git('ls-files').split('\n').sort()).toEqual(['a.txt', 'b.txt']); await expect(s.save(place, 'More', [])).rejects.toThrow('nothing was saved'); await expect(s.save(place, key, [])).rejects.toThrow('key in this name')
  })
  it('takes deleted and new files, also with signs in their names', async () => {
    put('a.txt', 'one\n'); put('b.txt', 'two\n'); await s.save(place, 'First', [], me)
    rmSync(path.join(root, 'a.txt')); git('rm', '-q', 'b.txt'); put('c [1].txt', 'three\n'); expect(await s.save(place, 'Second', [])).toMatchObject({ files: 3, title: 'Second' })
    expect(git('ls-files')).toBe('c [1].txt'); expect(git('status', '--porcelain')).toBe(''); expect((await s.look(place)).problem).toContain('Nothing is different')
  })
  it('leaves what was put aside in the terminal as it was when it could not be saved', async () => {
    put('a.txt', 'one\n'); await s.save(place, 'First', [], me); put('a.txt', 'half\n'); git('add', 'a.txt'); put('a.txt', 'whole\n'); put('b.txt', 'new\n')
    put('.git/hooks/pre-commit', '#!/bin/sh\nexit 1\n'); chmodSync(path.join(root, '.git/hooks/pre-commit'), 0o755)
    await expect(s.save(place, 'Second', [])).rejects.toThrow('not saved'); expect(git('show', ':a.txt')).toBe('half'); expect(git('ls-files')).toBe('a.txt'); expect(readFileSync(path.join(root, 'a.txt'), 'utf8')).toBe('whole\n')
  })
  it('goes to another branch only when everything is saved, and writes over nothing', async () => {
    expect((await s.branches(place)).problem).toContain('no Git'); put('a.txt', 'one\n'); await s.save(place, 'First', [], me); const main = git('symbolic-ref', '--short', 'HEAD')
    put('a.txt', 'two\n'); await s.branch(place, 'try', true); expect(readFileSync(path.join(root, 'a.txt'), 'utf8')).toBe('two\n'); await expect(s.branch(place, main, false)).rejects.toThrow('not saved yet'); await expect(s.branch(place, '-f', true)).rejects.toThrow('this name'); await expect(s.branch(place, 'try', true)).rejects.toThrow('already')
    put('new.txt', 'x\n'); await s.save(place, 'Second', []); await s.branch(place, main, false); expect(existsSync(path.join(root, 'new.txt'))).toBe(false)
    writeFileSync(path.join(root, '.git', 'info', 'exclude'), 'new.txt\n'); put('new.txt', 'only here\n'); await expect(s.branch(place, 'try', false)).rejects.toThrow('Git says'); expect(readFileSync(path.join(root, 'new.txt'), 'utf8')).toBe('only here\n')
    expect((await s.branches(place)).all.map((b) => [b.name, !!b.now, b.title])).toEqual(expect.arrayContaining([[main, true, 'First'], ['try', false, 'Second']]))
  })
})
