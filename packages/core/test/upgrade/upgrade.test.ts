import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { world, type World } from '../mix/helpers.ts'

/**
 * `old` holds data that the app of 29 December (181ad51) wrote itself, with made-up things in it: two chats with a file,
 * a bot, a memory, a note, a job, a kept program, a collection, a phone and two settings.
 */
let w: World, folder: string
const h = (): World['service']['handlers'] => w.service.handlers
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'upgrade-'))
  cpSync(join(import.meta.dirname, 'old'), folder, { recursive: true })
  w = await world({ folder })
})
afterEach(async () => { await w.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

const everything = async (): Promise<unknown> => ({
  sessions: (await h()['sessions.list']()).map((s) => ({ title: s.title, kind: s.kind, pinned: !!s.pinned, labels: s.labels ?? [] })).sort((a, b) => a.title.localeCompare(b.title)),
  bots: (await h()['bots.list']()).map((b) => b.name),
  memory: (await h()['memory.list']()).map((f) => f.text),
  notes: (await h()['notes.list']()).map((n) => [n.title, !!n.pinned]),
  jobs: (await h()['schedules.list']()).map((s) => s.title),
  kept: (await h()['kept.list']()).map((k) => k.name),
  collections: (await h()['collections.list']()).map((c) => c.name),
  phones: w.service.phones.status().phones.map((p) => p.name),
})

describe('data of the earlier app', () => {
  it('opens with nothing lost, and the new things begin empty', async () => {
    expect(await everything()).toEqual({
      sessions: [{ title: 'The site', kind: 'work', pinned: false, labels: [] }, { title: 'The trip', kind: 'chat', pinned: true, labels: ['Travel'] }],
      bots: expect.arrayContaining(['Sable']), memory: ['I drink my coffee black.'], notes: [['Packing list', true]], jobs: ['News at eight'],
      kept: ['Hours of sport'], collections: ['Recipes'], phones: ['Pixel'],
    })
    const trip = (await h()['sessions.list']()).find((s) => s.title === 'The trip')!
    const messages = await h()['sessions.messages']({ id: trip.id })
    expect(messages.map((m) => m.text)).toContain('Book the Miradouro.')
    expect(messages.flatMap((m) => m.files ?? []).map((f) => f.name)).toEqual(['offer.txt'])
    expect((await h()['sessions.search']({ text: 'Lisbon' })).length).toBe(1)
    expect((await h()['mine.find']({ words: 'Miradouro' })).map((x) => x.kind)).toContain('file')
    expect((await h()['settings.get']())).toMatchObject({ level: 'vibe', web: false })
    const app = (await h()['kept.list']())[0]!
    expect((await h()['kept.data']({ id: app.id })).text).toBe('monday: 1')
    expect(await h()['follow.list']({})).toEqual([]); expect(await h()['news.list']({})).toEqual([]); expect(await h()['rehearse.list']()).toEqual([])
    expect(await h()['listen.list']({ sessionId: trip.id })).toEqual([]); expect(await h()['asked.list']({ sessionId: trip.id })).toEqual([])
    expect((await h()['quiet.get']()).until).toBeNull()
  })
  it('is the same after it was closed and opened again', async () => {
    const first = await everything(), did = await h()['did.list']({})
    await w.restart()
    expect(await everything()).toEqual(first); expect(await h()['did.list']({})).toEqual(did)
    expect(await h()['news.list']({})).toEqual([])
  })
})
