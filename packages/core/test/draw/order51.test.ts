import { applyEvent, type AppEvent, type DrawModel, type Message } from '@app/shared'
import { expect, it, vi } from 'vitest'
import { Beside, BesideDesk } from '../../src/app/beside.ts'
import { described, understand } from '../../src/agent/tools.ts'
import { howToDraw } from '../../src/draw/args.ts'
import type { Draw } from '../../src/draw/draw.ts'
import { FileDesk, type Artist } from '../../src/files/desk.ts'
import type { Files } from '../../src/files/files.ts'
import { FOR_APP, needsOwner } from '../../src/phone/allowed.ts'
import { ChatStore } from '../../src/store/chat-store.ts'

const model = (id: string, name: string, good: string[], state: DrawModel['state']): DrawModel =>
  ({ id, name, good, about: '', recipe: id, kind: 'other', bytes: 4e9, lora: true, state })

it('uses the last picture model and offers a compatible model and LoRA for a better look', async () => {
  const base = model('base', 'Base XL', [], 'here')
  const later = model('later', 'Later', ['Photorealistic images'], 'missing')
  const page = vi.fn(async (id: string, _text: string) => ({ offers: id === 'later' ? [{
    id: 'maker/film', name: 'Film', bytes: 8e7, fits: 'yes', terms: 'free', words: [], about: 'Movie lighting',
  }] : [] }))
  const draw = {
    lastWish: () => ({ modelId: 'base' }),
    storeState: async () => ({ models: [base], loras: [] }),
    picturePage: async () => ({ offers: [later] }),
    loraPage: page,
    look: async () => null,
    lookPicture: async () => null,
  } as unknown as Draw
  const store = new ChatStore(draw, async () => [], () => true)
  const list = await store.ask('chat', { what: 'loras', words: 'realistic' })
  // The words as they are, then without their ending, and then the same for the model that suits the look.
  expect(page.mock.calls.map((c) => c.slice(0, 2))).toEqual([['base', 'realistic'], ['base', 'realis'], ['later', 'realistic']])
  expect(list.text).toContain('Later (later) with Film (maker/film)')
  expect(list.text).toContain('Fits Later')
  expect(list.text.split('\n').length).toBeLessThanOrEqual(6)
  // Asked for a look, the cards of the pair stand there at once, each with its button.
  expect(list.cards).toMatchObject([{ id: 'maker/film' }, { id: 'later' }])
  const shown = await store.ask('chat', { what: 'loras', show: ['later', 'maker/film'] })
  expect(shown.cards).toMatchObject([{ id: 'later' }, { id: 'maker/film', model: { id: 'later' } }])
  expect(page).toHaveBeenCalledTimes(3)
  expect((await store.ask('other', { what: 'pictures', show: ['maker/film'] })).cards).toEqual([])
})

it('replays a card from the chat log and exposes only status and redraw to the phone', () => {
  const args = { callId: 'call', sessionId: 'chat', id: 'later' }
  const card = { id: 'later', what: 'pictures' as const, name: 'Later', bytes: 4e9, fits: 'Fits', about: 'Pictures' }
  const event: AppEvent = { type: 'tool.done', ...args, seq: 2, at: '', ok: true, output: 'Results', store: [card] }
  const answer: Message = { id: 'answer', role: 'assistant', text: '', thinking: '', state: 'streaming', at: '', steps: [{
    text: '', thinking: '', calls: [{ id: 'call', tool: 'store', input: {}, risk: 'read', state: 'running', summary: 'Look in the store', output: '' }],
  }] }
  expect(applyEvent([answer], JSON.parse(JSON.stringify(event)))[0]?.steps?.[0]?.calls[0]?.store).toEqual([card])
  expect(FOR_APP['shop.card']?.safeParse(args).success).toBe(true)
  expect(FOR_APP['shop.card.get']).toBeUndefined()
  expect(needsOwner('shop.card.draw', args)).toBe(false)
  expect(FOR_APP['voice.sounds']?.safeParse({ on: false }).success).toBe(true)
  expect(needsOwner('voice.sounds', { on: false })).toBe(false)
  expect(understand('store', JSON.stringify({ what: 'models', show: ['1', '2', '3', '4'] }), ['store']).input).toMatchObject({ show: ['1', '2', '3'] })
})

it('accepts a string containing one picture and passes exact installed selections and strength through', async () => {
  const raw = { name: 'The valley', subjects: ['A rider', 'A distant army'], prompt: 'Mist over the valley.', model: 'next', loras: [{ id: 'film', strength: 0.45 }] }
  const { tool, input } = understand('make_pictures', JSON.stringify(JSON.stringify(raw)), ['make_pictures'])
  const order = vi.fn<Artist['order']>().mockResolvedValue({ files: [{ id: 'f', name: 'Valley.png' } as never], model: 'Later', stopped: false, problem: null })
  const desk = new FileDesk({} as Files, 'chat', () => null, false, new Set(), null, { order })
  const result = await tool.run(input, { files: desk, signal: new AbortController().signal } as never)
  expect(order.mock.calls[0]?.[0]).toMatchObject({ model: 'next', loras: raw.loras, pictures: [{ name: raw.name, shows: 'A rider, A distant army, Mist over the valley.' }] })
  expect(result).toContain('Don\'t claim that it shows what was asked')
})

