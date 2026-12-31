import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LIGHT, world, type World } from './mix/helpers.ts'
import type { Shelf } from '../src/shelf.ts'
import { stage, type Stage } from './talk/stage.ts'

describe('opening a page', () => {
  let w: World, pushes: unknown[]
  beforeEach(async () => { w = await world(); pushes = []; w.service.onPush((t, d) => { if (t === 'app.go') pushes.push(d) }) })
  afterEach(() => w.close())
  const here = () => w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT })

  it('is done by the app when that is all that was asked, without a model', async () => {
    const s = await here(), before = w.lightSeen.length
    await w.say(s.id, 'Um? Can you open the uh shop for me?')
    expect(w.lightSeen.length).toBe(before); expect(w.last(s.id).text).toBe('Here is the store.')
    expect(pushes).toEqual([{ page: 'store', sessionId: s.id, by: 'window' }]); expect(w.service.sessions.get(s.id).title).toContain('open the uh shop')
  })
  it('is left to the model in a project, and while an answer is written the message waits like every other', async () => {
    const p = await w.service.handlers['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w.project })
    w.light = async () => 'Which one do you mean?'
    await w.say(p.id, 'Open the shop'); expect(pushes).toEqual([]); expect(w.last(p.id).text).toBe('Which one do you mean?')
    const s = await here(); let go = (): void => {}; const held = new Promise<void>((done) => { go = done })
    w.light = async () => { await held; return 'Done.' }
    const first = w.say(s.id, 'Tell me about lamps'); await expect.poll(() => w.service.sessions.get(s.id).state).not.toBe('idle')
    const second = w.service.say(s.id, 'open the store', 'window').then(() => 'taken', (e: Error) => e.message)
    go(); await first; expect(await second).not.toContain('went wrong'); expect(pushes).toEqual([])
  })
  it('says on the phone when a page is only on the computer', async () => {
    const s = await here()
    await w.service.say(s.id, 'open the LoRAs', 'phone'); await w.idle(s.id)
    expect(w.last(s.id).text).toBe('You find the LoRAs at the computer, not on the phone.')
  })
  it('is a tool of its own for the model, which asks nobody, and one of the pages is the chat', async () => {
    const s = await here(); let n = 0
    w.light = async () => ([[['open_page', { page: 'the store' }]], [['open_page', { page: 'chat' }]], [['open_page', { page: 'garden' }]]] as never[])[n++] ?? 'There you are.'
    await w.say(s.id, 'Have a look around where the models are sold, and then come back')
    expect(pushes.map((p) => (p as { page: string }).page)).toEqual(['store', 'chat'])
    const said = w.last(s.id).steps!.map((x) => x.calls[0]!)
    expect(said[0]).toMatchObject({ state: 'done' }); expect(JSON.stringify(said[2])).toContain('Pages are chat, store')
  })
  it('is one more value of change_app for the model, which asks nobody', async () => {
    const s = await here(); let n = 0
    w.light = async () => (n++ ? 'There you are.' : [['change_app', { changes: [{ key: 'open', value: 'Shop' }] }]])
    await w.say(s.id, 'I would like to have a look around where the models are sold')
    expect(pushes).toEqual([{ page: 'store', sessionId: s.id, by: 'window' }]); expect(w.last(s.id).steps![0]!.calls[0]).toMatchObject({ state: 'done', output: 'Here is the store.' })
  })
})

describe('opening a page before there is any model', () => {
  let w: World
  afterEach(() => w.close())

  it('is done by the app all the same', async () => {
    const shelf = { catalog: () => [], models: () => [], engines: () => [], engineBuilds: () => [], bestEngine: () => null, downloads: () => [], onDownload: () => {}, close: async () => {} } as unknown as Shelf
    w = await world({ shelf }); await w.service.handlers['connections.remove']({ id: 'deepseek' })
    const pushes: unknown[] = []; w.service.onPush((t, d) => { if (t === 'app.go') pushes.push(d) })
    const s = await w.service.handlers['sessions.create']({ kind: 'chat' })
    expect(s.modelId).toBeNull()
    await w.say(s.id, 'Open the store')
    expect(w.last(s.id)).toMatchObject({ state: 'done', text: 'Here is the store.' })
    expect(pushes).toEqual([{ page: 'store', sessionId: s.id, by: 'window' }]); expect(w.lightSeen).toEqual([])
  })
})

describe('opening a page while talking', () => {
  let s: Stage
  afterEach(() => s.close())
  it('is said by the app', async () => {
    s = stage(); await s.start(); s.say('Open the shop')
    await s.until(() => s.pieces.some((p) => p.text === 'Here is the store.'))
    expect(s.pushes.find(([t]) => t === 'app.go')![1]).toMatchObject({ page: 'store', by: 'voice', talk: 't' })
    expect(s.events().filter((e) => e.type === 'answer.step')).toEqual([])
  })
})
