import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Download, NewsItem, Push, QuietTime, Session } from '@app/shared'
import { News } from '../../src/news/news.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

const run = (more: object = {}): Push['schedule.news']['run'] => ({ at: '2026-12-29T09:00:00.000Z', state: 'done', ...more } as Push['schedule.news']['run'])
const file = (id: string): Download => ({ id, label: 'A model', kind: 'model', state: 'done', bytes: 1, totalBytes: 1, bytesPerSecond: 0 })

describe('what is kept and told', () => {
  let news: News, now: Date, told: NewsItem[], saved: QuietTime | null, db: DatabaseSync
  const later = (minutes: number): string => new Date(now.getTime() + minutes * 60_000).toISOString()
  const make = (): News => new News({
    db, now: () => now, onChange: (x) => told.push(...x), onQuiet: () => {}, keep: { read: () => saved, write: (q) => { saved = q } },
    session: (id) => ({ id, title: 'A chat', state: 'idle' }) as Session, botName: () => 'Dawn', answer: () => 'The **answer**.',
    schedule: (id) => (id === 'remind' ? { remind: true } : { botId: 'b' }), events: async () => [{ title: 'Meeting', at: later(-10), until: later(20), from: 'Work' }],
  })
  beforeEach(() => { db = new DatabaseSync(':memory:'); now = new Date(2026, 11, 29, 10); told = []; saved = null; news = make() })
  afterEach(() => { news.close() })

  it('says nothing of the program that comes along, and forgets the word about a model once it answers', () => {
    news.onDownload({ ...file('e'), kind: 'engine' }); expect(news.list()).toEqual([])
    news.onDownload({ ...file('e'), kind: 'engine', state: 'failed', error: 'The disk is full.' }); expect(news.list()).toMatchObject([{ says: 'The download stopped: The disk is full.' }])
    news.onDownload({ ...file('a'), label: 'Small' }); news.onDownload({ ...file('b'), label: 'Other' }); news.onAnswer('Small')
    expect(news.list().map((x) => [x.title, x.seen])).toEqual([['Other', false], ['Small', true], [expect.any(String), false]])
  })
  it('keeps each thing once, and throws away what is old or too much', () => {
    news.onDownload(file('a')); news.onDownload(file('a'))
    expect(news.list()).toMatchObject([{ kind: 'download', seen: false, go: { to: 'models' } }])
    news.onDownload({ ...file('a'), state: 'running' }); news.onDownload(file('a'))
    expect(news.list()).toHaveLength(2)
    news.seen('all'); expect(news.list().every((x) => x.seen)).toBe(true)
    now = new Date(2027, 1, 5); expect(news.list()).toEqual([])
    for (let n = 0; n < 310; n++) news.onDownload(file(`d${n}`))
    expect(news.list(undefined, 999)).toHaveLength(300)
  })
  it('tells a job that wrote, not one whose words were told already', () => {
    news.onJob({ id: 's', title: 'Morning', run: run({ sessionId: 'c' }) })
    news.onJob({ id: 's', title: 'Morning', run: run({ sessionId: 'c', told: ['Hello'], at: '2026-12-29T09:30:00.000Z' }) })
    expect(news.list()).toMatchObject([{ kind: 'bot', title: 'Dawn', says: 'The answer.', go: { to: 'chat', id: 'c' } }])
    news.open('c'); expect(news.list()[0]!.seen).toBe(true)
  })
  it('takes no appointment of tomorrow for one of today', async () => {
    news.close(); news = new News({
      db, now: () => now, onChange: () => {}, onQuiet: () => {}, keep: { read: () => null, write: () => {} }, session: () => null as unknown as Session, botName: () => '', answer: () => '', schedule: () => null as never,
      // Tuesday today, the appointment on Thursday: by the names of the days alone it would come first.
      events: async () => [{ title: 'Later', at: new Date(2026, 11, 31, 9).toISOString(), from: 'Work' }],
    })
    await expect(news.setQuiet('appointment')).rejects.toThrow('no appointment left today')
  })
  it('holds news while it is quiet, lets reminders through, and says at the end what came', async () => {
    await news.setQuiet('appointment')
    expect(saved!.until).toBe(later(20)); expect(news.holds('bot')).toBe(true); expect(news.holds('reminder')).toBe(false)
    news.onJob({ id: 's', title: 'Morning', says: 'Good morning', run: run() })
    news.onJob({ id: 'remind', title: 'Water', says: 'Drink water', run: run() })
    news.onDownload(file('a')); news.onDownload(file('b'))
    expect(news.list().map((x) => !!x.held)).toEqual([true, true, false, true])
    // It is still quiet after a restart.
    news.close(); news = make(); expect(news.quiet().until).toBe(later(20))
    now = new Date(now.getTime() + 21 * 60_000); news.tick(); news.tick()
    expect(news.quiet().until).toBeNull()
    expect(news.list()[0]).toMatchObject({ kind: 'quiet', says: '3 things came: Dawn wrote, 2 downloads have news.' })
    expect(news.list().filter((x) => x.kind === 'quiet')).toHaveLength(1)
  })
  it('refuses a quiet time that has passed', async () => {
    await expect(news.setQuiet(later(-1))).rejects.toThrow('later than now')
  })
})

describe('in the app', () => {
  let w: World
  beforeEach(async () => { w = await world() })
  afterEach(async () => { await w.close() })
  const h = (): World['service']['handlers'] => w.service.handlers

  it('notes a chat that waits, and takes it back once it was answered', async () => {
    const pushed: NewsItem[] = []
    w.service.onPush((topic, data) => { if (topic === 'news') pushed.push(...(data as NewsItem[])) })
    w.light = async (s) => (s.results.length ? 'Fine.' : [['ask_user', { questions: [{ question: 'Which one?', options: [{ label: 'A' }, { label: 'B' }] }] }]])
    const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })
    await h()['chat.send']({ sessionId: s.id, text: 'Choose' })
    await w.until(() => pushed.length > 0)
    const [item] = await h()['news.list']({})
    expect(item).toMatchObject({ kind: 'asks', go: { to: 'chat', id: s.id }, seen: false })
    await h()['chat.stop']({ sessionId: s.id }); await w.idle(s.id)
    expect((await h()['news.list']({}))[0]).toMatchObject({ gone: true })
    expect(pushed.at(-1)!.gone).toBe(true)
    await h()['sessions.delete']({ id: s.id })
    expect(await h()['news.list']({})).toEqual([])
  })
})
