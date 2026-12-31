import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { STRONG, LIGHT, world, type World } from '../mix/helpers.ts'

describe('notes in the app', () => {
  let w: World
  beforeEach(async () => { w = await world() })
  afterEach(async () => { await w.close() })
  const done = async (id: string): Promise<void> => { await expect.poll(async () => (await w.service.handlers['notes.get']({ id })).offered !== undefined, { timeout: 5_000 }).toBe(true) }

  it('keeps an answer, asks a model for a change without tools, and stays after a restart', async () => {
    const s = await w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT }); w.light = async () => 'Buy milk.'; await w.say(s.id, 'What do I need?')
    const m = w.service.sessions.messages(s.id).at(-1)!, a = await w.service.handlers['notes.from']({ sessionId: s.id, messageId: m.id }); expect(a).toMatchObject({ text: 'Buy milk.', from: { sessionId: s.id } })
    w.lightSeen.length = 0; w.light = async () => 'Buy milk and bread.'
    await w.service.handlers['notes.help']({ id: a.id, mark: a.mark, ask: 'Add bread', modelId: LIGHT }); await done(a.id)
    expect(w.lightSeen[0]!.extras.tools ?? []).toEqual([]); expect(w.lightSeen[0]!.turns.at(-1)!.content).toContain('Add bread')
    await w.restart(); const now = await w.service.handlers['notes.take']({ id: a.id }); expect(now.text).toBe('Buy milk and bread.')
    // Nothing of it stands in a chat.
    expect(w.service.sessions.messages(s.id)).toHaveLength(2)
  })
  it('says who runs elsewhere, and sends them no keys', async () => {
    const all = await w.service.handlers['notes.models'](); expect(all.find((m) => m.modelId === STRONG)).toMatchObject({ away: true }); expect(all.find((m) => m.modelId === LIGHT)!.away).toBeUndefined()
    const key = 'ghp_' + 'a1B2'.repeat(9), a = await w.service.handlers['notes.write']({ text: `My key is ${key}` }); w.strong = () => 'My key is safe'
    await w.service.handlers['notes.help']({ id: a.id, mark: a.mark, ask: 'Shorter', modelId: STRONG }); await done(a.id); expect(w.sent()).toContain('My key is'); expect(w.sent()).not.toContain(key)
    expect(() => w.service.handlers['notes.help']({ id: a.id, mark: a.mark, ask: 'x', modelId: 'gone' })).toThrow('no longer there')
  })
  it('goes into a chat as a file, but not into or out of one that is not kept', async () => {
    const h = w.service.handlers, a = await h['notes.write']({ text: '# Plan: "A/B"\nwords' }), s = await h['sessions.create']({ kind: 'chat', modelId: LIGHT }), f = await h['notes.file']({ id: a.id, sessionId: s.id })
    expect(f.name).toMatch(/^Plan A B\.md$/); expect(w.service.files.data(f.id).toString()).toBe(a.text)
    const loose = await h['sessions.create']({ kind: 'chat', modelId: LIGHT, unkept: true }); await w.say(loose.id, 'hello'); const m = w.service.sessions.messages(loose.id).at(-1)!
    expect(() => h['notes.file']({ id: a.id, sessionId: loose.id })).toThrow('isn\'t kept'); expect(() => h['notes.from']({ sessionId: loose.id, messageId: m.id })).toThrow('isn\'t kept'); expect(await h['notes.list']()).toHaveLength(1)
  })
  it('is in the file with everything, once', async () => {
    const h = w.service.handlers, path = join(w.base, 'all.zip'); await h['notes.write']({ text: 'Mine' }); const p = await h['notes.write']({ text: 'Pinned' }); await h['notes.pin']({ id: p.id, pinned: true }); await h['whole.write']({ path, files: false })
    expect(Object.keys(unzipSync(readFileSync(path)))).toContain('notes/0001.json'); const same = await h['whole.read']({ path }); expect(same.parts.find((x) => x.part === 'notes')).toEqual({ part: 'notes', all: 2, fresh: 0 })
    const o = await world()
    try { const g = o.service.handlers, f = await g['whole.read']({ path }); expect((await g['whole.take']({ token: f.token, parts: ['notes'] })).taken).toEqual({ notes: 2 }); expect((await g['notes.list']()).map((x) => [x.title, x.pinned ?? false])).toEqual([['Pinned', true], ['Mine', false]]) } finally { await o.close() }
  })
})
