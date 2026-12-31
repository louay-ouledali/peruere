import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { AppEvent, Session } from '@app/shared'
import { guarded, named, ONLY_WORDS, without } from '../../src/sessions/unkept.ts'
import { forUnkept, isUnkept } from '../../src/util/unkept.ts'
import { Keep } from '../../src/web/keep.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

/** Every byte under a folder, as it lies on the disk right now. */
const onDisk = (folder: string): string => readdirSync(folder, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => readFileSync(join(f.parentPath, f.name), 'latin1')).join('\n')

describe('a chat that isn\'t kept', () => {
  let w: World
  beforeEach(async () => { w = await world() })
  afterEach(async () => { await w.close() })
  const begin = async (): Promise<Session> => w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT, unkept: true })

  it('leaves no word on the disk, and is gone after a restart', async () => {
    const s = await begin(); expect(s.unkept).toBe(true)
    w.light = async () => 'The answer names WALNUTCAKE.'
    const m = await w.say(s.id, 'Tell me about my QUINCEJAM please'); expect(m.text).toContain('WALNUTCAKE')
    expect(w.service.sessions.get(s.id).title).toContain('QUINCEJAM')
    expect(w.service.log.ofSession(s.id).map((e) => e.type)).toEqual(expect.arrayContaining(['session.created', 'message.user', 'answer.started', 'answer.done']))
    const all = onDisk(w.folder); for (const word of ['QUINCEJAM', 'WALNUTCAKE', s.id]) expect(all.includes(word), word).toBe(false)
    await w.restart(); expect(w.service.sessions.has(s.id)).toBe(false); expect(await w.service.handlers['sessions.list']()).toEqual([])
  })
  it('is in the list of the window, and in no other', async () => {
    const heard: AppEvent[] = []; w.service.log.onAppend((e) => { heard.push(e) })
    const s = await begin(); await w.say(s.id, 'QUINCEJAM')
    expect((await w.service.handlers['sessions.list']()).map((x) => x.id)).toEqual([s.id]); expect(w.service.sessions.list()).toEqual([]); expect(await w.service.handlers['sessions.search']({ text: 'quincejam' })).toEqual([]); expect(heard).toEqual([])
  })
  it('gets no tools that write, and no memory of the user', async () => {
    await w.service.handlers['memory.add']({ text: 'They like PEPPERMINT.' })
    const s = await begin(); await w.say(s.id, 'Hello'); const { turns, extras } = w.lightSeen.at(-1)!
    expect(JSON.stringify(turns)).not.toContain('PEPPERMINT'); const names = (extras.tools ?? []).map((t) => t.function.name)
    for (const n of ['remember', 'old_chats', 'start_work', 'set_schedule', 'make_file', 'read_document', 'connect_service', 'github']) expect(names, n).not.toContain(n)
  })
  it('refuses everything that isn\'t named, and files, folders and lasting rules', async () => {
    const s = await begin(), h = w.service.handlers, no = async (work: () => unknown): Promise<void> => { await expect((async () => work())()).rejects.toThrow(ONLY_WORDS) }
    await no(() => h['sessions.fork']({ id: s.id, messageId: 'x' })); await no(() => h['sessions.fresh']({ id: s.id })); await no(() => h['sessions.mark']({ id: s.id, pinned: true })); await no(() => h['more.add']({ sessionId: s.id, text: 'a' }))
    await no(() => h['chats.paper']({ sessionId: s.id, as: 'docx' })); await no(() => h['sessions.update']({ id: s.id, kind: 'work' })); await no(() => h['chat.send']({ sessionId: s.id, text: 'a', files: ['f'] })); await no(() => h['tools.answer']({ sessionId: s.id, callId: 'c', decision: 'always' }))
    await no(() => h['files.begin']({ sessionId: s.id, name: 'a.txt', bytes: 1, sha256: 'a'.repeat(64) }))
    await expect((async () => h['sessions.create']({ kind: 'work', unkept: true }))()).rejects.toThrow('without a folder')
  })
  it('stays off the disk also with what comes after it was deleted', async () => {
    const s = await begin(); await w.service.handlers['sessions.delete']({ id: s.id })
    w.service.log.append(s.id, { type: 'session.renamed', title: 'QUINCEJAM' }); w.service.log.savePartial(s.id, 'm', 'QUINCEJAM', ''); w.service.log.clearPartial('m')
    expect(w.service.log.db.prepare('SELECT count(*) AS n FROM events WHERE session = ?').get(s.id)).toEqual({ n: 0 }); expect(onDisk(w.folder).includes('QUINCEJAM')).toBe(false)
  })
  it('shows what an answer has so far, as every chat does', async () => {
    const s = await begin(), { log } = w.service
    log.append(s.id, { type: 'answer.started', messageId: 'm', modelId: LIGHT, effort: 'low' }); log.savePartial(s.id, 'm', 'half', ''); expect(w.service.sessions.messages(s.id).at(-1)!.text).toBe('half'); expect(log.db.prepare('SELECT count(*) AS n FROM partial').get()).toEqual({ n: 0 })
    log.append(s.id, { type: 'answer.stopped', messageId: 'm', text: 'half', thinking: '' })
  })
  it('keeps pages from the web in memory', () => {
    const k = new Keep(join(w.base, 'web'))
    forUnkept(() => { k.putJson('page', 'a', 'QUINCEJAM', 60_000); expect(k.json('page', 'a')).toBe('QUINCEJAM') })
    expect(k.json('page', 'a')).toBeNull(); expect(k.size().pages).toBe(0); k.close(); expect(onDisk(join(w.base, 'web')).includes('QUINCEJAM')).toBe(false)
  })
})
describe('the guard', () => {
  it('finds ids on the first level, and knows for whom the work is', async () => {
    expect(named({ sessionId: 'a', ids: ['b', 'c'], n: 1, deep: { id: 'd' } })).toEqual(['a', 'b', 'c']); expect(named(undefined)).toEqual([])
    const h = guarded({ 'chat.stop': async () => { await Promise.resolve(); return isUnkept() }, 'new.thing': () => 1 }, (id) => id === 'u')
    const run = h as unknown as Record<string, (i: unknown) => unknown>
    expect(await run['chat.stop']!({ sessionId: 'u' })).toBe(true); expect(await run['chat.stop']!({ sessionId: 'k' })).toBe(false); expect(run['new.thing']!({ sessionId: 'k' })).toBe(1); expect(() => run['new.thing']!({ sessionId: 'u' })).toThrow(ONLY_WORDS)
  })
  it('takes such a chat out of the news for others', () => {
    const is = (id: string): boolean => id === 'u'
    expect(without('sessions', [{ id: 'u' }, { id: 'k' }], is)).toEqual({ data: [{ id: 'k' }] }); expect(without('event', { sessionId: 'u' }, is)).toBeNull(); expect(without('meter', { ramFree: 1 }, is)).toEqual({ data: { ramFree: 1 } })
  })
})
