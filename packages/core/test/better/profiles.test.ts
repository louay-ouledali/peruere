import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { needsOwner, FOR_APP } from '../../src/phone/allowed.ts'
import { schemas } from '../../src/server/schemas.ts'
import { stage, type Stage } from './stage.ts'

let s: Stage
beforeEach(() => { s = stage() })
afterEach(() => s.close())
const list = () => s.service.profiles.view()

describe('setting profiles', () => {
  it('turns the settings of today into the first profile, and keeps the two the same', async () => {
    const [first, ...others] = list().all
    expect(others).toEqual([])
    expect(first).toMatchObject({ name: 'My settings', inUse: true, missing: [] })
    await s.ask()['settings.set']({ mainModelId: 'dense-4b', tuning: { 'dense-4b': { threads: 6 } }, monthlyBudgetUsd: 5 })
    expect(list().all[0]!.values).toMatchObject({ mainModelId: 'dense-4b', tuning: { 'dense-4b': { threads: 6 } } })
    await s.restart()
    expect((await s.ask()['tuning.fit']({ modelId: 'dense-4b' })).tuning).toMatchObject({ threads: 6, engine: 'auto' })
    expect(list().all).toHaveLength(1)
    expect(list().all[0]).toMatchObject({ id: first!.id, values: { mainModelId: 'dense-4b' } })
  })
  it('holds nothing but the tuning', () => {
    expect(Object.keys(list().all[0]!.values).sort()).toEqual(['engineId', 'mainModelId', 'overload', 'patience', 'roles', 'smallModelId', 'tuning', 'unloadAfterMinutes'])
  })
  it('copies, switches, compares, renames and removes', async () => {
    const ask = s.ask(), mine = list().all[0]!.id
    const fast = await ask['profiles.copy']({ name: 'Fast' })
    expect(fast.inUse).toBe(false)
    expect((await ask['profiles.copy']({ name: 'fast' })).name).toBe('fast 2')
    await ask['settings.set']({ monthlyBudgetUsd: 7, asks: { work: 'read-only' } })
    await ask['profiles.use']({ id: fast.id })
    await ask['settings.set']({ patience: 'fast', mainModelId: 'own-abc', tuning: { 'own-abc': { kvPrecision: 'q8' } } })
    expect(await ask['profiles.compare']({ a: mine, b: fast.id })).toEqual([
      { what: 'Main model', a: 'None chosen', b: 'Mine' }, { what: 'Longest wait for a first answer', a: '10 minutes', b: '2 minutes' },
      { what: 'Compression of the conversation memory, Mine', a: 'Chosen by the app', b: 'Light' },
    ])
    await ask['profiles.use']({ id: mine })
    // Everything that is no tuning stays as it was.
    expect(await ask['settings.get']()).toMatchObject({ patience: 'balanced', mainModelId: null, tuning: {}, monthlyBudgetUsd: 7, asks: { work: 'read-only' } })
    expect(list().all.find((p) => p.id === fast.id)!.values.patience).toBe('fast')
    expect(() => ask['profiles.rename']({ id: fast.id, name: 'my SETTINGS' })).toThrow(/has this name/)
    expect(() => ask['profiles.remove']({ id: mine })).toThrow(/in use/)
    expect((await ask['profiles.remove']({ id: fast.id })).all.map((p) => p.name)).toEqual(['My settings', 'fast 2'])
  })
  it('has a picture for each, and draws another one when asked', async () => {
    const ask = s.ask(), two = await ask['profiles.copy']({ name: 'Two' }), [mine] = list().all
    expect(two.picture).toBeTruthy(); expect(two.picture).not.toBe(mine!.picture)
    const next = await ask['profiles.picture']({ id: two.id })
    expect(next.picture).not.toBe(two.picture)
    await s.restart()
    expect(list().all.find((p) => p.id === two.id)!.picture).toBe(next.picture)
  })
  it('begins with the profile the user chose for the start, and asks again when that one is gone', async () => {
    const ask = s.ask(), mine = list().all[0]!.id, two = await ask['profiles.copy']({ name: 'Two' })
    expect((await ask['settings.get']()).beginWith).toBe('ask')
    await ask['profiles.use']({ id: two.id }); await ask['settings.set']({ patience: 'fast' }); await ask['profiles.use']({ id: mine })
    await ask['settings.set']({ beginWith: two.id })
    await s.restart()
    expect(list().all[0]!.id).toBe(two.id); expect((await s.ask()['settings.get']()).patience).toBe('fast')
    expect(list().all.find((p) => p.id === mine)!.values.patience).toBe('balanced')
    await s.ask()['profiles.use']({ id: mine }); await s.ask()['profiles.remove']({ id: two.id })
    expect((await s.ask()['settings.get']()).beginWith).toBe('ask')
  })
  it('waits with the switch until nobody is answering', async () => {
    const ask = s.ask(), other = await ask['profiles.copy']({ name: 'Other' }), chat = s.service.sessions.create({ kind: 'chat', modelId: 'dense-4b' })
    await ask['chat.send']({ sessionId: chat.id, text: 'a long one' })
    expect((await ask['profiles.use']({ id: other.id })).waiting).toBe(other.id)
    expect(s.service.profiles.inUse).not.toBe(other.id)
    await s.until(() => s.service.profiles.inUse === other.id)
    expect(s.service.sessions.messages(chat.id)[1]).toMatchObject({ state: 'done' })
    expect(list().waiting).toBeNull()
  })
  it('names models and engines that are gone', async () => {
    const ask = s.ask()
    await ask['settings.set']({ mainModelId: 'own-abc' })
    const old = await ask['profiles.copy']({ name: 'Old' })
    s.models = s.models.slice(0, 1)
    await s.restart()
    expect(list().all.find((p) => p.id === old.id)!.missing).toEqual(['Mine'])
  })
  it('starts the engine the profile names', async () => {
    await s.service.profiles.take({ kind: 'engine', engineId: 'new' }, 'x')
    // Without this, changing to another profile and back would lose what was taken over.
    expect(list().all[0]!.values.engineId).toBe('new')
    await s.ask()['engine.start']({ modelId: 'dense-4b' })
    expect((await s.ask()['settings.get']()).engineId).toBe('new')
    expect(s.service.engineInUse).toBe('b200')
  })
  it('takes a change back days later, and only that change', async () => {
    const ask = s.ask()
    await ask['settings.set']({ tuning: { 'dense-4b': { threads: 6 } } })
    await s.service.profiles.take({ kind: 'setting', modelId: 'dense-4b', tuning: { threads: 4, drafts: false } }, 'Fewer threads.')
    await ask['settings.set']({ patience: 'patient', tuning: { 'dense-4b': { threads: 4, drafts: false, kvPrecision: 'q8' } } })
    await s.restart()
    expect(list().back).toMatchObject({ what: 'Fewer threads.' })
    await s.ask()['profiles.back']()
    expect(await s.ask()['settings.get']()).toMatchObject({ patience: 'patient', tuning: { 'dense-4b': { threads: 6, kvPrecision: 'q8' } } })
    expect((await s.ask()['settings.get']()).tuning['dense-4b']).not.toHaveProperty('drafts')
    expect(list().back).toBeNull()
  })
})

