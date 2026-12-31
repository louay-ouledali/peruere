import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { EventLog } from '../../src/sessions/log.ts'
import { around, fold, Search } from '../../src/sessions/search.ts'
import { Sessions } from '../../src/sessions/sessions.ts'

const stats = { readTokens: 5, cachedTokens: 0, writtenTokens: 3, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
let folder: string, log: EventLog, sessions: Sessions, search: Search, n = 0
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'search-')); log = new EventLog(join(folder, 'log.db')); sessions = new Sessions(log); search = new Search(log) })
afterEach(() => { search.close(); log.close(); rmSync(folder, { recursive: true, force: true }) })
const ask = (id: string, text: string): string => { const messageId = `u${++n}`; log.append(id, { type: 'message.user', messageId, text, from: 'window' }); return messageId }
const answer = (id: string, text: string, instead?: string): string => { const messageId = `a${++n}`; log.append(id, { type: 'answer.started', messageId, modelId: 'm', effort: 'low', ...(instead ? { instead } : {}) }); log.append(id, { type: 'answer.done', messageId, text, thinking: 'SECRETTHOUGHT', stats }); return messageId }
const chat = (title: string): string => sessions.update(sessions.create({ kind: 'chat' }).id, { title }).id
const find = (text: string): { id: string; piece: string }[] => search.find(text, sessions.list())
/** The same before the words are in memory and after, or one of the two ways is wrong. */
const both = (text: string): { id: string; piece: string }[] => { const live = find(text); search.close(); expect(find(text)).toEqual(live); return live }

it('finds titles and words, without a care for case and accents', () => {
  const a = chat('Dinner'), b = chat('Trip')
  ask(a, 'Is there a CAFÉ near the Église?'); answer(a, 'Yes, by the river.'); ask(b, 'Which train goes to Kraków?')
  expect(both('cafe eglise')).toMatchObject([{ id: a, piece: 'Is there a CAFÉ near the Église?' }])
  expect(both('KRAKOW')).toMatchObject([{ id: b, piece: 'Which train goes to Kraków?' }])
  expect(both('trip')).toEqual([{ id: b, piece: '' }])
  // One word in the title, the other in a message.
  expect(both('dinner river')).toMatchObject([{ id: a, piece: 'Yes, by the river.' }])
})
it('wants every word, in the title or in one message', () => {
  const a = chat('One'); ask(a, 'apples'); answer(a, 'pears')
  expect(both('apples pears')).toEqual([]); expect(both('apples plums')).toEqual([])
})
it('gives nothing for nothing, and takes signs as signs', () => {
  const a = chat('One'); ask(a, 'It costs 100% of a_b')
  for (const t of ['', '   ', '\n\t']) { expect(find(t)).toEqual([]); expect(search.awake).toBe(false) }
  expect(both('100%')).toHaveLength(1); expect(both('a_b')).toHaveLength(1); expect(both('a%b')).toEqual([]); expect(both("' OR 1=1 --")).toEqual([]); expect(both('.*')).toEqual([])
})
it('does not look into thoughts, calls and the output of tools', () => {
  const a = chat('One'); ask(a, 'go')
  log.append(a, { type: 'answer.started', messageId: 'x', modelId: 'm', effort: 'low' })
  log.append(a, { type: 'answer.step', messageId: 'x', text: 'I look first', thinking: 'SECRETTHOUGHT', calls: [{ callId: 'c', tool: 'run_command', input: '{"command":"INPUTWORD"}' }], stats })
  log.append(a, { type: 'tool.done', callId: 'c', ok: true, output: 'OUTPUTWORD' })
  for (const t of ['secretthought', 'inputword', 'outputword']) expect(both(t), t).toEqual([])
  expect(both('look first')).toHaveLength(1)
})
it('follows what happens while it holds the words: new ones, replaced ones, deleted ones', () => {
  const a = chat('One'); ask(a, 'colour'); const old = answer(a, 'crimson')
  expect(find('crimson')).toHaveLength(1); expect(search.awake).toBe(true)
  answer(a, 'emerald', old)
  expect(both('crimson')).toEqual([]); expect(both('emerald')).toHaveLength(1)
  sessions.delete(a); expect(both('emerald')).toEqual([]); expect(both('one')).toEqual([])
})
it('gives the newest first, and 40 at most', () => {
  const ids = Array.from({ length: 45 }, (_, i) => { const id = chat(`Chat ${i}`); ask(id, 'needle'); return id })
  const got = both('needle').map((x) => x.id)
  expect(got).toHaveLength(40); expect(got).toEqual(sessions.list().slice(0, 40).map((s) => s.id)); expect(new Set(got).size).toBe(40); expect(ids).toEqual(expect.arrayContaining(got))
})
it('cuts a piece of about 90 letters around the hit, also behind accents and in one long word', () => {
  const long = `${'é à ü '.repeat(60)}the needle is here ${'and more words follow '.repeat(20)}`
  for (const piece of [around(long, ['needle']), around(long.normalize('NFD'), ['needle'])]) { expect(piece).toContain('needle is here'); expect(piece.length).toBeLessThanOrEqual(94); expect(piece).toMatch(/^….*…$/) }
  expect(around(`${'x'.repeat(500)}needle${'🙂'.repeat(200)}`, ['needle'])).toContain('needle')
  expect(around(`${'x'.repeat(500)}needle${'🙂'.repeat(200)}`, ['needle']).isWellFormed()).toBe(true)
  expect(around('**Bold** and `code`\n\n# Title   here', ['code'])).toBe('Bold and code Title here')
  expect(around('İstanbul at night', [fold('istanbul')])).toBe('İstanbul at night'); expect(fold('ΟΔΟΣ')).toBe(fold('οδος'))
})
it('lets go of the words when nobody searches any more', async () => {
  search.close(); search = new Search(log, 30); const a = chat('One'); ask(a, 'word')
  expect(find('word')).toHaveLength(1); expect(search.awake).toBe(true)
  await expect.poll(() => search.awake).toBe(false); expect(find('word')).toHaveLength(1)
})
