import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { ChatFile, Session } from '@app/shared'
import { Mine } from '../../src/mine/mine.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

const RARE = 'Quittenmarmelade'
/** Every file in a folder that holds this word, written any way. */
function holding(folder: string, word: string): string[] {
  return (readdirSync(folder, { recursive: true }) as string[]).filter((f) => { const at = join(folder, f); return statSync(at).isFile() && [word, Buffer.from(word, 'utf16le').toString('latin1')].some((x) => readFileSync(at).toString('latin1').toLowerCase().includes(x.toLowerCase())) })
}

describe('the search over everything', () => {
  let w: World
  beforeEach(async () => { w = await world() })
  afterEach(async () => { await w.close() })
  const h = (): World['service']['handlers'] => w.service.handlers
  const chat = async (): Promise<string> => (await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })).id
  const find = async (words: string): Promise<string[]> => (await h()['mine.find']({ words })).map((x) => x.title)
  async function send(sessionId: string, name: string, text: string): Promise<string> {
    const data = Buffer.from(text), files = w.service.files, { id } = files.begin({ sessionId, name, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') })
    files.piece(id, 0, data.toString('base64')); await files.end(id); files.mark([id], 'sent')
    return id
  }

  it('leaves nothing of a deleted chat, note or file on the disk', async () => {
    const s = await chat(), other = await chat(), db = w.service.log.db
    w.light = async () => `Here is the recipe for ${RARE}.`
    await w.say(s, `How do I make ${RARE}?`)
    await h()['sessions.update']({ id: s, title: RARE })
    await send(s, `${RARE}.txt`, `Take ten quinces for the ${RARE}.`)
    const single = await send(other, `more ${RARE}.txt`, `Even more ${RARE}.`), note = await h()['notes.write']({ text: `${RARE}\nBuy jars for the ${RARE}` })
    expect(new Set((await h()['mine.find']({ words: RARE })).map((x) => x.kind))).toEqual(new Set(['chat', 'file', 'note']))
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    expect(holding(w.folder, RARE).length).toBeGreaterThan(0)
    await h()['sessions.delete']({ id: s }); w.service.files.forgetOne(single); await h()['notes.remove']({ id: note.id })
    expect(await find(RARE)).toEqual([])
    await w.service.mine.clear()
    expect(db.prepare('SELECT * FROM mine_left').all()).toEqual([])
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    expect(holding(w.folder, RARE)).toEqual([])
  })
  it('leaves nothing of a deleted work chat: what was written, run, checked, kept and changed', async () => {
    const h_ = h(), db = w.service.log.db, s = await h_['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project }), program = w.service.kept.bring('Jars', '<p>x</p>', { jars: `"${RARE}"` })
    await h_['sessions.update']({ id: s.id, permission: 'free-in-folder', title: RARE })
    const steps: [string, unknown][] = [['write_file', { path: 'recipe.txt', text: `Cook the ${RARE}.` }], ['run_command', { command: `echo ${RARE}` }], ['write_file', { path: 'recipe.txt', text: `Cook the ${RARE} twice.` }], ['kept_write', { name: 'Jars', key: 'jars', value: '"4"' }]]
    w.light = async (x) => (x.extras.tools?.length ? (steps[x.results.length] ? [steps[x.results.length]!] : `The ${RARE} is ready.`) : JSON.stringify({ points: [{ text: RARE, quote: `the ${RARE}` }] }))
    await w.say(s.id, `Write the ${RARE} recipe, print its name, and note the jars.`)
    await h_['asked.check']({ sessionId: s.id, files: [], text: `Write the ${RARE} recipe.` })
    await expect.poll(async () => (await h_['asked.list']({ sessionId: s.id })).every((c) => !c.looking)).toBe(true)
    // The copies for undo are counted too, so that none is left with other words in it.
    const copies = (): number => { const at = join(w.folder, 'undo', 'contents'); return existsSync(at) ? (readdirSync(at, { recursive: true }) as string[]).filter((f) => statSync(join(at, f)).isFile()).length : 0 }
    expect(holding(w.folder, RARE).length).toBeGreaterThan(0); expect(copies()).toBeGreaterThan(0); expect(w.service.kept.data(program.id)).toEqual({ jars: '"4"' })
    await h_['sessions.delete']({ id: s.id })
    // Clearing up the copies for undo goes on behind the answer.
    await expect.poll(() => { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); return [...holding(w.folder, RARE), copies()] }, { timeout: 5_000 }).toEqual([0])
  })
  it('finds what a whole question is about, not what holds the most of its small words', async () => {
    await h()['notes.write']({ text: 'Boat\nBen wants 400 for it' })
    for (let i = 0; i < 6; i++) await h()['notes.write']({ text: `Other ${i}\nWhat did we agree with them about the price` })
    expect((await find('What did we agree with Ben about the price of the boat'))[0]).toBe('Boat')
    expect((await find('Was haben wir mit Ben über das Boot gesagt, the boat'))[0]).toBe('Boat')
  })
  it('finds names of two letters, but only where they stand by themselves', async () => {
    await h()['notes.write']({ text: 'Cars\nThe old VW needs new tyres' })
    await h()['notes.write']({ text: 'Rain\nShe said it rains again' })
    const s = await chat()
    w.light = async () => 'The rain fell on the main road, and AI had no part in it.'
    await w.say(s, 'Tell me a story')
    await h()['sessions.update']({ id: s, title: 'A story' })
    const t = await chat()
    w.light = async () => 'He said it again.'
    await w.say(t, 'And another')
    await send(t, 'plan.txt', 'In Q4 we paint the hall. The daily plan is on the wall.')
    expect(await find('vw')).toEqual(['Cars'])
    const ai = await h()['mine.find']({ words: 'AI' })
    expect(ai.map((x) => x.title)).toEqual(['A story']); expect(ai[0]!.piece).toContain('AI had no part')
    expect(await find('Q4')).toEqual(['plan.txt'])
  })
  it('tells the model when a day is no day, instead of finding nothing', async () => {
    await h()['notes.write']({ text: 'Boat\nBen wants 400 for it' })
    const s = await chat(), ask = async (since: string): Promise<string> => {
      w.light = async (x) => (x.results.length ? 'Done.' : [['look_in_mine', { words: ['boat'], since }]])
      await w.say(s, 'What about the boat?')
      const call = (await h()['sessions.messages']({ id: s })).at(-1)!.steps![0]!.calls[0]!
      return `${call.state} ${call.output ?? ''}`
    }
    expect(await ask('last week')).toContain('like 2026-12-01')
    expect(await ask('2026-13-45')).toContain('like 2026-12-01')
    const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    expect(await ask(today)).toContain('Ben wants 400'); expect(await ask('2090-01-01')).toContain('Nothing was found')
  })
})