describe('a profile as a file', () => {
  const file = (name = 'p.json') => join(s.folder, name)
  const write = (o: object): string => { writeFileSync(file('in.json'), JSON.stringify({ kind: 'setting profile', version: 1, name: 'From outside', ...o })); return file('in.json') }
  it('goes out without folders and ids made from them, and comes back the same', async () => {
    const ask = s.ask()
    await ask['settings.set']({ mainModelId: 'own-abc', smallModelId: 'dense-4b', patience: 'fast', tuning: { 'own-abc': { threads: 5 } } })
    const mine = list().all[0]!
    await ask['profiles.save']({ id: mine.id, path: file() })
    const text = readFileSync(file(), 'utf8')
    expect(text).not.toContain('own-abc')
    expect(text).not.toContain(JSON.stringify(s.folder).slice(1, -1))
    const { profile, left } = await ask['profiles.read']({ path: file() })
    expect(left).toEqual([])
    expect(profile).toMatchObject({ name: 'My settings 2', inUse: false, values: mine.values })
  })
  it('reads the engine tuning and defaults older files to auto', async () => {
    const ask = s.ask(), models = { m1: { name: 'Small', store: 'dense-4b' } }
    for (const own of [{ threads: 5 }, { threads: 5, engine: 'ik_llama.cpp' }] as const) {
      const { profile, left } = await ask['profiles.read']({ path: write({ models, tuning: { m1: own } }) })
      expect(left).toEqual([])
      await ask['profiles.use']({ id: profile.id })
      expect((await ask['tuning.fit']({ modelId: 'dense-4b' })).tuning).toMatchObject({ engine: 'auto', ...own })
    }
  })
  it('never lowers a protection', async () => {
    const { profile, left } = await s.ask()['profiles.read']({ path: write({ overload: true, tuning: { m1: { ramLimitBytes: null, threads: 3 } }, models: { m1: { name: 'Small', store: 'dense-4b' } } }) })
    expect(profile.values).toMatchObject({ overload: false, tuning: { 'dense-4b': { threads: 3 } } })
    expect(profile.values.tuning['dense-4b']).not.toHaveProperty('ramLimitBytes')
    expect(left).toHaveLength(2)
  })
  it('takes only what it knows, and names models that are not here', async () => {
    const { profile, left } = await s.ask()['profiles.read']({ path: write({
      asks: { code: 'free-in-folder' }, monthlyBudgetUsd: 1e6, patience: 'forever', unloadAfterMinutes: -4, mainModel: 'm1', smallModel: 'm2', roles: { chat: '__proto__', code: 'toString' },
      models: { m1: { name: 'Far away\u0000 27B', bytes: 9 }, m2: { name: 'Small', bytes: 5, store: 'dense-4b' } }, tuning: { m2: { threads: '8; rm -rf', '--flag': 'x', batchTokens: 1_024 }, m1: { threads: 2 } }, engine: { version: 'b999', backend: 'cuda' },
    }) })
    expect(profile.values).toMatchObject({ patience: 'balanced', unloadAfterMinutes: 10, mainModelId: null, smallModelId: 'dense-4b', roles: { chat: null, work: null }, tuning: { 'dense-4b': { batchTokens: 1_024 } }, engineId: null })
    expect(profile.values.tuning).toEqual({ 'dense-4b': { batchTokens: 1_024 } })
    expect(left.join('\n')).toMatch(/Far away 27B is not on this computer/)
    expect(left.join('\n')).toMatch(/engine b999 is not on this computer/)
    expect(left.join('\n')).not.toMatch(/rm -rf|--flag/)
    expect(await s.ask()['settings.get']()).toMatchObject({ monthlyBudgetUsd: null, asks: { work: null } })
  })
  it('refuses other files', async () => {
    const ask = s.ask()
    writeFileSync(file('a.json'), '{"kind":"something"}'); writeFileSync(file('b.json'), 'x'); writeFileSync(file('c.json'), ' '.repeat(300_000))
    for (const [f, why] of [['a.json', /not a setting profile/], ['b.json', /can't be read/], ['c.json', /too large/], ['d.json', /not found/], ['e.txt', /ends in .json/]] as const) await expect(ask['profiles.read']({ path: file(f) })).rejects.toThrow(why)
    expect(() => ask['profiles.save']({ id: list().all[0]!.id, path: join(s.folder, 'app.db') })).toThrow(/ends in .json/)
  })
})

it('asks a phone for the finger before anything changes', () => {
  for (const m of ['profiles.list', 'profiles.compare']) expect(needsOwner(m, {})).toBe(false)
  for (const m of ['profiles.copy', 'profiles.rename', 'profiles.use', 'profiles.remove', 'profiles.back']) expect(needsOwner(m, {})).toBe(true)
  expect(FOR_APP).not.toHaveProperty('profiles.read')
  expect(Object.keys(schemas).filter((m) => m.startsWith('profiles.'))).toHaveLength(10)
})
it('changes the engine only with a profile or a trial', async () => { expect(await s.ask()['settings.set']({ engineId: 'new', patience: 'fast' })).toMatchObject({ engineId: null, patience: 'fast' }) })
