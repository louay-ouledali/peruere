import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { git, print, put, Stage, type Someone } from './stage.ts'

// Each step starts git, and that takes a while on Windows when other tests run beside it.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

let stage: Stage
afterEach(() => stage.end())
const until = async (ok: () => Promise<boolean>): Promise<void> => { for (let i = 0; i < 200; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 40)) } throw new Error('It took too long.') }
const names = async (p: Someone): Promise<string[]> => (await p.view()).team!.people.map((x) => x.name).sort()

describe('code', () => {
  it('is merged on trial and tested in a copy, after a yes', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben'], true) as [Someone, Someone]
    await ana.desk().card({ goal: 'A', files: ['src/a.ts'], parts: [] }); await ana.work({ 'src/a.ts': 'ONE\ntwo\nthree\nfour\nfive\nsix\nseven\n' })
    await ben.desk().card({ goal: 'B', files: ['src/a.ts'], parts: [] }); await ben.work({ 'src/a.ts': 'one\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n' })
    const trial = (await ben.view()).team!.trials[0]!
    expect(trial).toMatchObject({ person: 'Ana', state: 'clean', sessionId: 's1', tests: null })
    const before = print(ben.folder)
    await ben.teams.test({ folder: ben.folder, card: trial.card, sessionId: 's1', command: 'node -e "const t=require(\'fs\').readFileSync(\'src/a.ts\',\'utf8\');console.log(t.startsWith(\'ONE\')&&t.includes(\'SEVEN\'),process.cwd()!==process.env.X);require(\'fs\').writeFileSync(\'left.txt\',\'x\')"' })
    await until(async () => (await ben.view()).team!.trials[0]!.tests?.state !== 'running')
    expect((await ben.view()).team!.trials[0]!.tests).toMatchObject({ state: 'passed', output: 'true true' })
    expect(print(ben.folder)).toEqual(before)
    await expect(ben.teams.test({ folder: ben.folder, card: 'f'.repeat(16), sessionId: 's1', command: 'x' })).rejects.toThrow('nothing to test')
  })
  it('keeps keys, ignored files and untouched work at home', async () => {
    stage = new Stage()
    const [ana] = await stage.team(['Ana', 'Ben'], true) as [Someone]
    put(ana.folder, { '.gitignore': 'private/\n', 'mine.txt': 'my own unfinished words' })
    // A commit that was never pushed holds a key too.
    put(ana.folder, { 'old/settings.ts': `export const k = 'ghp_${'a'.repeat(36)}'\n`, 'deploy.pem': 'x' }); git(ana.folder, 'add', 'old/settings.ts', 'deploy.pem'); git(ana.folder, 'commit', '-qm', 'Oops')
    await ana.desk().card({ goal: 'A', files: ['mine.txt', 'src/a.ts'], parts: [] })
    await ana.work({ 'src/a.ts': 'changed\n', '.env': 'KEY=1', 'private/x.txt': 'x', 'src/config.ts': 'const key = "AKIAABCDEFGHIJKLMNOP"\n' })
    const ref = stage.refs().find((r) => r.includes('/code/'))!, there = git(stage.place, 'ls-tree', '-r', '--name-only', ref).split('\n')
    expect(there.sort()).toEqual(['docs/readme.md', 'src/a.ts', 'src/users.ts']); expect(git(stage.place, 'show', `${ref}:src/a.ts`)).toBe('changed')
    expect(git(stage.place, 'log', '--format=%s', ref).split('\n')).toEqual(['Changed files of a shared chat', 'Start'])
    expect((await ana.view()).team!.kept.sort()).toEqual(['.env', 'deploy.pem', 'old/settings.ts', 'private/x.txt', 'src/config.ts'])
  })
  it('goes away when it is no longer shared, when the work is done, and on leaving', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben'], true) as [Someone, Someone]
    const codes = (): number => stage.refs().filter((r) => r.includes('/code/')).length
    for (const p of [ana, ben]) { await p.desk().card({ goal: p.name, files: [], parts: [] }); await p.work({ [`src/${p.name}.ts`]: 'x\n' }) }
    expect(codes()).toBe(2)
    await ana.teams.set(ana.folder, { code: false }); expect(codes()).toBe(1)
    await ana.teams.set(ana.folder, { code: true }); expect(codes()).toBe(2)
    await ana.teams.finish('s1'); expect(codes()).toBe(1)
    await ben.teams.leave(ben.folder); expect(codes()).toBe(0)
    await ana.sync(); expect(await names(ana)).toEqual(['Ana']); expect((await ben.view()).team).toBeNull()
  })
  it('still sends the cards when the Git place refuses the files', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben'], true) as [Someone, Someone]
    writeFileSync(path.join(stage.place, 'hooks/update'), '#!/bin/sh\ncase "$1" in */code/*) echo "too large, declined" >&2; exit 1;; esac\n', { mode: 0o755 })
    await ana.desk().card({ goal: 'A', files: [], parts: [] }); await ana.work({ 'src/n.ts': 'x\n' }); await ben.sync()
    expect((await ana.view()).team).toMatchObject({ codeProblem: expect.stringContaining('declined'), sync: { problem: null } })
    expect((await ben.view()).team!.people.find((x) => x.name === 'Ana')!.cards[0]).toMatchObject({ files: ['src/n.ts'], code: false })
  })
})

describe('chats', () => {
  it('stay private until their owner shares one, and go away again', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben'], true) as [Someone, Someone]
    await ana.desk().card({ goal: 'A', files: [], parts: [] }); await ana.work({ 'src/a.ts': 'x\n' }); await ben.sync()
    const all = (): string => stage.refs().map((r) => git(stage.place, 'grep', '-l', '-e', '', r)).join('\n')
    expect(all()).not.toContain('chat-')
    const id = async (): Promise<{ person: string; card: string }> => { const p = (await ben.view()).team!.people.find((x) => x.name === 'Ana')!; return { person: p.id, card: p.cards[0]!.id } }
    const at = await id()
    await expect(ben.teams.chat(ben.folder, at.person, at.card)).rejects.toThrow('not shared')
    await ana.teams.share('s1', true); await ben.sync()
    expect((await ben.teams.chat(ben.folder, at.person, at.card)).lines).toEqual([{ who: 'person', text: 'My secret plan' }, { who: 'ai', text: 'Fine.' }])
    await ana.teams.share('s1', false); await ben.sync()
    await expect(ben.teams.chat(ben.folder, at.person, at.card)).rejects.toThrow('not shared'); expect(all()).not.toContain('chat-')
  })
})

