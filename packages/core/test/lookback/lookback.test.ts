import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { dayOf, type LookKind } from '@app/shared'
import { findBrowsers } from '../../src/control/browser/find.ts'
import { readIn } from '../../src/files/read.ts'
import type { Doc } from '../../src/files/office.ts'
import { spanOf, strangeNumbers } from '../../src/lookback/paper.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })
const h = (): World['service']['handlers'] => w.service.handlers
const day = (n: number): string => { const d = new Date(); d.setDate(d.getDate() + n); return dayOf(d) }

it('counts and reads what happened, and leaves out chats that are not kept', async () => {
  w.light = async () => 'Rome is lovely.\nBring shoes.'
  const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT }), secret = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT, unkept: true })
  await w.say(s.id, 'Plan a trip\nto Rome'); await w.say(secret.id, 'Something private')
  await h()['notes.write']({ text: 'Packing list\nShoes' })
  const work = await h()['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project }), git = (...a: string[]): void => void execFileSync('git', a, { cwd: w.project, stdio: 'ignore' })
  git('init'); git('config', 'user.email', 'sam@example.com'); writeFileSync(join(w.project, 'a.txt'), 'a'); git('add', '-A'); git('-c', 'user.name=Sam', '-c', 'user.email=sam@example.com', 'commit', '-m', 'Add the first file')
  const f = await h()['follow.add']({ botId: 'first', title: 'Talk', state: 'done' })
  const got = await h()['lookback.facts']({ from: day(-6), to: day(0) })
  const of = (kind: string) => got.groups.find((g) => g.kind === kind)?.entries ?? []
  expect(got.numbers).toMatchObject({ chats: 1, messages: 2, notes: 1, commits: 1, finished: 1 }); expect(got.numbers.tokens).toBeGreaterThan(0)
  expect(of('chats')).toMatchObject([{ sessionId: s.id, text: 'Plan a trip to Rome', answer: 'Rome is lovely. Bring shoes.' }])
  expect(of('commits')).toMatchObject([{ title: 'Add the first file', path: w.project, sessionId: work.id }]); expect(of('notes')[0]!.title).toBe('Packing list'); expect(of('models')[0]!.title).toBe('Small'); expect(of('followed')[0]!.title).toBe(f.title)
  expect(JSON.stringify(got)).not.toContain('private')
  const before = await h()['lookback.facts']({ from: day(-20), to: day(-10) })
  expect(before.groups).toEqual([]); expect(before.numbers.chats).toBe(0)
  await expect(async () => h()['lookback.facts']({ from: day(0), to: day(-2) })).rejects.toThrow('before')
})

it('makes a paper of it that says only what was counted, and leaves out what the user leaves out', async () => {
  const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT }); await w.say(s.id, 'Bread <b>and</b> butter')
  await h()['notes.write']({ text: 'Packing list' }); await h()['notes.write']({ text: 'Shoes' })
  const wish = { from: day(-6), to: day(0), kinds: ['chats', 'notes'] as LookKind[] }, page = await h()['lookback.page'](wish)
  expect(page.body).toContain('1 chat and 2 notes.'); expect(page.body).not.toContain('<b>and</b>'); expect(page.has).toEqual(expect.arrayContaining([{ kind: 'chats', n: 1 }, { kind: 'notes', n: 2 }]))
  const key = /data-key="(notes [^"]*Shoes)"/.exec(page.body)![1]!
  const less = await h()['lookback.page']({ ...wish, title: 'My week', words: 'One\nTwo', without: [key] })
  expect(less.body).toContain('1 chat and 1 note.'); expect(less.body).not.toContain('Shoes'); expect(less.body).toContain('<h1>My week</h1>'); expect(less.body).toContain('<p>One</p><p>Two</p>')
  expect((await h()['lookback.page']({ ...wish, kinds: ['notes'] })).body).not.toContain('chat')
  const file = await h()['lookback.paper']({ ...wish, title: 'My: week', as: 'docx' }); expect(file.name).toBe('My week.docx')
})
// Printed by the browser of this computer, as in files/making.test.ts.
it.skipIf(!findBrowsers()[0])('prints the paper as a PDF that holds the same counted facts as the preview', async () => {
  const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT }); await w.say(s.id, 'Bread and butter')
  await h()['notes.write']({ text: 'Packing list' }); await h()['notes.write']({ text: 'Shoes' })
  const wish = { from: day(-6), to: day(0), kinds: ['chats', 'notes'] as LookKind[], title: 'My week' }, page = await h()['lookback.page'](wish)
  const file = await h()['lookback.paper']({ ...wish, as: 'pdf' }), data = w.service.files.data(file.id)
  expect(file.name).toBe('My week.pdf'); expect(data.subarray(0, 5).toString()).toBe('%PDF-')
  const path = join(w.base, 'paper.pdf'); writeFileSync(path, data)
  const { doc } = (await readIn(undefined, { do: 'read', kind: 'pdf', file: path })) as { doc: Doc }, read = doc.sections.map((x) => x.text).join(' ').replace(/\s+/g, ' ')
  for (const fact of ['My week', '1 chat and 2 notes.', 'Bread and butter', 'Packing list', 'Shoes']) { expect(page.body).toContain(fact); expect(read).toContain(fact) }
}, 60_000)
it('writes the days short and finds numbers nobody counted', () => {
  expect(spanOf('2026-12-22', '2026-12-28')).toBe('22 to 28 December 2026'); expect(spanOf('2026-11-30', '2026-12-06')).toBe('30 November to 6 December 2026'); expect(spanOf('2026-12-28', '2027-01-03')).toBe('28 December 2026 to 3 January 2027')
  expect(spanOf('2026-02-01', '2026-02-28')).toBe('February 2026'); expect(spanOf('2026-01-01', '2026-12-31')).toBe('2026'); expect(spanOf('2026-12-28', '2026-12-28')).toBe('Monday 28 December 2026')
  expect(strangeNumbers('I made 1,204 changes in 3 days, 12 more', '1204 changes, 3 days')).toEqual(['12']); expect(strangeNumbers('A good week.', '')).toEqual([])
})
it('lets the AI look back, and refuses numbers it made up', async () => {
  await h()['notes.write']({ text: 'Packing list' })
  const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT }), calls = [{ from: day(-6), to: day(0), save: 'docx', words: 'I wrote 77 notes.' }, { from: day(-6), to: day(0), save: 'docx', title: 'My week', words: 'One quiet week.' }]
  let heard: string[] = []
  w.light = async (r) => { if (r.results.length > heard.length) heard = r.results; const next = calls.shift(); return next ? [['look_back', next]] : 'Here it is.' }
  await w.say(s.id, 'Make me a report')
  expect(heard[0]).toContain('this number: 77'); expect(heard[1]).toContain('My week.docx'); expect(heard[1]).toContain('Packing list')
})
