import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Here } from '@app/shared'
import { lookAround, Surroundings } from '../../src/project/here.ts'

let folder: string
const git = (at: string, ...args: string[]): void => { execFileSync('git', ['-c', 'user.email=a@b.c', '-c', 'user.name=a', '-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], { cwd: at, stdio: 'ignore' }) }
const put = (name: string, text = 'x'): void => { mkdirSync(join(folder, name, '..'), { recursive: true }); writeFileSync(join(folder, name), text) }
const repo = (at: string): void => { mkdirSync(at, { recursive: true }); git(at, 'init', '-q') }
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'here-')) })
afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))
/** Git on this computer can need longer than the app gives it, so the tests of what is found give it time. */
const look = () => lookAround(folder, 10_000)

describe('what is in a folder', () => {
  it('names the repository, its branch and what is different', async () => {
    repo(folder); put('kept.txt'); put('gone.txt'); git(folder, 'add', '-A'); git(folder, 'commit', '-qm', 'one')
    put('kept.txt', 'changed'); unlinkSync(join(folder, 'gone.txt')); put('fresh.txt')
    const here = await look()
    expect(here.repositories).toEqual([{ path: '.', name: expect.any(String), branch: 'main', changed: 3, ahead: 0 }])
    expect(Object.fromEntries(here.changed.map((f) => [f.path, f.how]))).toEqual({ 'kept.txt': 'changed', 'gone.txt': 'gone', 'fresh.txt': 'new' })
    expect(here.more).toBeUndefined()
  })
  it('finds repositories two levels down, not deeper and not in node_modules', async () => {
    repo(join(folder, 'a')); repo(join(folder, 'deep', 'b')); repo(join(folder, 'deep', 'er', 'c')); repo(join(folder, 'node_modules', 'd'))
    put('a/new.txt')
    const here = await look()
    expect(here.repositories.map((r) => r.path).sort()).toEqual(['a', 'deep/b'])
    expect(here.changed.map((f) => f.path)).toEqual(['a/new.txt'])
  })
  it('gives at most thirty files, the newest first, and twelve repositories', async () => {
    repo(folder); for (let i = 0; i < 35; i++) put(`f${i}.txt`)
    expect((await look()).changed.length).toBe(30)
    for (let i = 0; i < 14; i++) repo(join(folder, `r${i}`))
    const here = await look(); expect(here.repositories.length).toBe(12); expect(here.more).toBe(true); expect(here.changed.some((f) => f.path === 'r0/')).toBe(false)
  })
  it('stops when there is no time, and says so', async () => {
    repo(folder); put('a.txt')
    const began = Date.now(), here = await lookAround(folder, 0)
    expect(here.more).toBe(true); expect(Date.now() - began).toBeLessThan(1_000)
  })
  it('is empty without a repository', async () => { put('a.txt'); expect(await look()).toEqual({ repositories: [], changed: [] }) })
})

describe('telling the window', () => {
  it('says nothing while nothing is different, and tells once when something is', async () => {
    repo(folder)
    const told: Here[] = [], running = [] as { id: string; name: string; kind: 'server' }[]
    const all = new Surroundings({ folder: () => folder, running: () => [...running], push: (_, here) => told.push(here), every: 30 })
    const first = await all.want({}, 's')
    expect(first?.folder).toBe(folder)
    running.push({ id: '1', name: 'npm run dev', kind: 'server' }); all.changed(); all.changed()
    for (let i = 0; i < 100 && !told.length; i++) await new Promise((r) => setTimeout(r, 50))
    expect(told).toHaveLength(1); expect(told[0]!.running).toEqual(running)
    all.changed(); await new Promise((r) => setTimeout(r, 800)); expect(told).toHaveLength(1)
    all.close()
  })
  it('keeps the other window watching and takes fresh snapshots after release', async () => {
    const first = {}, other = {}, told: Here[] = []
    let reads = 0
    const all = new Surroundings({ folder: () => folder, running: () => [{ id: String(++reads), name: 'site', kind: 'server' }], push: (_, here) => told.push(here), every: 10 })
    try {
      await all.want(first, 's')
      await all.want(other, 's')
      told.length = 0
      await all.want(first, null)
      expect(all.wants(first, 's')).toBe(false)
      expect(all.wants(other, 's')).toBe(true)
      all.changed()
      for (let i = 0; i < 80 && !told.length; i++) await new Promise((r) => setTimeout(r, 25))
      expect(told).toHaveLength(1)
      await all.want(other, null)
      const before = reads
      await all.look('s')
      all.changed()
      await new Promise((r) => setTimeout(r, 50))
      expect(reads).toBe(before + 1)
      expect((await all.want(first, 's'))?.running[0]?.id).toBe(String(before + 2))
    } finally { all.close() }
  })
  it('has nothing to say for a chat without a folder', async () => {
    const all = new Surroundings({ folder: () => null, running: () => [], push: () => {} })
    expect(await all.look('s')).toEqual({ folder: null, repositories: [], changed: [], running: [] }); all.close()
  })
})
