import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { counted, GLANCE, nextOf } from '../../src/connect/glance.ts'
import { rig, type Rig } from './rig.ts'

const KEY = 'key-1234567890abcdef', AT = 'https://own.example', NOW = new Date(2026, 11, 29, 10, 0).getTime()
const on = (day: number, hour: number, title: string, allDay = false) => ({ title, at: new Date(2026, 11, day, hour).toISOString(), from: '', ...(allDay ? { allDay } : {}) })
let r: Rig
beforeEach(async () => { r = await rig([AT]) })
afterEach(() => r.close())

describe('one line about what is new', () => {
  it('counts, and says nothing about nothing', () => {
    expect([counted(3, (n) => `${n} unread`), counted(21, (n) => `${n} to do`, 20), counted(0, (n) => n), counted(Number.NaN, (n) => n)]).toEqual(['3 unread', 'More than 20 to do', null, null])
  })
  it('names the next appointment and when it is', () => {
    expect(nextOf([on(29, 15, 'Dentist'), on(29, 9, 'Gone already')], NOW)).toBe('Next: Dentist, 15:00')
    expect(nextOf([on(30, 8, 'Train')], NOW)).toBe('Next: Train, tomorrow 08:00')
    expect(nextOf([{ ...on(31, 0, 'Holiday', true) }], NOW)).toBe('Next: Holiday, Thursday')
    expect(nextOf([on(29, 0, 'Birthday', true)], NOW)).toBe('Next: Birthday, today')
    expect(nextOf([on(29, 15, `A\nB${'x'.repeat(100)}`)], NOW)).toBe(`Next: A B${'x'.repeat(57)}, 15:00`)
    expect(nextOf([], NOW)).toBeNull()
  })
  it('asks each service that is on once, keeps the answer, and leaves out what fails', async () => {
    let gone = false
    r.answer = (a) => (a.path.startsWith('/v1/') ? { body: { total: 7, entries: [{ id: 1, title: 'SECRET TITLE', feed: {} }] } } : gone ? { status: 500 } : { body: [{ id: 1, title: 'SECRET TASK' }] })
    expect(await r.all.glance()).toEqual([])
    await r.all.key('miniflux', KEY, AT); await r.all.key('gitlab', KEY, AT)
    gone = true
    expect(await r.all.glance()).toEqual([{ id: 'miniflux', text: '7 unread entries' }])
    const asked = r.asked.length
    gone = false
    // What failed is asked again, what answered is not.
    const now = await r.all.glance()
    expect(now).toContainEqual({ id: 'gitlab', text: '1 to do' }); expect(now).toContainEqual({ id: 'miniflux', text: '7 unread entries' })
    expect(r.asked.slice(asked).map((a) => a.path)).toEqual(['/api/v4/todos'])
    expect(JSON.stringify(now)).not.toContain('SECRET')
    await r.all.leave('miniflux'); expect((await r.all.glance()).map((x) => x.id)).toEqual(['gitlab'])
  })
  it('does not wait for one that says nothing', async () => {
    await (async () => { r.answer = () => ({ body: [] }); await r.all.key('gitlab', KEY, AT) })()
    r.answer = () => ({ silent: true })
    const from = Date.now()
    expect(await r.all.glance([{ id: 'other', ask: async () => 'here' }])).toEqual([{ id: 'other', text: 'here' }])
    expect(Date.now() - from).toBeLessThan((GLANCE.seconds + 3) * 1_000)
  }, 20_000)
  it('asks every kind with its one small read', async () => {
    r.answer = (a) => ({ body: a.path.includes('wallabag') || a.path.startsWith('/api/entries') ? { total: 5 } : a.path.startsWith('/api/documents') ? { count: 4, results: [] } : a.path.startsWith('/api/v1/tasks') ? [{ id: 1 }, { id: 2 }] : a.path.endsWith('/notifications') ? [{}, {}, {}] : a.path === '/api/v1/projects' ? [] : a.path.startsWith('/api/v1/user') ? [] : [] })
    for (const id of ['paperless', 'vikunja', 'forgejo'] as const) await r.all.key(id, KEY, AT)
    const got = await r.all.glance()
    expect(got).toContainEqual({ id: 'paperless', text: '4 waiting in the inbox' })
    expect(got).toContainEqual({ id: 'vikunja', text: '2 due today' })
    expect(got).toContainEqual({ id: 'forgejo', text: '3 notifications' })
    expect(r.asked.find((a) => a.query.has('filter'))!.query.get('filter')).toContain('done = false')
  })
})
