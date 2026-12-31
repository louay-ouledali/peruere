import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CardState } from '@app/shared'
import type { Kept } from '../../src/auto/card.ts'
import { ALONE_MS } from '../../src/auto/tries.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

let w: World
beforeEach(async () => {
  w = await world({
    tries: { every: 0, look: 10, settle: 1 },
    trySenses: {
      quick: () => ({ on: true, model: LIGHT, plugged: true, idleMs: ALONE_MS, full: false, busy: false, unloadMs: 1_000, heat: 40 }),
      dark: async () => false, card: async () => 0, faults: async () => ({ known: true, at: null }),
    },
  })
})
afterEach(async () => { await w.close() })

const h = () => w.service.handlers
const state = async (): Promise<CardState> => h()['cards.get']()
const kept = (): Kept => w.service.preferences.keep<Kept>('model cards') ?? { cases: [], grades: [] }
const line = async (area: string) => (await state()).cards.find((c) => c.modelId === LIGHT)?.lines.find((l) => l.area === area)
const chat = (unkept = false) => h()['sessions.create']({ kind: 'chat', modelId: LIGHT, ...(unkept ? { unkept: true as const } : {}) })
const hold = (signal: AbortSignal): Promise<string> => new Promise((_, reject) => {
  if (signal.aborted) reject(signal.reason)
  else signal.addEventListener('abort', () => reject(signal.reason), { once: true })
})

describe('model cards', () => {
  it('keeps numbers from a normal answer and samples the existing meter', async () => {
    const s = await chat()
    w.light = async () => {
      w.service.meter()
      w.service.engine.onHeat?.(54, 87)
      w.service.engine.onHeat?.(51, 87)
      return 'Private reply'
    }
    await w.say(s.id, 'Private question')
    expect(kept().cases).toEqual([expect.objectContaining({
      model: LIGHT, tokens: 50, readPerSecond: 1000, writePerSecond: 50,
      ramFreeLeast: expect.any(Number), heatMost: 54, heatLimit: 87,
    })])
    expect(JSON.stringify(kept())).not.toContain('Private')
    expect(JSON.stringify(kept())).not.toContain(s.id)
    expect((await line('speed'))?.sure).toBe('little')
  })

  it('keeps no case for an unkept chat or with learning turned off', async () => {
    await w.say((await chat(true)).id, 'Private question')
    h()['settings.set']({ learns: false })
    await w.say((await chat()).id, 'Another question')
    expect(kept().cases).toEqual([])
  })

  it('starts fresh when the engine version changes', async () => {
    const s = await chat()
    w.service.engineInUse = 'first'
    w.light = async () => { w.service.meter(); return 'First answer' }
    await w.say(s.id, 'First question')
    expect((await line('memory'))?.sure).toBe('little')
    w.service.engineInUse = 'second'
    w.light = async () => 'Second answer'
    await w.say(s.id, 'Second question')
    expect(kept().cases[0]?.setup).not.toBe(kept().cases[1]?.setup)
    expect((await line('memory'))?.sure).toBe('nothing')
  })

  it('runs sections in order and stops an unfinished case immediately', async () => {
    const progress: CardState['test'][] = []
    const off = w.service.onPush((topic, value) => {
      if (topic === 'cards') progress.push((value as CardState).test)
    })
    let active: AbortSignal | undefined
    w.light = async (_seen, signal) => {
      if ((await state()).test?.area === 'tools') { active = signal; return hold(signal) }
      return '1'
    }
    try {
      h()['cards.test']({ modelId: LIGHT, areas: ['memory', 'tools'] })
      await w.until(() => active !== undefined)
      expect(progress).toContainEqual({ modelId: LIGHT, area: 'memory', done: 8, of: 8, next: ['tools'] })
      expect((await state()).test).toMatchObject({ area: 'tools', done: 0, next: [] })
      h()['cards.stop']()
      expect(active?.aborted).toBe(true)
      expect(await state()).toMatchObject({ test: null, problem: 'You stopped the test.' })
      await w.until(() => !w.service.testingCard)
      expect(kept().cases).toHaveLength(8)
      expect(kept().cases.every((c) => c.ramFreeLeast !== undefined && c.calls === undefined)).toBe(true)
    } finally { off() }
  })

  it('refuses to start beside an answer', async () => {
    const s = await chat()
    let active = false
    w.light = async (_seen, signal) => { active = true; return hold(signal) }
    await h()['chat.send']({ sessionId: s.id, text: 'Wait here' })
    await w.until(() => active)
    expect(() => h()['cards.test']({ modelId: LIGHT, areas: ['memory'] })).toThrow(/current answer/)
    h()['chat.stop']({ sessionId: s.id })
    await w.idle(s.id)
  })

  it('uses the quiet hook for the least known eligible area', async () => {
    vi.spyOn(w.service.trust, 'done').mockReturnValue(true)
    const off = w.service.onPush((topic) => {
      if (topic === 'cards' && kept().cases.length) void w.service.tries.stop()
    })
    try { await w.service.tries.tick() } finally { off() }
    expect(kept().cases).toEqual([expect.objectContaining({ own: true, ramFreeLeast: expect.any(Number) })])
    expect((await line('speed'))?.sure).toBe('nothing')
    expect((await line('heat'))?.sure).toBe('nothing')
  })

  it('replaces a grade and asks the original model for its own grade later', async () => {
    const s = await chat()
    await w.say(s.id, 'My question')
    await h()['sessions.update']({ id: s.id, modelId: 'm2' })
    await h()['cards.grade']({ sessionId: s.id, stars: 2 })
    await h()['cards.grade']({ sessionId: s.id, stars: 4 })
    expect(kept().grades).toEqual([expect.objectContaining({ model: LIGHT, user: 4, own: null })])
    expect(JSON.stringify(kept())).not.toContain(s.id)
    vi.spyOn(w.service.trust, 'done').mockReturnValue(true)
    w.light = async (seen) => {
      expect(seen.order).toContain('My question')
      expect(seen.order).toContain(w.last(s.id).text)
      expect(seen.order).toContain('Answer with the number only.')
      return '5'
    }
    const off = w.service.onPush((topic) => {
      if (topic === 'cards' && kept().grades[0]?.own !== null) void w.service.tries.stop()
    })
    try { await w.service.tries.tick() } finally { off() }
    expect(kept().grades).toEqual([expect.objectContaining({ model: LIGHT, user: 4, own: 5 })])
    expect(w.service.preferences.keep('card grade queue')).toEqual([])
  })

  it('removes a model’s observations and pending grades when the model is removed', async () => {
    const s = await chat()
    await w.say(s.id, 'My question')
    await h()['cards.grade']({ sessionId: s.id, stars: 3 })
    await h()['models.remove']({ id: LIGHT, deleteFiles: false })
    expect(kept()).toEqual({ cases: [], grades: [] })
    expect(w.service.preferences.keep('card grade queue')).toEqual([])
  })
})
