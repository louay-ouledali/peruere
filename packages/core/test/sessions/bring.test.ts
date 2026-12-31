import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { labelsOf, marked } from '@app/shared'
import { asFile, asText, eventsOf, readChats, saidIn, Waiting } from '../../src/sessions/bring.ts'
import { EventLog } from '../../src/sessions/log.ts'
import { Sessions } from '../../src/sessions/sessions.ts'

let folder: string, log: EventLog, sessions: Sessions
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'bring-')); log = new EventLog(join(folder, 'log.db')); sessions = new Sessions(log) })
afterEach(() => { log.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }) })
const json = (x: unknown): Buffer => Buffer.from(JSON.stringify(x))
const node = (id: string, parent: string | null, role: string, text: string, more: object = {}): object => ({ [id]: { id, parent, children: [], message: { author: { role }, create_time: 1.7e9, content: { content_type: 'text', parts: [text] }, recipient: 'all', ...more } } })
const GPT = [{ conversation_id: 'c1', title: 'Bread', create_time: 1.7e9, current_node: 'e', mapping: { ...node('a', null, 'system', 'hidden'), ...node('b', 'a', 'user', 'How long?'), ...node('old', 'b', 'assistant', 'An older try'), ...node('c', 'b', 'assistant', 'search("bread")', { recipient: 'web' }), ...node('d', 'c', 'assistant', 'One hour \ue200cite\ue202turn0\ue201.'), ...node('e', 'd', 'assistant', 'At 220 degrees.') } }, { conversation_id: 'c2', title: 'Empty', mapping: {} }]
const CLAUDE = [{ uuid: 'u1', name: '', created_at: '2025-03-01T10:00:00Z', chat_messages: [{ sender: 'human', text: 'x', content: [{ type: 'text', text: 'Read this' }], created_at: '2025-03-01T10:00:00Z', attachments: [{ file_name: 'a.txt', extracted_content: 'Hello' }] }, { sender: 'assistant', text: 'Done.', created_at: '2025-03-01T10:01:00Z' }] }]

describe('chats out of a file', () => {
  it('goes the way of ChatGPT that was open last', () => {
    const r = readChats(json(GPT)); expect(r).toMatchObject({ from: 'chatgpt', left: 1 })
    expect(r.chats[0]!.messages.map((m) => [m.role, m.text])).toEqual([['user', 'How long?'], ['assistant', 'One hour .\n\nAt 220 degrees.']])
  })
  it('reads Claude with the texts of files', () => {
    const [c] = readChats(json(CLAUDE)).chats; expect(c!.title).toBe('Read this File a.txt: Hello'); expect(c!.messages[0]!.text).toBe('Read this\n\nFile a.txt:\nHello'); expect(c!.messages[1]!.text).toBe('Done.')
  })
  it('refuses other files, and a circle ends', () => {
    expect(() => readChats(json({ a: 1 }))).toThrow('no chats'); expect(() => readChats(Buffer.from('hello'))).toThrow('can’t be read')
    const round = readChats(json([{ id: 'r', title: 'R', current_node: 'a', mapping: { ...node('a', 'b', 'user', 'one'), ...node('b', 'a', 'assistant', 'two') } }])); expect(round.chats[0]!.messages).toHaveLength(2)
  })
  it('puts them into the list with their old days, also after a new start', () => {
    const [c] = readChats(json(CLAUDE)).chats; sessions.learn(log.appendAll(eventsOf(c!, 'claude', { modelId: 'm1', effort: 'low', contextTokens: 8_192 })))
    const [s] = sessions.list(); expect(s).toMatchObject({ state: 'idle', modelId: 'm1', updatedAt: '2025-03-01T10:01:00.000Z', brought: { from: 'claude', id: 'u1' } })
    const all = sessions.messages(s!.id); expect(all.map((m) => m.role)).toEqual(['user', 'assistant']); expect(all[1]).toMatchObject({ state: 'done', text: 'Done.' }); expect(all[1]!.stats).toBeUndefined()
    expect(new Sessions(log).list()[0]).toEqual(s)
    const out = [{ id: s!.id, title: s!.title, at: s!.createdAt, messages: saidIn(all) }], again = readChats(Buffer.from(asFile(out))); expect(again.from).toBe('own'); expect(again.chats).toEqual(out); expect(asText(out)).toContain('**AI**\n\nDone.')
  })
  it('knows what was brought in before, and takes a file once', () => {
    const w = new Waiting(), f = w.hold(readChats(json(CLAUDE)), () => true); expect(f.chats[0]!.there).toBe(true); expect(w.take(f.token).chats).toHaveLength(1); expect(() => w.take(f.token)).toThrow('again')
  })
})
describe('how a chat stands in the list', () => {
  it('pins, names and puts away, and writing brings it back', () => {
    const a = sessions.create({ kind: 'chat' }), b = sessions.create({ kind: 'chat' }), day = b.updatedAt
    expect(sessions.mark(a.id, { pinned: true, labels: ['Home', ' home ', 'Work'] })).toMatchObject({ pinned: true, labels: ['home', 'Work'] }); expect(marked(sessions.list())[0]!.id).toBe(a.id); expect(labelsOf(sessions.list())).toEqual(['home', 'Work'])
    sessions.mark(b.id, { archived: true }); expect(sessions.get(b.id).updatedAt).toBe(day); expect(marked(sessions.list()).map((s) => s.id)).toEqual([a.id]); expect(new Sessions(log).get(b.id).archived).toBe(true)
    log.append(b.id, { type: 'message.user', messageId: 'm', text: 'x', from: 'window' }); expect(sessions.get(b.id).archived).toBeUndefined()
    expect(sessions.mark(a.id, { labels: [], pinned: false }).labels).toBeUndefined()
  })
})
