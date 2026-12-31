import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { NOTE_LIMITS } from '@app/shared'
import type { Answer, Turn } from '../../src/engine/engine.ts'
import { headOf, Notes } from '../../src/notes/notes.ts'

const stats = { readTokens: 1, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
const said = (text: string, cut = false): Answer => ({ text, thinking: '', calls: [], cut, stats })
const BY = { modelId: 'm1', name: 'Small' }
describe('notes', () => {
  let db: DatabaseSync, n: Notes, clock: number, answer: (turns: Turn[], signal: AbortSignal) => Promise<Answer>, news: { id: string; letters?: number; why?: string }[]
  beforeEach(() => {
    db = new DatabaseSync(':memory:'); clock = Date.parse('2026-12-29T09:00:00Z'); news = []; answer = async () => said('nothing')
    n = new Notes({ db, onChange: () => {}, onHelp: (x) => { news.push(x) }, title: (id) => (id === 'chat' ? 'A chat' : null), here: (id) => id === 'm1', now: () => clock, ask: async (_, turns, _l, signal) => answer(turns, signal) })
  })
  afterEach(() => { n.close(); db.close() })
  const later = (minutes: number): void => { clock += minutes * 60_000 }
  /** Until the end is told. */
  const helped = async (id: string, ask: string, gives: string, part?: { from: number; to: number }): Promise<string | undefined> => {
    answer = async () => said(gives); news = []
    n.help({ id, mark: n.get(id).mark, ask, ...(part ? { part } : {}) }, BY)
    await expect.poll(() => news.some((x) => x.letters === undefined)).toBe(true)
    return news.find((x) => x.letters === undefined)!.why
  }

  it('has its first line as its name', () => {
    expect(headOf('\n\n# **Shopping**\n- [ ] milk\n- bread')).toEqual({ title: 'Shopping', start: 'milk bread' }); expect(headOf('  ')).toEqual({ title: '', start: '' })
    const a = n.write({ text: 'First' }); later(1); const b = n.write({ text: 'Second' })
    expect(n.list().map((x) => x.title)).toEqual(['Second', 'First']); n.pin(a.id, true); expect(n.list().map((x) => x.id)).toEqual([a.id, b.id])
    expect(() => n.write({ text: ' \n' })).toThrow('Write something'); expect(() => n.write({ text: 'x'.repeat(NOTE_LIMITS.letters + 1) })).toThrow('too long')
  })
  it('never writes over what was written elsewhere', () => {
    const a = n.write({ text: 'one' }), b = n.write({ id: a.id, text: 'two', mark: a.mark })
    expect(() => n.write({ id: a.id, text: 'three', mark: a.mark })).toThrow('changed somewhere else'); expect(n.get(a.id).text).toBe('two'); expect(b.mark).not.toBe(a.mark)
  })
  it('keeps the state before every ten minutes, and goes back to it', () => {
    let a = n.write({ text: 'v0' })
    for (const [i, wait] of [1, 11, 1, 11].entries()) { later(wait); a = n.write({ id: a.id, text: `v${i + 1}`, mark: a.mark }) }
    const past = n.past(a.id); expect(past.map((p) => p.start)).toEqual(['v3', 'v1'])
    const back = n.restore(a.id, past[1]!.n, a.mark); expect(back.text).toBe('v1'); expect(n.past(a.id)[0]).toMatchObject({ why: 'back', start: 'v4' })
    const other = n.write({ text: 'other' }); expect(() => n.old(other.id, past[0]!.n)).toThrow('no longer there')
  })
  it('keeps no more earlier states than it says', () => {
    let a = n.write({ text: 'v0' })
    for (let i = 1; i < 60; i++) { later(11); a = n.write({ id: a.id, text: `v${i}`, mark: a.mark }) }
    expect(n.past(a.id)).toHaveLength(NOTE_LIMITS.past); expect(n.past(a.id)[0]!.start).toBe('v58')
  })
  it('deletes everything of it, and brings it back for a while', () => {
    let a = n.write({ text: 'secret' }); later(11); a = n.write({ id: a.id, text: 'more', mark: a.mark }); n.remove(a.id)
    expect(db.prepare('SELECT count(*) AS n FROM note_past').get()).toEqual({ n: 0 }); expect(n.list()).toEqual([]); expect(() => n.get(a.id)).toThrow('no longer there')
    expect(n.back(a.id).text).toBe('more'); expect(n.past(a.id).map((p) => p.start)).toEqual(['secret']); expect(() => n.back(a.id)).toThrow('any more')
  })
  it('finds words, wherever they stand', () => {
    const a = n.write({ text: '# Trip\nThe café is at the station\nTrain at nine' }); n.write({ text: 'Nothing here' })
    expect(n.find('CAFE station')).toMatchObject([{ id: a.id, title: 'Trip', line: 2 }]); expect(n.find('café nine')).toHaveLength(1); expect(n.find('café bus')).toEqual([])
  })
  it('keeps an answer, also at the end of a note', () => {
    const a = n.keep('chat', '\nFrom the AI\n'); expect(a).toMatchObject({ text: 'From the AI', from: { sessionId: 'chat', title: 'A chat' } }); expect(n.keep('chat', 'And more', a.id).text).toBe('From the AI\n\nAnd more\n'); expect(n.keep('gone', 'x').from).toBeUndefined()
  })

  it('offers a change, and nothing changes until it is taken', async () => {
    const a = n.write({ text: 'one\ntwo\nthree\nfour' }); expect(await helped(a.id, 'Numbers', '1\ntwo\nthree\n4')).toBeUndefined()
    const o = n.get(a.id); expect(o.text).toBe(a.text); expect(o.offered).toMatchObject({ ask: 'Numbers', name: 'Small', pieces: [{ line: 1, was: ['one'], now: ['1'] }, { line: 4, was: ['four'], now: ['4'] }] }); expect(n.list()[0]!.offer).toBe(true)
    const one = n.take(a.id, o.offered!.pieces[1]!.id); expect(one.text).toBe('one\ntwo\nthree\n4'); expect(one.offered!.pieces).toHaveLength(1); expect(n.past(a.id)[0]).toMatchObject({ why: 'offer' })
    const none = n.leave(a.id, one.offered!.pieces[0]!.id); expect(none.text).toBe('one\ntwo\nthree\n4'); expect(none.offered).toBeUndefined(); expect(() => n.take(a.id)).toThrow('no longer there')
  })
  it('puts an offer onto what the user wrote meanwhile', async () => {
    const a = n.write({ text: 'one\ntwo\nthree\nfour' }); await helped(a.id, 'Numbers', '1\ntwo\nthree\n4')
    const b = n.write({ id: a.id, text: 'zero\none\ntwo\nthree\nFOUR!', mark: a.mark }); expect(b.offered!.pieces).toMatchObject([{ line: 2 }, { line: 5, clash: true }])
    expect(() => n.take(a.id, b.offered!.pieces[1]!.id)).toThrow('yourself meanwhile')
    const c = n.take(a.id); expect(c.text).toBe('zero\n1\ntwo\nthree\nFOUR!'); expect(c.offered!.pieces).toHaveLength(1); expect(n.leave(a.id).offered).toBeUndefined(); expect(n.get(a.id).text).toBe('zero\n1\ntwo\nthree\nFOUR!')
  })
  it('changes only the marked part, and puts new words in one place', async () => {
    const a = n.write({ text: 'Keep.\nlong part here\nKeep too.' }); await helped(a.id, 'Shorter', 'short', { from: 6, to: 20 }); expect(n.take(a.id).text).toBe('Keep.\nshort\nKeep too.')
    const b = n.write({ text: 'A\n\nB' }); await helped(b.id, 'A line between', 'new\n', { from: 2, to: 2 }); expect(n.take(b.id).text).toBe('A\nnew\nB')
  })
  it('makes no offer out of half a text, nothing new, or a stop', async () => {
    const a = n.write({ text: 'one\ntwo' }); expect(await helped(a.id, 'x', 'one\ntwo')).toContain('nothing to change')
    answer = async () => said('one', true); news = []; n.help({ id: a.id, mark: a.mark, ask: 'x' }, BY); await expect.poll(() => news.at(-1)?.why).toContain('too long')
    let seen: AbortSignal | undefined; answer = (_, signal) => { seen = signal; return new Promise((_ok, no) => { signal.addEventListener('abort', () => no(new Error('stopped'))) }) }
    news = []; n.help({ id: a.id, mark: a.mark, ask: 'x' }, BY); expect(n.get(a.id).working).toBe(true); const b = n.write({ text: 'b' })
    expect(() => n.help({ id: a.id, mark: a.mark, ask: 'x' }, BY)).toThrow('already'); expect(() => n.help({ id: b.id, mark: b.mark, ask: 'x' }, BY)).toThrow('another note')
    n.stop(a.id); expect(seen!.aborted).toBe(true); expect(news.at(-1)).toEqual({ id: a.id }); expect(n.get(a.id)).not.toHaveProperty('offered'); expect(n.get(a.id).working).toBeUndefined()
  })
  it('asks for nothing with an old text, or a part that is not there', () => {
    const a = n.write({ text: 'one' }); expect(() => n.help({ id: a.id, mark: '0'.repeat(32), ask: 'x' }, BY)).toThrow('somewhere else'); expect(() => n.help({ id: a.id, mark: a.mark, ask: 'x', part: { from: 2, to: 9 } }, BY)).toThrow('somewhere else')
  })
})
