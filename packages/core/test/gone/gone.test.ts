import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LIGHT, world, type World } from '../mix/helpers.ts'

/** Deleting takes everything with it, also what other parts of the app kept from it. */
let w: World
const h = (): World['service']['handlers'] => w.service.handlers
const rows = (table: string): string => JSON.stringify(w.service.log.db.prepare(`SELECT * FROM ${table}`).all())
beforeEach(async () => { w = await world(); w.light = async () => 'DONE' })
afterEach(async () => { await w.close() })

/** A chat with a file, and in it a secret word that must be nowhere afterwards. */
async function chat(): Promise<{ id: string; file: string }> {
  const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })
  const file = await w.attach(s.id, 'offer.txt', 'The Zanzibar offer costs 90 euros.')
  await h()['chat.send']({ sessionId: s.id, text: 'Read the Zanzibar offer.', files: [file.id] }); await w.idle(s.id)
  return { id: s.id, file: file.id }
}

describe('a deleted chat', () => {
  it('leaves nothing in what is followed', async () => {
    const c = await chat(), bot = (await h()['bots.list']())[0]!.id
    const f = await h()['follow.add']({ botId: bot, title: 'The offer' })
    await h()['follow.source.add']({ id: f.id, kind: 'chat', ref: c.id, role: 'asks' })
    await w.service.follows.idle?.()
    await h()['sessions.delete']({ id: c.id })
    expect(JSON.stringify(await h()['follow.list']({}))).not.toContain('Zanzibar')
  })
  it('leaves nothing in the checks, in what the AI did, in the news and in the talks to listen to', async () => {
    const c = await chat(), db = w.service.log.db, at = new Date().toISOString()
    db.prepare('INSERT INTO asked VALUES (?, ?, ?, ?)').run('a', c.id, 'm', JSON.stringify({ id: 'a', sessionId: c.id, points: [{ text: 'Zanzibar' }] }))
    db.prepare('INSERT INTO did VALUES (?, ?, ?, ?)').run('d', c.id, at, JSON.stringify({ id: 'd', sessionId: c.id, kind: 'command', at, text: 'Zanzibar' }))
    db.prepare('INSERT INTO listen VALUES (?, ?, ?)').run(c.id, 'm', JSON.stringify({ sessionId: c.id, messageId: 'm', state: 'done', chapters: [{ text: 'Zanzibar' }] }))
    w.service.news.add({ kind: 'bot', title: 'Done', says: 'Zanzibar is read', go: { to: 'chat', id: c.id } })
    await h()['sessions.delete']({ id: c.id })
    for (const table of ['asked', 'did', 'listen', 'news']) expect(rows(table), table).not.toContain('Zanzibar')
  })
  it('leaves nothing in a rehearsal made from its files', async () => {
    const c = await chat()
    w.light = async () => '{"points":[{"text":"The Zanzibar offer","quote":"The Zanzibar offer costs 90 euros."}]}'
    await h()['rehearse.begin']({ files: [`chat:${c.file}`], sessionId: c.id }); await w.service.rehearse.idle()
    expect(rows('rehearse')).toContain('Zanzibar')
    await h()['sessions.delete']({ id: c.id })
    expect(await h()['rehearse.list']()).toEqual([])
  })
  it('leaves nothing in what is found later, and in what another chat had found in it', async () => {
    const c = await chat(), other = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })
    w.light = async (s) => (s.results.length ? 'Found it [1].' : [['look_in_mine', { words: ['Zanzibar'] }]])
    await w.say(other.id, 'What did the offer cost?'); await w.idle(other.id)
    const found = (): string => JSON.stringify(w.service.log.ofSession(other.id).filter((e) => e.type === 'tool.done'))
    expect(found()).toContain('Zanzibar offer')
    await h()['sessions.delete']({ id: c.id })
    expect(found()).not.toContain('Zanzibar'); expect(found()).not.toContain(c.id)
    expect(await h()['mine.find']({ words: 'Zanzibar', kinds: ['file'] })).toEqual([])
  })
})

describe('what else is deleted', () => {
  it('a bot takes its followed things and its news along', async () => {
    await h()['bots.add']({ name: 'Sable', line: 'Helps' } as never)
    const bot = (await h()['bots.list']()).find((b) => b.name === 'Sable')!.id
    await h()['follow.add']({ botId: bot, title: 'Zanzibar' })
    w.service.news.add({ kind: 'bot', title: 'Sable', says: 'Zanzibar', go: { to: 'bot', id: bot } })
    await h()['bots.remove']({ id: bot })
    expect(await h()['follow.list']({})).toEqual([])
    expect(await h()['news.list']({})).toEqual([])
  })
  it('a note and a sentence of the memory are not found any more', async () => {
    const note = await h()['notes.write']({ text: 'Zanzibar costs 90' })
    await h()['memory.add']({ text: 'I like Zanzibar.' })
    await h()['notes.remove']({ id: note.id })
    await h()['memory.forget']({ ids: (await h()['memory.list']()).map((f) => f.id) })
    expect(await h()['mine.find']({ words: 'Zanzibar' })).toEqual([])
  })
})