it('takes only the words that tell something, and all of them when there are no others', () => {
  expect(Mine.words(['What did we agree with Ben about the price of the boat'])).toEqual(['agree', 'ben', 'price', 'boat'])
  expect(Mine.words(['VW', 'Q4', 'x'])).toEqual(['vw', 'q4'])
  expect(Mine.words(['What about this'])).toEqual(['what', 'about', 'this'])
  expect(Mine.words(['of'])).toEqual([])
  expect(Mine.words(['Who looks after IT in the US'])).toEqual(['looks', 'after', 'it', 'us'])
  expect(Mine.words(['Où est le café de Zoë'])).toEqual(['cafe', 'zoe'])
})
it('takes in no file of a chat that is deleted meanwhile, and clears an older index once', async () => {
  const db = new DatabaseSync(':memory:'), all = ['one', 'two', 'three'].map((id) => ({ id, name: `${id}.txt` }) as ChatFile)
  db.exec('CREATE VIRTUAL TABLE mine_files USING fts5(id UNINDEXED, session UNINDEXED, name, body, tokenize = "unicode61 remove_diacritics 2")')
  db.prepare('INSERT INTO mine_files VALUES (?, ?, ?, ?)').run('old', 'gone', 'old.txt', 'words')
  let files = all
  const mine: Mine = new Mine(db, { sessions: () => [{ id: 's', updatedAt: '' } as Session], chats: () => [], notes: () => [], files: () => files, memory: () => [], followed: () => [], fileText: (id) => { if (id === 'one') setImmediate(() => { files = []; mine.forget('s') }); return `words of ${id}` } })
  expect(db.prepare('SELECT * FROM mine_left').all()).toHaveLength(1)
  await mine.clear()
  expect(db.prepare('SELECT * FROM mine_left').all()).toEqual([])
  expect(db.prepare("SELECT id FROM mine_files WHERE mine_files MATCH 'words'").all()).toEqual([{ id: 'old' }])
  mine.forget('gone')
  await mine.index()
  expect(db.prepare('SELECT id FROM mine_files').all()).toEqual([])
  expect(db.prepare('SELECT * FROM mine_left').all()).toHaveLength(1)
  // Closed in between: the next start goes on.
  const next = new Mine(db, { sessions: () => [], chats: () => [], notes: () => [], files: () => [], memory: () => [], followed: () => [], fileText: () => '' })
  await next.clear(); await mine.clear()
  expect(db.prepare('SELECT * FROM mine_left').all()).toEqual([])
  mine.forget('gone'); mine.forgetFile('not there'); await Promise.resolve()
  expect(db.prepare('SELECT * FROM mine_left').all()).toEqual([])
  void mine.clear(); db.close(); await mine.clear()
})
