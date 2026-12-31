import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIGHT, world, type World } from '../mix/helpers.ts'

/** Stopped in the middle, a model that talks nonsense or not at all, a disk that is full: nothing stays working for ever and nothing that was there is lost. */
let w: World
const h = (): World['service']['handlers'] => w.service.handlers
const never = async (_: unknown, signal: AbortSignal): Promise<string> => new Promise((_, no) => { signal.addEventListener('abort', () => no(signal.reason), { once: true }) })
const bot = async (): Promise<string> => (await h()['bots.list']())[0]!.id
beforeEach(async () => { w = await world(); w.light = async () => 'DONE' })
afterEach(async () => { vi.restoreAllMocks(); await w.close() })

async function answered(): Promise<{ id: string; messageId: string }> {
  const s = await h()['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })
  writeFileSync(join(w.project, 'city.md'), 'Porto has 3 bridges.')
  await w.say(s.id, 'Name a city and say that it has 3 bridges.'); await w.idle(s.id)
  return { id: s.id, messageId: (await h()['sessions.messages']({ id: s.id })).at(-1)!.id }
}

describe('closed in the middle', () => {
  it('a rehearsal being read can be begun again, one being looked at can be ended again', async () => {
    w.light = never
    await h()['rehearse.begin']({ text: 'We open a shop.' })
    await w.restart()
    expect((await h()['rehearse.list']())[0]).toMatchObject({ state: 'ready', problem: expect.stringContaining('Begin it again') })

    w.light = async () => '{"points":[{"text":"We open a shop","quote":"We open a shop"}]}'
    await h()['rehearse.begin']({ text: 'We open a shop.' }); await w.service.rehearse.idle()
    const [r] = await h()['rehearse.list']()
    await h()['rehearse.said']({ id: r!.id, text: 'We open a shop.', seconds: 3 })
    w.light = never
    await h()['rehearse.end']({ id: r!.id })
    await w.restart()
    expect((await h()['rehearse.list']())[0]).toMatchObject({ state: 'speaks', said: 'We open a shop.', problem: expect.stringContaining('once more') })
    w.light = async () => '{"there":"yes","words":"we open a shop"}'
    await h()['rehearse.end']({ id: r!.id }); await w.service.rehearse.idle()
    expect((await h()['rehearse.list']())[0]).toMatchObject({ state: 'done' })
  })
  it('a check of an answer and a followed thing do not stay working', async () => {
    const c = await answered(), f = await h()['follow.add']({ botId: await bot(), title: 'The bridges' })
    await h()['follow.source.add']({ id: f.id, kind: 'chat', ref: c.id, role: 'asks' })
    w.light = never
    await h()['asked.check']({ sessionId: c.id, messageId: c.messageId, files: ['city.md'] })
    await h()['follow.look']({ id: f.id })
    await w.restart()
    const [check] = await h()['asked.list']({ sessionId: c.id })
    expect(check?.looking).toBeUndefined(); expect(check?.problem).toBeTruthy()
    expect((await h()['follow.list']({}))[0]).not.toHaveProperty('looking')
    expect((await h()['follow.list']({}))[0]!.sources).toHaveLength(1)
  })
  it('a talk to listen to is shown as stopped', async () => {
    const c = await answered()
    w.service.log.db.prepare('INSERT INTO listen VALUES (?, ?, ?)').run(c.id, c.messageId, JSON.stringify({ sessionId: c.id, messageId: c.messageId, state: 'writing' }))
    await w.restart()
    expect((await h()['listen.list']({ sessionId: c.id }))[0]!.state).toBe('stopped')
  })
})

describe('a model that answers nonsense or nothing', () => {
  for (const [what, says] of [['nonsense', 'I love bananas!! {{'], ['nothing', '']] as const) it(`${what}: every check, rehearsal and followed thing ends with words`, async () => {
    const c = await answered(), f = await h()['follow.add']({ botId: await bot(), title: 'The bridges' })
    await h()['follow.source.add']({ id: f.id, kind: 'chat', ref: c.id, role: 'asks' })
    w.light = async () => says
    await h()['asked.check']({ sessionId: c.id, messageId: c.messageId, files: ['city.md'] }); await w.service.asked.idle()
    await h()['follow.look']({ id: f.id }); await w.service.follows.idle()
    await h()['rehearse.begin']({ text: 'We open a shop.' }); await w.service.rehearse.idle()
    const [check] = await h()['asked.list']({ sessionId: c.id }), [kept] = await h()['follow.list']({}), [r] = await h()['rehearse.list']()
    expect(check!.looking).toBeUndefined(); expect(check!.problem).toBeTruthy()
    expect(kept!.looking).toBeUndefined()
    expect(r).toMatchObject({ state: 'ready', problem: expect.any(String) })
  })
})

describe('words made better', () => {
  it('end with a sentence when the model answers nothing, and can be stopped when it answers never', async () => {
    const heard: { done?: boolean; problem?: string }[] = []
    w.service.onPush((topic, data) => { if (topic === 'rewrite') heard.push(data as { done?: boolean }) })
    w.light = async () => ''
    await h()['rewrite.begin']({ text: 'helo wrold', way: 'better' }); await w.service.help.idle()
    expect(heard.at(-1)).toMatchObject({ done: true, problem: expect.any(String) })
    w.light = never
    const { id } = await h()['rewrite.begin']({ text: 'helo wrold', way: 'better' })
    await h()['rewrite.stop']({ id }); await w.service.help.idle()
    expect(heard.at(-1)).toMatchObject({ done: true })
  })
})

describe('a disk that is full', () => {
  it('loses nothing that was there and leaves nothing working', async () => {
    w.light = async () => '{"points":[{"text":"We open a shop","quote":"We open a shop"}]}'
    await h()['rehearse.begin']({ text: 'We open a shop.' }); await w.service.rehearse.idle()
    const [r] = await h()['rehearse.list']()
    await h()['rehearse.said']({ id: r!.id, text: 'We open a shop.', seconds: 3 })
    const note = await h()['notes.write']({ text: 'Keep me' })
    const db = w.service.log.db, real = db.prepare.bind(db)
    let full = false
    vi.spyOn(db, 'prepare').mockImplementation((sql: string) => { if (full && /^\s*(INSERT|UPDATE|DELETE)/i.test(sql)) throw new Error('database or disk is full'); return real(sql) })
    w.light = async () => { full = true; return '{"there":"yes","words":"we open a shop"}' }
    await h()['rehearse.end']({ id: r!.id }); await w.service.rehearse.idle()
    expect((await h()['rehearse.list']())[0]).toMatchObject({ state: 'speaks', said: 'We open a shop.' })
    full = false
    w.light = async () => 'DONE'
    const c = await answered()
    writeFileSync(join(w.project, 'city.md'), 'Porto has 3 bridges.')
    w.light = async () => '{"points":[]}'
    await h()['asked.check']({ sessionId: c.id, messageId: c.messageId, files: ['city.md'] }); full = true; await w.service.asked.idle()
    const [check] = await h()['asked.list']({ sessionId: c.id })
    expect(check!.looking).toBeUndefined(); expect(check!.problem).toContain('room')
    expect(() => h()['notes.write']({ text: 'More' })).toThrow('full')
    expect((await h()['notes.get']({ id: note.id })).text).toBe('Keep me')
  })
})
