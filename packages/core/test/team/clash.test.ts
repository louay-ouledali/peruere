import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SharedPart } from '@app/shared'
import { Stage, type Someone } from './stage.ts'

// Each step starts git, and that takes a while on Windows when other tests run beside it.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

let stage: Stage
afterEach(() => stage.end())
const USERS: SharedPart = { kind: 'endpoint', name: 'POST /users', how: 'changes', change: 'needs an email' }
const until = async (ok: () => Promise<boolean>): Promise<void> => { for (let i = 0; i < 200; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 40)) } throw new Error('It took too long.') }
const clashes = async (p: Someone) => (await p.view()).team!.clashes

describe('getting in each other\'s way', () => {
  it('near each other: a note, once, and the work goes on', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben']) as [Someone, Someone]
    await ben.desk().card({ goal: 'B', files: ['src/b.ts'], parts: [] })
    await ana.desk().card({ goal: 'A', files: ['src/a.ts'], parts: [] }); await ben.sync()
    expect(ben.desk().check('edit_file', 'src/b.ts')).toBeNull()
    expect(ben.desk().news('')).toContain('"Ana" works near you'); expect(ben.desk().news('')).toBe('')
  })
  it('in one file: a proposal comes first, then each does their part', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben']) as [Someone, Someone]
    await ana.desk().card({ goal: 'Top of a', files: ['src/a.ts'], parts: [] })
    await ben.desk().card({ goal: 'End of a', files: ['src/a.ts'], parts: [] })
    expect(ben.desk().check('edit_file', 'src/a.ts')).toContain('team_propose'); expect(ben.desk().check('edit_file', 'docs/x.md')).toBeNull()
    const tag = (await clashes(ben))[0]!.card.id.slice(0, 6)
    await ben.desk().propose({ card: tag, text: 'You take the first three lines, I take the rest.' })
    expect(ben.desk().check('edit_file', 'src/a.ts')).toBeNull()
    await ana.sync()
    expect(ana.desk().check('edit_file', 'src/a.ts')).toContain('"You take the first three lines, I take the rest."')
  })
  it('a yes to the same words on a second card of the same two pieces of work counts there too, other words stay open', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben']) as [Someone, Someone]
    await ana.desk().card({ goal: 'Email for users', files: ['src/users.ts', 'src/a.ts'], parts: [USERS] })
    await ben.desk().card({ goal: 'Sign up page', files: ['src/a.ts'], parts: [{ kind: 'endpoint', name: '/users', how: 'uses' }] })
    await ana.sync()
    const tag = (await clashes(ben))[0]!.card.id.slice(0, 6)
    await ben.desk().propose({ card: tag, text: 'Email is optional until Friday.' }); await ana.sync()
    expect((await clashes(ana)).map((c) => [c.kind, c.settled])).toEqual([['part', null], ['file', null]])
    await ana.teams.agree('s1', (await clashes(ana))[0]!.proposals[0]!.id); await ben.sync()
    await ben.teams.agree('s1', (await clashes(ben))[0]!.proposals[0]!.id); await ana.sync()
    for (const p of [ana, ben]) expect((await clashes(p)).map((c) => c.settled)).toEqual(['agreed', 'agreed'])
  })
  it('a card with other words stays open after a yes', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben']) as [Someone, Someone]
    await ana.desk().card({ goal: 'Email for users', files: ['src/users.ts', 'src/a.ts'], parts: [USERS] })
    await ben.desk().card({ goal: 'Sign up page', files: ['web/signup.ts'], parts: [{ kind: 'endpoint', name: '/users', how: 'uses' }] })
    await ana.sync()
    const tag = (await clashes(ben))[0]!.card.id.slice(0, 6)
    await ben.desk().propose({ card: tag, text: 'Email is optional until Friday.' }); await ana.sync()
    await ana.teams.agree('s1', (await clashes(ana))[0]!.proposals[0]!.id); await ben.sync()
    await ben.teams.agree('s1', (await clashes(ben))[0]!.proposals[0]!.id)
    // Only now the two meet in a file too, and there other words are proposed.
    await ben.desk().card({ goal: 'Sign up page', files: ['web/signup.ts', 'src/a.ts'], parts: [{ kind: 'endpoint', name: '/users', how: 'uses' }] })
    await ben.desk().propose({ card: tag, text: 'I take the end of the file.' }); await ana.sync()
    expect((await clashes(ana)).map((c) => [c.kind, c.settled])).toEqual([['part', 'agreed'], ['file', null]])
  })
  it('at a shared part: everything stops until both people agree to the same words', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben']) as [Someone, Someone]
    await ana.desk().card({ goal: 'Email for users', files: ['src/users.ts'], parts: [USERS] })
    const heard = await ben.desk().card({ goal: 'Sign up page', files: ['web/signup.ts'], parts: [{ kind: 'endpoint', name: '/users', how: 'uses' }] })
    expect(heard).toContain('Your work stops here'); await ana.sync()
    for (const p of [ana, ben]) { expect(p.desk().check('edit_file', `${p.name}.ts`)).toContain('stops'); expect(p.desk().check('run_command')).toContain('stops') }
    await ben.desk().propose({ card: (await clashes(ben))[0]!.card.id.slice(0, 6), text: 'Email is optional until Friday.' }); await ana.sync()
    // The proposal alone settles nothing: people agree, not their AIs.
    expect(ben.desk().check('edit_file', 'ben.ts')).toContain('stops')
    const id = (await clashes(ana))[0]!.proposals[0]!.id
    await ana.teams.agree('s1', id); await ben.sync()
    expect(ben.desk().check('edit_file', 'ben.ts')).toContain('stops'); expect(ana.desk().check('edit_file', 'ana.ts')).toContain('stops')
    await ben.teams.agree('s1', id); await ana.sync()
    for (const p of [ana, ben]) { expect((await clashes(p))[0]!.settled).toBe('agreed'); expect(p.desk().check('edit_file', `${p.name}.ts`)).toContain('"Email is optional until Friday."'); expect(p.desk().check('edit_file', `${p.name}.ts`)).toBeNull() }
  })
  it('lets the user go on alone, and the other side sees it', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben']) as [Someone, Someone]
    await ana.desk().card({ goal: 'A', files: [], parts: [USERS] }); await ben.desk().card({ goal: 'B', files: [], parts: [USERS] }); await ana.sync()
    await ben.teams.goOn('s1', (await clashes(ben))[0]!.key); await ana.sync()
    expect(ben.desk().check('edit_file', 'ben.ts')).toBeNull(); expect(ana.desk().check('edit_file', 'ana.ts')).toContain('stops'); expect((await clashes(ana))[0]!.theyWentOn).toBe(true)
    // Finished work stands in nobody's way.
    await ben.teams.finish('s1'); await ana.sync()
    expect(await clashes(ana)).toEqual([])
  })
  it('hears when a change mentions what somebody else changes', async () => {
    stage = new Stage()
    const [ana, ben] = await stage.team(['Ana', 'Ben']) as [Someone, Someone]
    await ana.desk().card({ goal: 'A', files: ['src/users.ts'], parts: [USERS, { kind: 'type', name: 'User', how: 'changes' }] })
    await ben.desk().card({ goal: 'B', files: ['web/x.ts'], parts: [] })
    expect(ben.desk().news('the userland of Users')).toBe(''); expect(ben.desk().news('fetch("/users", {})')).toContain('"/users"'); expect(ben.desk().news('fetch("/users", {})')).toBe('')
  })
})

