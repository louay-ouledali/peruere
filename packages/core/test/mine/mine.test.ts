import { createHash } from 'node:crypto'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { hitsOf } from '@app/shared'
import { LIGHT, world, type World } from '../mix/helpers.ts'

let w: World
beforeEach(async () => { w = await world() })
afterEach(async () => { await w.close() })
const h = (): World['service']['handlers'] => w.service.handlers
const chat = async (): Promise<string> => (await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })).id

async function send(sessionId: string, name: string, text: string): Promise<void> {
  const data = Buffer.from(text), files = w.service.files
  const { id } = files.begin({ sessionId, name, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') })
  files.piece(id, 0, data.toString('base64'))
  await files.end(id)
  files.mark([id], 'sent')
}

it('finds in chats, notes and files at once, the rarest and fullest first', async () => {
  const trip = await chat()
  w.light = async () => 'Book the hotel Miradouro.'
  await w.say(trip, 'Where do we sleep in Lisbon?')
  await h()['notes.write']({ text: 'Packing list\nAdapter for Lisbon' })
  await send(trip, 'offer.txt', 'The Miradouro costs 90 euros a night in Lisbon.')
  const all = await h()['mine.find']({ words: 'Lisbon Miradouro' })
  expect(all.map((x) => x.kind).sort()).toEqual(['chat', 'file', 'note'])
  expect(all.at(-1)!.kind).toBe('note'); expect(all.map((x) => x.n)).toEqual([1, 2, 3])
  expect(all.find((x) => x.kind === 'file')!.piece).toContain('90 euros')
  expect(await h()['mine.find']({ words: 'Lisbon', kinds: ['note'] })).toHaveLength(1)
  expect(await h()['mine.find']({ words: 'zebra' })).toEqual([])
  expect(await h()['mine.kinds']()).toMatchObject({ chats: 1, notes: 1, files: 1, services: [] })

  const other = await chat()
  w.light = async (s) => (s.results.length ? 'It is 90 euros [1].' : [['look_in_mine', { words: ['miradouro', 'preis', 'price'] }]])
  await w.say(other, 'What did the hotel cost?')
  const out = (await h()['sessions.messages']({ id: other })).at(-1)!.steps![0]!.calls[0]!.output!
  expect(out).toContain('Write the number behind each claim'); expect(out).toContain('[1]'); expect(out).toContain('90 euros')
  expect(w.lightSeen.at(-1)!.extras.tools!.find((t) => t.function.name === 'look_in_mine')!.function.description.length).toBeLessThan(500)

  // The finds are facts of the call, and the next look counts on.
  const messages = await h()['sessions.messages']({ id: other }), first = messages.at(-1)!
  expect(hitsOf(first).map((x) => x.n)).toEqual([1])
  const before = first.steps![0]!.calls[0]!.hits!
  expect(before.find((x) => x.kind === 'file')).toMatchObject({ fileId: expect.any(String) }); expect(before.find((x) => x.kind === 'chat')).toMatchObject({ messageId: expect.any(String) })
  w.light = async (s) => (s.results.length ? `As said [1], and [${before.length + 1}].` : [['look_in_mine', { words: ['adapter'] }]])
  await w.say(other, 'And what do I pack?')
  const again = (await h()['sessions.messages']({ id: other }))
  expect(again.at(-1)!.steps![0]!.calls[0]!.hits!.map((x) => x.n)).toEqual([before.length + 1])
  expect(hitsOf(again.at(-1)!, again.slice(0, -1)).map((x) => x.n)).toEqual([1, before.length + 1])

  await h()['sessions.delete']({ id: trip })
  expect((await h()['mine.find']({ words: 'Miradouro' })).map((x) => x.go.id)).not.toContain(trip)
})

it('gives a model only the remembered sentences it may know, and the user all of them', async () => {
  const { memory } = w.service, own = await h()['bots.add']({ name: 'Harbormaster', line: '', character: '', modelId: null, effort: null, tools: ['chats'], memory: 'own' } as never)
  memory.write({ text: 'Harbor code A1' })
  memory.write({ text: 'Harbor code B2', state: 'offered' })
  memory.write({ text: 'Harbor code C3', bot: own.id })
  memory.write({ text: 'Harbor code D4', folder: 'C:/somewhere/else' })
  const ask = async (botId?: string): Promise<string> => {
    const id = (await h()['sessions.create']({ kind: 'chat', modelId: LIGHT, ...(botId ? { botId } : {}) })).id
    w.light = async (s) => (s.results.length ? 'Done.' : [['look_in_mine', { words: ['harbor'], kind: 'memory' }]])
    await w.say(id, 'Which harbor code?')
    const out = (await h()['sessions.messages']({ id })).at(-1)!.steps![0]!.calls[0]!.output!
    return ['A1', 'B2', 'C3', 'D4'].filter((c) => out.includes(c)).join(' ')
  }
  expect(await ask()).toBe('A1')
  expect(await ask(own.id)).toBe('C3')
  expect(await h()['mine.find']({ words: 'harbor', kinds: ['memory'] })).toHaveLength(4)
})
