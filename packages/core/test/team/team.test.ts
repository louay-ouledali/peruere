import { renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SharedPart } from '@app/shared'
import { Repo } from '../../src/team/git.ts'
import { ByGit } from '../../src/team/way.ts'
import { git, print, put, Stage, type Someone } from './stage.ts'

// Each step starts git, and that takes a while on Windows when other tests run beside it.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

let stage: Stage
afterEach(() => stage.end())
const USERS: SharedPart = { kind: 'endpoint', name: 'POST /users', how: 'changes', change: 'needs an email' }
const names = async (p: Someone): Promise<string[]> => (await p.view()).team!.people.map((x) => x.name).sort()
/** Writes a page the way a stranger with the right to push could. */
async function post(p: Someone, person: string, data: Buffer): Promise<void> { const v = await p.view(); await new ByGit(new Repo(p.folder, path.join(stage.base, 'forge')), 'origin', v.team!.id).write(person, data, {}) }

describe('a team', () => {
  it('meets at the Git place, and each sees the cards of the others', async () => {
    stage = new Stage()
    const [ana, ben, cem] = await stage.team(['Ana', 'Ben', 'Cem']) as [Someone, Someone, Someone]
    for (const p of [ana, ben, cem]) expect(await names(p)).toEqual(['Ana', 'Ben', 'Cem'])
    await ana.desk().card({ goal: 'Add an email to users', files: ['src/users.ts'], parts: [USERS] })
    const heard = await ben.desk().card({ goal: 'Write the readme', files: ['docs/readme.md'], parts: [] })
    expect(heard).toContain('"Ana"'); expect(heard).toContain('"Add an email to users"'); expect(heard).not.toContain('stops')
    expect((await ben.view()).team!.people.find((x) => x.name === 'Ana')!.cards[0]).toMatchObject({ goal: 'Add an email to users', state: 'working', code: false, chat: false })
    // Only cards are there, nothing that shows up as a branch.
    expect(stage.refs().filter((r) => r.startsWith('refs/heads'))).toEqual(['refs/heads/main']); expect(stage.refs().filter((r) => r.includes('/card/'))).toHaveLength(3); expect(stage.refs().some((r) => r.includes('/code/'))).toBe(false)
  })
  it('changes nothing in the project, its index or its branches, and runs none of its hooks', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben'], true) as [Someone, Someone]
    for (const h of ['pre-push', 'post-index-change', 'reference-transaction', 'post-checkout', 'post-merge']) writeFileSync(path.join(ben.folder, '.git/hooks', h), '#!/bin/sh\necho ran >> hooked.txt\nexit 1\n', { mode: 0o755 })
    git(ben.folder, 'config', 'fetch.prune', 'true'); git(ben.folder, 'config', 'push.gpgSign', 'false'); git(ben.folder, 'config', 'commit.gpgSign', 'true')
    put(ben.folder, { 'src/b.ts': 'new\n', 'src/a.ts': 'ONE\n' })
    git(ben.folder, 'add', 'src/b.ts')
    const before = print(ben.folder)
    await ana.desk().card({ goal: 'Numbers', files: ['src/a.ts'], parts: [] })
    await ana.work({ 'src/a.ts': 'one\ntwo\nthree\nfour\nfive\nsix\nSEVEN\n' })
    await ben.desk().card({ goal: 'First', files: ['src/a.ts'], parts: [] })
    await ben.work({ 'src/a.ts': 'ONE\n' })
    await ben.sync()
    expect((await ben.view()).team!).toMatchObject({ codeProblem: null, trials: [{ person: 'Ana', state: 'clash' }] })
    expect(print(ben.folder)).toEqual(before)
  })
  it('goes on without a network, and catches up', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben']) as [Someone, Someone]
    renameSync(stage.place, `${stage.place}.away`)
    const heard = await ben.desk().card({ goal: 'Offline work', files: ['src/b.ts'], parts: [] })
    expect(heard).toContain('Your card is up.'.slice(0, 9)); expect(heard).toContain('can\'t be reached')
    expect(ben.desk().check('edit_file', 'src/b.ts')).toBeNull()
    expect((await ben.view()).team!.sync.problem).toContain('Work goes on')
    await expect(ben.sync()).rejects.toThrow('can\'t be reached')
    await ben.again()
    renameSync(`${stage.place}.away`, stage.place)
    await ben.sync(); await ana.sync()
    expect((await ana.view()).team!.people.find((x) => x.name === 'Ben')!.cards[0]!.goal).toBe('Offline work')
  })
  it('asks for a card before the first change, and hears of files a command changed without one', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben']) as [Someone, Someone]
    expect(ana.desk().check('edit_file', 'src/a.ts')).toContain('team_card'); expect(ana.desk().check('run_command')).toBeNull()
    await ana.work({ 'src/z.ts': 'x' }); await ben.sync()
    const card = (await ben.view()).team!.people.find((x) => x.name === 'Ana')!.cards[0]!
    expect(card).toMatchObject({ goal: 'No description yet', files: ['src/z.ts'] })
  })
  it('names files from the top of the project, also in a session that works below it', async () => {
    stage = new Stage()
    const [ana] = await stage.team(['Ana', 'Ben'], false) as [Someone]
    await ana.desk('sub').card({ goal: 'Below', files: ['a.ts', '..\\docs\\readme.md', '../../elsewhere'], parts: [] })
    expect((await ana.view()).team!.people[0]!.cards[0]!.files).toEqual(['src/a.ts', 'docs/readme.md'])
  })
})

