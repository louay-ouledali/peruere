/** Work that is a document, such as a Word file, is checked by its words. */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { LIGHT, world, type World } from '../mix/helpers.ts'

let w: World
const h = (): World['service']['handlers'] => w.service.handlers
/** Pages with these words, or with none, as a scan has them. */
const pdf = (...pages: (string | null)[]): string => {
  const kids = pages.map((_, i) => `${10 + i * 2} 0 R`).join(' '), stream = (t: string): string => `BT /F1 12 Tf 20 100 Td (${t}) Tj ET`
  return `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[${kids}]/Count ${pages.length}>>endobj\n3 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\n${pages.map((t, i) => `${10 + i * 2} 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]${t ? `/Resources<</Font<</F1 3 0 R>>>>/Contents ${11 + i * 2} 0 R` : ''}>>endobj\n${t ? `${11 + i * 2} 0 obj<</Length ${stream(t).length}>>stream\n${stream(t)}\nendstream\nendobj\n` : ''}`).join('')}trailer<</Root 1 0 R>>\n%%EOF\n`
}
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })

it('reads changed Word and Excel files, and leaves out only what the reader cannot read', async () => {
  // The files are made by the app itself, in a chat beside the work.
  w.light = async (s) => (s.results.length ? 'Done.' : [['make_file', { name: 'report.docx', content: '# Prices\n\nThe prices for spring are higher.' }], ['make_file', { name: 'numbers.xlsx', content: 'What,Price\nLamp,24' }]])
  const chat = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT }), made = (await w.say(chat.id, 'Make the two files.')).files!
  for (const f of made) writeFileSync(join(w.base, f.name.endsWith('docx') ? 'made.docx' : 'made.xlsx'), w.service.files.whole(f.id).data)
  writeFileSync(join(w.base, 'copy.mjs'), `import { copyFileSync, writeFileSync } from 'node:fs'
copyFileSync('../made.docx', 'report.docx'); copyFileSync('../made.xlsx', 'numbers.xlsx')
writeFileSync('broken.docx', Buffer.from([80, 75, 3, 4, 0, 1, 2, 3]))
writeFileSync('scan.pdf', ${JSON.stringify(pdf(null))}); writeFileSync('half.pdf', ${JSON.stringify(pdf('We open a second shop in May.', null))})
writeFileSync('locked.docx', Buffer.from('d0cf11e0a1b11ae1'.padEnd(64, '0'), 'hex'))
`)
  writeFileSync(join(w.project, 'copy.mjs'), readFileSync(join(w.base, 'copy.mjs')))
  w.light = async (s) => (s.results.length ? 'Done.' : [['run_command', { command: 'node copy.mjs' }]])
  const s = await h()['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })
  await h()['sessions.update']({ id: s.id, permission: 'free-in-folder' })
  const answer = await w.say(s.id, 'Write the report.')
  const work = await w.service.asked.changed(s.id, answer.id)
  const where = work.places.map((p) => p.where), text = work.places.map((p) => p.text).join('\n')
  expect(where.some((x) => x.startsWith('report.docx, '))).toBe(true); expect(where.some((x) => x.startsWith('numbers.xlsx, '))).toBe(true)
  expect(text).toContain('The prices for spring are higher.'); expect(text).toContain('Lamp')
  expect([...work.unread!].sort()).toEqual(['broken.docx', 'half.pdf', 'locked.docx', 'scan.pdf'])
  // What the app writes in the place of such a page is never taken for the content.
  expect(text).toContain('a second shop in May'); expect(text).not.toContain('No text on this page')
})
it('a bot never calls missing what may be on a page that is only a picture', async () => {
  w.light = async (s) => {
    const rules = s.turns[0]!.content, order = s.turns.at(-1)!.content
    if (rules.startsWith('You find what somebody')) return JSON.stringify({ points: [{ text: 'The shop', quote: 'write about the shop' }, { text: 'The prices', quote: 'add the prices' }] })
    return JSON.stringify(order.includes('asked for: The shop') && order.includes('second shop') ? { there: 'yes', words: 'We open a second shop in May.' } : { there: 'no', words: '' })
  }
  const look = async (name: string, ...pages: (string | null)[]): Promise<{ states: string[]; problem?: string | undefined }> => {
    writeFileSync(join(w.project, name), pdf(...pages))
    const bot = (await h()['bots.list']())[0]!, f = await h()['follow.add']({ botId: bot.id, title: name })
    await h()['follow.source.add']({ id: f.id, kind: 'words', ref: '', text: 'Please write about the shop.\nPlease add the prices.' })
    await h()['follow.source.add']({ id: f.id, kind: 'file', ref: join(w.project, name), role: 'work' })
    await h()['follow.look']({ id: f.id }); await w.service.follows.idle()
    const now = (await h()['follow.list']({})).find((x) => x.id === f.id)!
    return { states: now.points.map((p) => p.state), problem: now.problem }
  }
  expect((await look('full.pdf', 'We open a second shop in May.', 'Thank you.')).states).toEqual(['there', 'missing'])
  const half = await look('half.pdf', 'We open a second shop in May.', null)
  expect(half.states).toEqual(['there', 'unsure']); expect(half.problem).toContain('has a page without words to read')
  const scan = await look('scan.pdf', null, null)
  expect(scan.states).not.toContain('missing'); expect(scan.problem).toContain('only pictures in it')
})
