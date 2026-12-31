import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Push, Settings } from '@app/shared'
import { LIGHT, world, type World } from '../mix/helpers.ts'

/** The window and the phone are two clients of one service: what one changes, the other hears, and nothing of either is lost. */
let w: World, heard: { topic: keyof Push; data: unknown }[][] = []
const h = (): World['service']['handlers'] => w.service.handlers
const last = <T extends keyof Push>(client: number, topic: T): Push[T] => heard[client]!.findLast((x) => x.topic === topic)!.data as Push[T]
beforeEach(async () => {
  w = await world()
  heard = [[], []]
  for (const list of heard) w.service.onPush((topic, data) => { list.push({ topic, data: structuredClone(data) }) })
})
afterEach(async () => { await w.close() })

describe('two at once', () => {
  it('keeps what both did to one chat, and both hear of it', async () => {
    const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })
    await Promise.all([h()['sessions.update']({ id: s.id, title: 'From the window' }), h()['sessions.mark']({ id: s.id, pinned: true })])
    await h()['sessions.mark']({ id: s.id, labels: ['From the phone'] })
    const [now] = await h()['sessions.list']()
    expect(now).toMatchObject({ title: 'From the window', pinned: true, labels: ['From the phone'] })
    for (const c of [0, 1]) expect(heard[c]!.some((x) => x.topic === 'sessions' || x.topic === 'event')).toBe(true)
  })

  it('keeps two changes of different things of one bot and of the settings', async () => {
    await h()['bots.add']({ name: 'Sable', line: 'Helps' } as never)
    const made = await h()['bots.list']()
    const bot = made.find((b) => b.name === 'Sable')!
    await Promise.all([h()['bots.change']({ id: bot.id, line: 'Said on the phone' }), h()['bots.change']({ id: bot.id, name: 'Sable the second' })])
    for (const c of [0, 1]) expect(last(c, 'bots').find((b) => b.id === bot.id)).toMatchObject({ name: 'Sable the second', line: 'Said on the phone' })
    const before = await h()['settings.get']()
    await Promise.all([h()['settings.set']({ web: !before.web }), h()['settings.set']({ level: 'vibe' })])
    for (const c of [0, 1]) expect(last(c, 'settings') as Settings).toMatchObject({ web: !before.web, level: 'vibe' })
  })

  it('writes over no note that the other changed, and says so', async () => {
    const note = await h()['notes.write']({ text: 'Bring bread' })
    const mark = (await h()['notes.get']({ id: note.id })).mark
    await h()['notes.write']({ id: note.id, text: 'Bring bread and milk', mark })
    expect(() => h()['notes.write']({ id: note.id, text: 'Bring cake', mark })).toThrow()
    expect((await h()['notes.get']({ id: note.id })).text).toBe('Bring bread and milk')
    for (const c of [0, 1]) expect(heard[c]!.some((x) => x.topic === 'notes')).toBe(true)
  })

  it('looks at one rehearsal once, though both end it', async () => {
    let asked = 0
    w.light = async (s) => { asked++; return s.turns[0]!.content.startsWith('You find what a speaker') ? '{"points":[{"text":"We open a shop","quote":"We open a shop"}]}' : '{"there":"yes","words":"we open a shop"}' }
    await h()['rehearse.begin']({ text: 'We open a shop.' })
    await w.service.rehearse.idle()
    const [r] = await h()['rehearse.list']()
    await h()['rehearse.said']({ id: r!.id, text: 'Well, we open', seconds: 2 })
    await h()['rehearse.said']({ id: r!.id, text: 'a shop.', seconds: 4 })
    const before = asked
    await Promise.all([h()['rehearse.end']({ id: r!.id }), h()['rehearse.end']({ id: r!.id })])
    await w.service.rehearse.idle()
    expect(asked - before).toBe(2) // one point, and the questions once
    for (const c of [0, 1]) expect(last(c, 'rehearse')).toMatchObject({ state: 'done', said: 'Well, we open a shop.', end: { missing: [] } })
  })
})