it('pins the direct video and refuses a search page for a video request', async () => {
  const board = new Beside(() => {})
  board.tell('chat', [])
  const desk = new BesideDesk(board, 'chat', { files: null, place: null, sees: false })
  const request = 'Open the video at the side'
  for (const url of ['https://www.youtube.com/results?search_query=bunny', 'https://example.test/search?q=bunny']) {
    await expect(desk.pin({ name: 'Bunny', url }, request)).rejects.toThrow('direct video address')
  }
  expect(board.parts('chat')).toEqual([])
  const url = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ'
  await desk.pin({ name: 'Bunny', url }, request)
  expect(board.parts('chat')).toMatchObject([{ part: { url } }])
})

it('tells how a picture is asked for only as the answer to the first call', async () => {
  const how = vi.fn(() => 'Nothing is drawn yet. Call make_pictures again.'), order = vi.fn<Artist['order']>()
  const desk = new FileDesk({} as Files, 'chat', () => null, false, new Set(), null, { order, how }, 'Draw me a harbour')
  for (const given of ['{"wish":"a harbour at night"}']) {
    const { tool, input } = understand('make_pictures', given, ['make_pictures'])
    expect(await tool.run(input, { files: desk, signal: new AbortController().signal } as never)).toContain('Nothing is drawn yet')
  }
  // Seen on 31 December 2026: a model wrote a fine description and sent it as the wish again. It was told how a second time, and then said it can't draw.
  order.mockResolvedValue({ files: [], problem: '', model: 'One' } as never)
  const again = understand('make_pictures', '{"wish":"Film still of a harbour at night, wet stones, lamps in the fog."}', ['make_pictures'])
  await again.tool.run(again.input, { files: desk, signal: new AbortController().signal } as never)
  expect(order.mock.calls[0]![0].pictures).toMatchObject([{ name: 'Harbour', shows: 'Film still of a harbour at night, wet stones, lamps in the fog.' }])
  expect(how).toHaveBeenNthCalledWith(1, 'chat', 'Draw me a harbour a harbour at night', undefined); expect(how).toHaveBeenCalledTimes(1)
  // What stands there before that is one line, and its fields say nothing of themselves.
  const [seen] = described(['make_pictures']); expect(JSON.stringify(seen).length).toBeLessThan(260); expect(Object.keys((seen!.function.parameters as { properties: object }).properties)).toEqual(['wish']); expect(seen!.function.parameters).toMatchObject({ additionalProperties: true })
})
it('speaks of the picture model that will draw', () => {
  const tags = howToDraw({ tags: true, words: false, models: ['a (Anime)'], loras: [] }), whole = howToDraw({ tags: false, words: true, models: ['z (Photos)', 'a (Anime)'], loras: ['film (Film)'] })
  expect(tags).toContain('comma-separated tags'); expect(tags).toContain('Readable lettering is unconfirmed'); expect(tags).not.toContain('Picture models here'); expect(tags).not.toContain('loras')
  expect(whole).toContain('short natural description'); expect(whole).toContain('quotation marks'); expect(whole).toContain('z (Photos); a (Anime)'); expect(whole).toContain('film (Film)')
})

it('looks for models that draw when the wish is one for pictures, and shows their cards at once', async () => {
  // Seen on 31 December 2026: "a model for anime pictures" was looked for among the models for chats, and three of those were shown.
  const asked: unknown[] = [], look = async (input: object) => { asked.push(input); return { text: '', cards: [] } }
  const desk = (request: string) => new FileDesk({} as Files, 'chat', () => null, false, new Set(), null, null, request, look)
  await desk('Can you fetch a model for anime pictures from the store?').store({ what: 'models', words: 'anime' })
  await desk('Find me a model that sees pictures').store({ what: 'models', words: 'vision' })
  await desk('A good model for code').store({ what: 'models', words: 'code' })
  expect(asked).toMatchObject([{ what: 'pictures' }, { what: 'models' }, { what: 'models' }])
  const anime = { ...model('anime', 'Anime XL', ['Anime and manga'], 'missing'), recipe: 'sdxl' }, photo = { ...model('photo', 'Photo XL', ['Realistic photos'], 'here'), recipe: 'sdxl' }
  const draw = { lastWish: () => null, storeState: async () => ({ models: [photo, anime], loras: [] }), picturePage: async () => ({ offers: [] }), lookPicture: async () => null } as unknown as Draw
  const store = new ChatStore(draw, async () => [], () => true)
  for (const words of ['anime', 'image generation model for anime pictures']) {
    const found = await store.ask(words, { what: 'pictures', words })
    expect(found.cards[0]).toMatchObject({ id: 'anime' }); expect(found.text.split('\n')[0]).toContain('Anime XL'); expect(found.text).toContain('with a download button now: Anime XL')
  }
})
