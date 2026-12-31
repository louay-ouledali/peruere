import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LIGHT, world, type Seen, type World } from '../mix/helpers.ts'

let w: World
const h = (): World['service']['handlers'] => w.service.handlers
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })

/** The page is opened as the window does it, and saves as its script would. */
const opened = async (id: string): Promise<(all: Record<string, unknown>) => Promise<void>> => {
  const { url } = await h()['kept.open']({ id })
  const page = await (await fetch(url)).text()
  expect(page).toContain('window.app=')
  return async (all) => { expect((await fetch(`${url}/keep`, { method: 'POST', body: JSON.stringify(Object.fromEntries(Object.entries(all).map(([k, v]) => [k, JSON.stringify(v)]))) })).status).toBe(204) }
}

describe('a kept program that remembers', () => {
  it('keeps nothing of what stood there before when it is emptied or the chat goes', () => {
    const { kept, log } = w.service, one = kept.bring('Hours', '<p>x</p>', { a: 'OLDWORD' }), two = kept.bring('Money', '<p>y</p>', { b: 'OTHERWORD' }), rows = (): string => JSON.stringify(log.db.prepare('SELECT * FROM kept_writes').all())
    kept.write('s1', 'c1', one.id, 'a', '1'); kept.write('s1', 'c2', two.id, 'b', '2'); kept.write('s2', 'c3', two.id, 'b', '3')
    expect(rows()).toContain('OLDWORD'); expect(kept.writes('s2').map((x) => x.write)).toEqual(['s2:c3']); expect(kept.writes()).toHaveLength(3)
    kept.clear(one.id); expect(rows()).not.toContain('OLDWORD'); expect(kept.writes()).toHaveLength(2)
    kept.forget('s1'); expect(rows()).not.toContain('OTHERWORD'); expect(kept.writes().map((x) => x.write)).toEqual(['s2:c3'])
    kept.writeBack('s2:c3'); expect(kept.data(two.id)).toEqual({ b: '2' })
  })
  it('is read by a bot, written to with a way back, and keeps that while its page is open', async () => {
    const app = w.service.kept.bring('Hours of sport', '<!doctype html><title>Hours of sport</title>', {})
    const save = await opened(app.id)
    await save({ monday: 1, wednesday: 2, friday: 1.5 })
    expect((await h()['kept.data']({ id: app.id })).text).toContain('wednesday: 2')

    const results: string[] = []
    w.light = async (s: Seen) => {
      results.push(...s.results)
      if (!s.results.length && s.turns.at(-1)!.content.includes('How much')) return [['kept_apps', { name: 'hours of sport' }]]
      if (!s.results.length && s.turns.at(-1)!.content.includes('Add')) return [['kept_write', { name: 'Hours of sport', key: 'saturday', value: '3' }]]
      return 'Done.'
    }
    const session = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })
    await w.say(session.id, 'How much sport did I do this week?'); await w.idle(session.id)
    expect(results.join()).toContain('friday: 1.5')
    await w.say(session.id, 'Add saturday, 3 hours.'); await w.idle(session.id)
    // The page that is still open saves something else and takes nothing back.
    await save({ monday: 1, wednesday: 2, friday: 1.5, sunday: 1 })
    expect((await h()['kept.data']({ id: app.id })).text).toContain('saturday: 3')

    const did = (await h()['did.list']({})).find((d) => d.kind === 'program')!
    expect(did).toMatchObject({ text: 'Wrote "saturday" into Hours of sport', back: 'can' })
    await h()['did.back']({ id: did.id })
    const { text } = await h()['kept.data']({ id: app.id })
    expect(text).not.toContain('saturday'); expect(text).toContain('sunday')
    await h()['kept.clear']({ id: app.id })
    expect((await h()['kept.data']({ id: app.id })).text).toBe('')
  })
})
