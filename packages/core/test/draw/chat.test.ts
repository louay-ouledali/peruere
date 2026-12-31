import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { DrawWish, Message, Session } from '@app/shared'
import { OFFERED } from '../../src/draw/list.ts'
import { Engine } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

/** The whole way: the AI of a chat asks for pictures, its model leaves the memory, the pictures come, and the model goes on by itself. */
const FAKE = path.join(import.meta.dirname, '..', 'fake-engine.mjs'), PROGRAM = process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli'
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
const small = { ...OFFERED[0]!, id: 'small', file: { ...OFFERED[0]!.file, name: 'small.gguf', bytes: 4 } }
let app: string, service: Service, states: string[]
let shelf: Shelf
let pictureDegrees: number | null, chatDegrees: number | null, memory: number, drawLimit: number | undefined, heatTime: number
const tags = { ...small, id: 'tags', name: 'Test anime model', recommended: 'anime' as const, file: { ...small.file, name: 'tags.gguf' }, wording: { tags: true, adds: 'safe, masterpiece', not: 'nsfw, blurry', steps: 28, guidance: 5 } }
const meter = (read: () => number | null) => ({ read: async () => read(), limit: 88, from: 'card' as const, close: () => {} })
const free = () => ({ ram: memory, reservable: memory })
const open = (): Service => new Service({
  folder: app, version: '0', shelf, readHardware: async () => LAPTOP,
  engine: new Engine(app, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] }), { free, thermometer: async () => meter(() => chatDegrees) }),
  draw: {
    updates: () => 'never', offered: [small, tags], limitMs: drawLimit,
    command: (_, args) => ({ program: process.execPath, args: [path.join(import.meta.dirname, 'stand-in.mjs'), ...args] }),
    thermometer: async () => pictureDegrees === null ? null : meter(() => pictureDegrees),
    free, memoryMs: 20, heatMs: 20, heatNow: () => (heatTime += 3_000),
  },
})
beforeEach(async () => {
  pictureDegrees = null; chatDegrees = 55; memory = 20e9; drawLimit = undefined; heatTime = 0
  app = mkdtempSync(path.join(tmpdir(), 'draws-')); writeFileSync(path.join(app, 'engine.exe'), ''); writeFileSync(path.join(app, 'm.gguf'), '')
  mkdirSync(path.join(app, 'draw', 'program'), { recursive: true }); writeFileSync(path.join(app, 'draw', 'program', PROGRAM), 'x')
  shelf = {
    catalog: () => CATALOG, models: () => [{ id: 'words', specId: 'dense-4b', name: 'words', files: [{ path: path.join(app, 'm.gguf'), bytes: 1, role: 'weights' as const }], bytes: 1, facts, downloaded: false, addedAt: '' }], addModels: async () => [], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null,
    engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder: app, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  service = open()
  await service.ready; states = []
})
afterEach(async () => { await service.close().catch(() => {}); rmSync(app, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
const model = (): void => { mkdirSync(path.join(app, 'draw', 'models', 'small'), { recursive: true }); writeFileSync(path.join(app, 'draw', 'models', 'small', 'small.gguf'), 'abcd') }
const until = async (ok: () => boolean | Promise<boolean>): Promise<void> => { for (let i = 0; i < 800; i++) { if (await ok()) return; states.push(service.engine.status.state); await new Promise((r) => setTimeout(r, 10)) } throw new Error('It took too long.') }
const begin = async (steps: unknown[]): Promise<Session> => { const s = await service.handlers['sessions.create']({ kind: 'chat', modelId: 'words' }); await service.handlers['chat.send']({ sessionId: s.id, text: `do ${JSON.stringify(steps)}` }); return s }
const end = async (s: Session): Promise<Message> => { await until(() => service.sessions.get(s.id).state === 'idle' && !service.chat.working(s.id)); return service.sessions.messages(s.id).at(-1)! }
const fox = (more = {}, all = 1): unknown => ['make_pictures', { pictures: Array.from({ length: all }, (_, i) => ({ title: `Der Fuchs ${i + 1}`, shows: 'a red fox in the snow, soft morning light, photo', ...more })) }]

const slowPicture: DrawWish = { text: 'a slow fox', modelId: 'small', width: 512, height: 512, steps: 4, guidance: 6, loras: [] }
const pictureDone = async () => {
  await until(async () => !(await service.draw.get()).now)
  return service.draw.get()
}
const drawing = () => until(async () => (await service.draw.get()).now?.doing === 'Drawing')
const loaded = async () => {
  model()
  await service.handlers['engine.start']({ modelId: 'words', contextTokens: 4096 })
  expect(service.engine.status.state).toBe('ready')
  return service.engine.loadedPlan!
}

it.each([
  ['user stop', null],
  ['time limit', 'too long'],
  ['program error', 'too little free memory'],
  ['memory recovered after the stop', 'almost out of memory'],
  ['card cooled after the stop', 'too hot'],
] as const)('restores the same plan once after %s', async (exit, reason) => {
  if (exit === 'time limit') {
    await service.close()
    drawLimit = 200
    service = open()
    await service.ready
  }
  const plan = await loaded(), start = vi.spyOn(service.engine, 'start')
  if (exit === 'card cooled after the stop') pictureDegrees = 95
  if (exit === 'memory recovered after the stop') {
    memory = 0
    service.onPush((topic, state) => {
      if (topic === 'draw' && (state as Awaited<ReturnType<typeof service.draw.get>>).now?.doing === 'Finishing up') memory = 20e9
    })
  }
  await service.draw.make({ ...slowPicture, text: exit === 'program error' ? 'no room' : slowPicture.text }, 2)
  if (exit === 'user stop') { await drawing(); service.draw.stop() }
  const result = await pictureDone()
  if (reason) expect(result.problem).toContain(reason)
  else expect(result.problem).toBeNull()
  expect(start).toHaveBeenCalledExactlyOnceWith(...plan)
  expect(service.engine.status).toMatchObject({ state: 'ready', modelId: 'words', contextTokens: 4096 })
})

it.each([
  ['memory', 'too little free memory'],
  ['heat', 'needs to cool down'],
] as const)('keeps the chat model unloaded while %s forbids restoring it', async (kind, reason) => {
  await loaded()
  const start = vi.spyOn(service.engine, 'start')
  if (kind === 'heat') pictureDegrees = 95
  await service.draw.make(slowPicture, 1)
  await drawing()
  if (kind === 'memory') memory = 0
  else chatDegrees = 95
  expect((await pictureDone()).problem).toContain(reason)
  expect(start).not.toHaveBeenCalled()
  expect(service.engine.status.state).toBe('stopped')
})

it.each(['unload', 'load'] as const)('honors a user %s while the picture is running', async (action) => {
  await loaded()
  const start = vi.spyOn(service.engine, 'start')
  await service.draw.make(slowPicture, 1)
  await drawing()
  if (action === 'unload') await service.handlers['engine.stop'](undefined)
  else await service.handlers['engine.start']({ modelId: 'words', contextTokens: 2048 })
  await pictureDone()
  expect(start).toHaveBeenCalledTimes(action === 'unload' ? 0 : 1)
  expect(service.engine.status).toMatchObject(action === 'unload' ? { state: 'stopped' } : { state: 'ready', contextTokens: 2048 })
})

it('ends an AI-initiated draw without retrying its chat load while memory is low', async () => {
  model()
  const start = vi.spyOn(service.engine, 'start')
  const s = await begin([[fox({ shows: 'a slow fox' })], 'RESULTS'])
  await drawing()
  memory = 0
  expect(await end(s)).toMatchObject({ state: 'failed', error: expect.stringContaining('chat model stayed unloaded') })
  expect(start).toHaveBeenCalledTimes(1)
  expect(service.engine.status.state).toBe('stopped')
})

it('draws what the AI asked for while its own model is away, and the answer goes on', async () => {
  model(); const m = await end(await begin([[fox({ shape: 'wide' }, 2)], 'RESULTS'])), [said] = JSON.parse(m.text) as string[]
  expect(m.files!.map((f) => [f.name, f.kind, f.from])).toEqual([['Der Fuchs 1.png', 'picture', 'ai'], ['Der Fuchs 2.png', 'picture', 'ai']])
  expect(said).toContain('Done. The user sees them'); expect(said).not.toContain('put away')
  // Its model was loaded, left, and came back without anybody doing something.
  expect(states).toContain('stopped'); expect(service.engine.status.state).toBe('ready')
  const { drawn, now } = await service.handlers['draw.get'](); expect(now).toBeNull(); expect(drawn[0]!.wish).toMatchObject({ width: 1216, height: 832, text: 'a red fox in the snow, soft morning light, photo' })
})
it('a chat reads nothing about drawing until it is called, and then how this picture model wants it', async () => {
  model(); const engine = service.engine as unknown as { chat: (...a: unknown[]) => Promise<unknown> }, real = engine.chat.bind(engine), read: string[] = []
  engine.chat = async (...a: unknown[]) => { const x = a[4] as { tools?: { function: { name: string } }[] }; read.push(JSON.stringify([a[0], (x.tools ?? []).filter((t) => t.function.name !== 'make_pictures')])); return real(...a) }
  const quiet = await end(await begin(['Good morning.'])); expect(quiet.text).toContain('Good morning'); expect(read.length).toBeGreaterThan(0)
  for (const r of read) { expect(r).not.toMatch(/make_pictures|begin_with|Lead with the subjects/) }
  const m = await end(await begin([[['make_pictures', { wish: 'a fox' }]], [fox()], 'RESULTS'])), said = JSON.parse(m.text) as string[]
  expect(said[0]).toContain('Nothing is drawn yet'); expect(said[0]).toContain('Lead with the subjects'); expect(said[1]).toContain('Done.'); expect(m.files).toHaveLength(1)
})
it('a model of tags is asked in tags: sentences are sent back once, while the chat model is still there', async () => {
  mkdirSync(path.join(app, 'draw', 'models', 'tags'), { recursive: true }); writeFileSync(path.join(app, 'draw', 'models', 'tags', 'tags.gguf'), 'abcd')
  const inTags = '1girl, 1boy, adult, upper body, holding hands, smile, cherry blossoms, sunset'
  const m = await end(await begin([[fox({ shows: 'A man and a woman stand closely together under the cherry trees.' })], [fox({ shows: inTags, not: 'rain' })], 'RESULTS'])), said = JSON.parse(m.text) as string[]
  expect(said[0]).toContain('Nothing is drawn yet'); expect(m.files).toHaveLength(1)
  const { drawn } = await service.handlers['draw.get'](); expect(drawn).toHaveLength(1)
  expect(drawn[0]!.wish).toMatchObject({ text: `${inTags}, safe, masterpiece`, not: 'rain, nsfw, blurry', steps: 28, guidance: 5 })
})
it('sentences are drawn as they are when they come a second time', async () => {
  mkdirSync(path.join(app, 'draw', 'models', 'tags'), { recursive: true }); writeFileSync(path.join(app, 'draw', 'models', 'tags', 'tags.gguf'), 'abcd')
  const m = await end(await begin([[fox()], [fox({ shows: 'A red fox sits in the deep snow.' })], 'RESULTS'])); expect(m.files).toHaveLength(1)
})
it('chooses the installed anime model even after a different model was last used', async () => {
  model()
  await end(await begin([[fox()], 'RESULTS']))
  mkdirSync(path.join(app, 'draw', 'models', 'tags'), { recursive: true }); writeFileSync(path.join(app, 'draw', 'models', 'tags', 'tags.gguf'), 'abcd')
  const tagged = '1girl, long hair, holding an umbrella, wet street, rainy night, backlight, reflections'
  const result = await end(await begin([[fox({ title: 'Anime scene', shows: 'A young woman crosses the street.' })], [fox({ shows: tagged })], 'RESULTS']))
  expect((JSON.parse(result.text) as string[])[1]).toContain('Picture model used:')
  expect((await service.handlers['draw.get']()).drawn[0]!.wish).toMatchObject({ modelId: 'tags', text: tagged + ', safe, masterpiece' })
})
it('the user stops it and calls the model back, and what is done stays', async () => {
  model(); const s = await begin([[fox({ shows: 'a slow fox' }, 3)], 'RESULTS'])
  await until(async () => (await service.handlers['draw.get']()).drawn.length === 1); expect((await service.handlers['draw.get']()).now).toMatchObject({ sessionId: s.id, left: 1 })
  await service.handlers['draw.stop'](); const m = await end(s), [said] = JSON.parse(m.text) as string[]
  expect(m.files).toHaveLength(1); expect(said).toContain('The user stopped it. 1 of 3 is done'); expect(service.engine.status.state).toBe('ready')
})
it('the AI hears why nothing came and can say it', async () => {
  model(); const m = await end(await begin([[fox({ shows: 'no room for a fox' })], 'RESULTS']))
  expect(m.files ?? []).toHaveLength(0); expect(m.steps![0]!.calls[0]).toMatchObject({ state: 'failed' }); expect((JSON.parse(m.text) as string[])[0]).toContain('too little free memory')
})
it('ends with the whole answer when that is stopped', async () => {
  model(); const s = await begin([[fox({ shows: 'a slow fox' }, 3)], 'RESULTS']); await until(async () => (await service.handlers['draw.get']()).now?.doing === 'Drawing')
  await service.handlers['chat.stop']({ sessionId: s.id }); await end(s); await until(async () => !(await service.handlers['draw.get']()).now); expect((await service.handlers['draw.get']()).drawn).toHaveLength(0)
})
it('begins with a picture of the chat, and is not offered without a model', async () => {
  const none = await end(await begin([[fox()], 'RESULTS'])); expect(none.steps![0]!.calls[0]!.state).toBe('failed'); expect((await service.handlers['draw.get']()).drawn).toHaveLength(0)
  model(); const s = await begin([[fox()], [['make_pictures', { pictures: [{ title: 'x', shows: 'x' }], loras: ['ink'] }]], [['make_pictures', { pictures: [{ title: 'Im Regen', shows: 'the same fox in the rain' }], begin_with: 'Der Fuchs 1.png', change: 0.4 }]], 'RESULTS'])
  const m = await end(s); expect(m.files!.map((f) => f.name)).toEqual(['Der Fuchs 1.png', 'Im Regen.png']); expect((await service.handlers['draw.get']()).drawn[0]!.wish.from).toMatchObject({ change: 0.4 }); expect((JSON.parse(m.text) as string[])[1]).toContain('There is no LoRA with the name ink')
})
/** The second of the pictures is being drawn, the first is done. */
const second = (left = 1): Promise<void> => until(async () => { const d = await service.handlers['draw.get'](); return d.drawn.length === 1 && d.now?.left === left && d.now.doing === 'Drawing' })
it('keeps only what is done when it is stopped while the second of three is being drawn', async () => {
  model(); const s = await begin([[fox({ shows: 'a slow fox' }, 3)], 'RESULTS']); await second()
  await service.handlers['draw.stop'](); const m = await end(s)
  expect(m.files!.map((f) => f.name)).toEqual(['Der Fuchs 1.png']); expect((await service.handlers['draw.get']()).drawn).toHaveLength(1); expect((JSON.parse(m.text) as string[])[0]).toContain('1 of 3 is done')
}, 60_000)
it('keeps the pictures and ends the answer when the model for words does not come back', async () => {
  model(); const s = await begin([[fox({ shows: 'a slow fox' }, 2)], 'RESULTS']); await second(0)
  rmSync(path.join(app, 'm.gguf')); rmSync(path.join(app, 'engine.exe'))
  const m = await end(s)
  expect(m.files).toHaveLength(2); expect(m.error).toBeTruthy(); expect(service.sessions.get(s.id).state).toBe('idle'); expect((await service.handlers['draw.get']()).now).toBeNull()
}, 60_000)
it('makes all pictures of one chat before another chat gets its answer', async () => {
  model(); const s = await begin([[fox({}, 3)], 'RESULTS']); await until(async () => !!(await service.handlers['draw.get']()).now)
  await expect(service.handlers['draw.make']({ wish: (await service.handlers['draw.get']()).now!.wish, count: 1 })).rejects.toThrow('A picture is being made already')
  const other = await service.handlers['sessions.create']({ kind: 'chat', modelId: 'words' }); await service.handlers['chat.send']({ sessionId: other.id, text: 'hello' })
  await until(() => !!service.sessions.get(other.id).waits); const m = await end(s); await end(other)
  expect(m.files).toHaveLength(3); expect((await service.handlers['draw.get']()).drawn).toHaveLength(3); expect(service.sessions.messages(other.id).at(-1)!.text).toContain('hello')
}, 60_000)
it('can be closed while it draws, and comes back with what was done', async () => {
  model(); const s = await begin([[fox({ shows: 'a slow fox' }, 3)], 'RESULTS']); await second()
  await service.close(); service = open(); await service.ready
  const d = await service.handlers['draw.get'](); expect(d.now).toBeNull(); expect(d.drawn).toHaveLength(1); expect(service.sessions.get(s.id).state).not.toBe('running')
}, 60_000)
it('draws what was typed into the message box, without a word from a model, and keeps both in the chat', async () => {
  model(); const s = await service.handlers['sessions.create']({ kind: 'chat', modelId: 'words' })
  const wish = { text: 'a red fox in the snow', modelId: 'small', width: 512, height: 512, steps: 4, guidance: 6, loras: [] }
  await service.handlers['draw.say']({ sessionId: s.id, wish, count: 2 }); const m = await end(s)
  expect(service.sessions.messages(s.id).map((x) => [x.role, x.text])).toEqual([['user', 'a red fox in the snow'], ['assistant', '']])
  expect(m).toMatchObject({ state: 'done' }); expect(m.stats!.by).toEqual([(await service.handlers['draw.get']()).drawn[0]!.model]); expect(m.files).toHaveLength(2); expect(m.steps![0]!.calls[0]).toMatchObject({ tool: 'make_pictures', state: 'done', summary: 'Draw 2 pictures' })
  await service.handlers['draw.say']({ sessionId: s.id, wish: { ...wish, text: 'a slow fox' }, count: 3 }); await until(async () => (await service.handlers['draw.get']()).drawn.length === 3)
  await service.handlers['chat.stop']({ sessionId: s.id }); const stopped = await end(s)
  expect(stopped).toMatchObject({ state: 'stopped' }); expect(stopped.files).toHaveLength(1)
}, 60_000)

it('a model that sees gets the picture with the answer of the tool, and one that does not hears nothing about having been away', async () => {
  model(); const blind = await end(await begin([[fox()], 'RESULTS'])), [said] = JSON.parse(blind.text) as string[]
  expect(said).toContain('this model sees no pictures'); expect(said).not.toContain('put away'); expect(said).not.toContain('haven\'t seen')
  const one = shelf.models()[0]!; shelf.models = () => [{ ...one, files: [...one.files, { path: path.join(app, 'm.gguf'), bytes: 1, role: 'vision' as const }] }]
  const chat = await begin([[fox()], 'RESULTS']), seen = await end(chat), [told] = JSON.parse(seen.text) as string[]
  expect(told).toContain('Look at it and compare with the wish')
  // Later in the chat what was drawn there can still be looked at.
  await service.handlers['chat.send']({ sessionId: chat.id, text: `do ${JSON.stringify([[['read_document', { file: 'Der Fuchs 1.png' }]], 'RESULTS'])}` })
  const later = await end(chat); expect((JSON.parse(later.text) as string[]).at(-1)).toContain('Here is Der Fuchs 1.png')
})
it('draws again by itself once for a question and then asks the user', async () => {
  model(); const one = (shows: string): unknown => [fox({ shows })]
  const chat = await begin([one('a red fox'), one('a red fox, sharp eyes'), one('a red fox, four legs'), 'RESULTS']), m = await end(chat)
  expect(m.files).toHaveLength(2); expect((JSON.parse(m.text) as string[])[2]).toContain('ask the user whether you should draw another one')
  // The user's next words count anew.
  await service.handlers['chat.send']({ sessionId: chat.id, text: `do ${JSON.stringify([one('a grey fox'), 'RESULTS'])}` }); expect((await end(chat)).files).toHaveLength(1)
})
