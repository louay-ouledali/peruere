import { once } from 'node:events'
import { WebSocket } from 'ws'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LiveApi, LiveValue } from '@app/shared'
import { PROTOCOL, serve } from '../../src/server/server.ts'
import { FOR_APP } from '../../src/phone/allowed.ts'
import { LiveValues, type ValueSources } from '../../src/live/values.ts'
import { LiveWatch } from '../../src/live/watch.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

it('reads only the requested sources and keeps slow readings for 30 seconds', async () => {
  let now = 0
  const sources: ValueSources = {
    platform: 'win32', now: () => now, wait: vi.fn(async () => {}),
    cpus: vi.fn().mockReturnValueOnce([{ times: { user: 10, idle: 20, nice: 0, sys: 0, irq: 0 } }])
      .mockReturnValueOnce([{ times: { user: 35, idle: 95, nice: 0, sys: 0, irq: 0 } }]),
    freemem: () => 300, totalmem: () => 1_000,
    onCard: vi.fn(() => false), heat: vi.fn(() => 54), cardUse: vi.fn(async () => 55), modelRam: () => null,
    disk: vi.fn(async () => ({ blocks: 10, bfree: 4, bsize: 100 })), battery: vi.fn(() => 'none' as const),
  }
  const values = new LiveValues(sources)
  expect(await values.read(['ram'])).toEqual({ ram: { value: 700, unit: 'bytes', of: 1_000 } })
  expect(sources.cpus).not.toHaveBeenCalled()
  expect(sources.disk).not.toHaveBeenCalled()
  expect(sources.onCard).not.toHaveBeenCalled()
  const readings = await values.read(['processor_use', 'processor_heat', 'card_heat', 'card_use', 'disk', 'battery', 'model_ram'])
  expect(readings).toMatchObject({
    processor_use: { value: 25, unit: 'percent' },
    processor_heat: { value: null, why: "Windows doesn't give apps the processor's temperature." },
    card_heat: { value: null, why: 'No model is on the card now, and asking would wake it.' },
    card_use: { value: null }, model_ram: { value: null },
    disk: { value: 600, of: 1_000, unit: 'bytes' }, battery: { value: null, why: 'This computer has no battery.' },
  })
  expect(sources.wait).toHaveBeenCalledWith(300)
  expect(sources.heat).not.toHaveBeenCalled()
  expect(sources.cardUse).not.toHaveBeenCalled()
  now = 29_999
  await values.read(['battery', 'disk'])
  expect(sources.disk).toHaveBeenCalledTimes(1)
  expect(sources.battery).toHaveBeenCalledTimes(1)
  now++
  await values.read(['battery', 'disk'])
  expect(sources.disk).toHaveBeenCalledTimes(2)
  expect(sources.battery).toHaveBeenCalledTimes(2)
})

const part = (id: string, key: LiveValue): LiveApi['live.want']['in']['parts'][number] => ({ id, show: [key], name: id, warnAt: 50 })

it('has no timer without a wish and drops what a disconnected window wanted', async () => {
  vi.useFakeTimers()
  const read = vi.fn(async () => ({})), push = vi.fn()
  const watch = new LiveWatch({ read, now: Date.now, push, warn: vi.fn(), error: vi.fn() })
  const a = {}, b = {}
  try {
    expect(vi.getTimerCount()).toBe(0)
    watch.want(a, [part('a', 'ram')])
    watch.want(b, [part('b', 'disk')])
    expect(vi.getTimerCount()).toBe(1)
    await vi.advanceTimersByTimeAsync(2_000)
    expect(read).toHaveBeenLastCalledWith(['ram', 'disk'])
    watch.want(a, [part('a', 'processor_use')])
    watch.want(b, [])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(read).toHaveBeenLastCalledWith(['processor_use'])
    watch.want(a, [])
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(4_000)
    // One at once for the first wish, then one every two seconds.
    expect(push).toHaveBeenCalledTimes(3)
    expect(FOR_APP['live.want']).toBeUndefined()
  } finally { watch.close(); vi.useRealTimers() }
})

it('skips an interval while a reading is still running', async () => {
  vi.useFakeTimers()
  let finish!: () => void
  const pending = new Promise<void>((resolve) => { finish = resolve })
  const read = vi.fn(async () => { await pending; return {} }), push = vi.fn()
  const watch = new LiveWatch({ read, now: Date.now, push, warn: vi.fn(), error: vi.fn() })
  const window = {}
  try {
    watch.want(window, [part('disk', 'disk')])
    await vi.advanceTimersByTimeAsync(6_000)
    expect(read).toHaveBeenCalledTimes(1)
    watch.want(window, [])
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(push).not.toHaveBeenCalled()
  } finally { watch.close(); vi.useRealTimers() }
})

it('warns once, then again after five good percentage points', async () => {
  vi.useFakeTimers()
  let ram = 50, battery = 50
  const warn = vi.fn()
  const watch = new LiveWatch({
    read: async () => ({ ram: { value: ram * 2, of: 200, unit: 'bytes' }, battery: { value: battery, unit: 'percent' } }),
    now: Date.now, push: vi.fn(), warn, error: vi.fn(),
  })
  try {
    watch.want({}, [part('ram', 'ram'), part('battery', 'battery')])
    await vi.advanceTimersByTimeAsync(4_000)
    expect(warn.mock.calls.map((c) => c[1])).toEqual(['ram', 'battery'])
    ram = 46; battery = 54
    await vi.advanceTimersByTimeAsync(2_000)
    ram = 50; battery = 50
    await vi.advanceTimersByTimeAsync(2_000)
    expect(warn).toHaveBeenCalledTimes(2)
    ram = 45; battery = 55
    await vi.advanceTimersByTimeAsync(2_000)
    ram = 51; battery = 49
    await vi.advanceTimersByTimeAsync(2_000)
    expect(warn).toHaveBeenCalledTimes(4)
  } finally { watch.close(); vi.useRealTimers() }
})

it('takes the limit of the disk as what is left in GB', async () => {
  vi.useFakeTimers()
  const gb = 2 ** 30, warn = vi.fn()
  let left = 40
  const watch = new LiveWatch({ read: async () => ({ disk: { value: (500 - left) * gb, of: 500 * gb, unit: 'bytes' } }), now: Date.now, push: vi.fn(), warn, error: vi.fn() })
  try {
    watch.want({}, [{ ...part('disk', 'disk'), warnAt: 5 }])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(warn).not.toHaveBeenCalled()
    left = 4.5
    await vi.advanceTimersByTimeAsync(4_000)
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]!.slice(1)).toEqual(['disk', 4.5])
  } finally { watch.close(); vi.useRealTimers() }
})

describe('live parts in chat', () => {
  let w: World, now: Date
  beforeEach(async () => {
    now = new Date(2026, 11, 26, 7)
    w = await world({
      still: { idleMs: () => null, plugged: () => null, full: () => null },
      live: { platform: 'win32', onCard: () => true, heat: () => 54, cardUse: async () => 12 },
      schedules: { now: () => now, every: 0 },
    })
  })
  afterEach(async () => { await w?.close() })

  const chat = async (kind: 'chat' | 'work' = 'chat'): Promise<string> => {
    const handlers = w.service.handlers
    const { id } = await handlers['sessions.create']({ kind, modelId: LIGHT })
    handlers['side.tell']({ sessionId: id, parts: [] })
    return id
  }
  const play = (...steps: [string, unknown][]): void => { w.light = async (s) => steps[s.results.length] ? [steps[s.results.length]!] : 'Done.' }
  const calls = (id: string) => w.last(id).steps?.flatMap((step) => step.calls) ?? []
  const names = () => w.lightSeen.at(-1)?.extras.tools?.map((t) => t.function.name)
  const parts = (id: string) => w.service.beside.parts(id).map((p) => p.part)

  it('reads now, omits processor heat from the side, and replaces the same first value', async () => {
    const id = await chat()
    play(
      ['computer_now', { what: ['card_heat'] }],
      ['computer_now', { what: ['processor_heat'], keep: true }],
      ['computer_now', { what: ['processor_heat', 'card_heat'], keep: true }],
      ['computer_now', { what: ['card_heat', 'card_use'], keep: true, warn_at: 70 }],
      ['see_side', {}],
      ['computer_now', { what: ['card_heat'], warn_at: 70 }],
      ['computer_now', { what: ['processor_heat', 'ram'], keep: true, warn_at: 80 }],
    )
    await w.say(id, 'Check the computer.')
    const [read, unavailable, kept, again, listed, bad, other] = calls(id)
    expect(read?.output).toContain('Graphics card: 54 °C')
    expect(read?.output).toContain('offer it in one short sentence')
    expect(unavailable?.output).toContain("Windows doesn't give apps")
    expect(unavailable?.output).not.toContain('stands beside')
    expect(kept?.output).toContain('stands beside')
    expect(again?.output).toContain('stands beside')
    expect(listed?.output).toContain('live: Graphics card')
    expect(bad?.output).toContain('Use keep and warn_at together.')
    expect(other?.output).toContain('nothing can warn about it')
    expect(parts(id)).toMatchObject([{ kind: 'live', live: { kind: 'values', show: ['card_heat', 'card_use'], warnAt: 70 } }])
  })

  it('offers the tool on the phone and leaves it out of work and independent runs', async () => {
    const id = await chat()
    play(['computer_now', { what: ['card_heat'], keep: true }])
    await w.service.say(id, 'Check the card.', 'phone')
    await w.idle(id)
    expect(calls(id)[0]?.output).toContain('This chat has no side.')
    expect(parts(id)).toEqual([])
    play()
    await w.say(await chat('work'), 'Check the computer.')
    expect(names()).not.toContain('computer_now')
    for (const from of ['chat', 'schedule'] as const) {
      await w.service.say(id, 'Check the computer.', from, undefined, from === 'schedule' ? { id: 'later', title: 'Later' } : undefined)
      await w.idle(id)
      expect(names()).not.toContain('computer_now')
    }
  })

  it('pins a short countdown, keeps it after ringing, and unpins it on pause or removal', async () => {
    const id = await chat()
    play(['remind_me', { text: 'Tea', in_minutes: 5 }], ['see_side', { part: 1 }], ['remind_me', { text: 'Call', in_minutes: 15 }])
    await w.say(id, 'Set two reminders.')
    const [tea, call] = parts(id)
    expect(tea).toMatchObject({ name: 'Tea', live: { kind: 'countdown', from: now.toISOString() } })
    expect(calls(id)[0]?.output).toContain('A countdown stands beside the chat.')
    expect(calls(id)[1]?.output).toContain('Time left:')
    const jobs = w.service.schedules.list(), teaJob = jobs.find((s) => s.title === 'Tea')!, callJob = jobs.find((s) => s.title === 'Call')!
    now = new Date(teaJob.next!)
    await w.service.schedules.tick()
    expect(parts(id)).toContainEqual(tea)
    await w.service.handlers['schedules.change']({ id: callJob.id, on: false })
    expect(parts(id)).not.toContainEqual(call)
    await w.service.handlers['schedules.remove']({ id: teaJob.id })
    expect(parts(id)).toEqual([])
  })

  it('stops a timer that is taken away, and takes seconds', async () => {
    const id = await chat()
    play(['remind_me', { text: 'Eggs', in_minutes: 1.5 }])
    await w.say(id, '90 seconds, please.')
    expect(Date.parse(w.service.schedules.list()[0]!.next!) - now.getTime()).toBeLessThanOrEqual(91_000)
    expect(Date.parse(w.service.schedules.list()[0]!.next!) - now.getTime()).toBeGreaterThanOrEqual(90_000)
    play(['unpin_beside', { part: 1 }])
    await w.say(id, 'Stop the timer.')
    expect(calls(id)[0]?.output).toBe("Took Eggs away. Its reminder won't come any more.")
    expect(w.service.schedules.list()).toEqual([]); expect(parts(id)).toEqual([])
  })

  it('skips the countdown for tomorrow beyond 24 hours, repeating reminders and the phone', async () => {
    const id = await chat()
    play(['remind_me', { text: 'Tomorrow', day: 'tomorrow', time: '10:00' }], ['remind_me', { text: 'Daily', repeat: 'days', time: '10:00' }])
    await w.say(id, 'Set reminders.')
    expect(w.service.schedules.list()).toHaveLength(2)
    expect(parts(id)).toEqual([])
    play(['remind_me', { text: 'Phone', in_minutes: 5 }])
    await w.service.say(id, 'Set a timer.', 'phone')
    await w.idle(id)
    expect(w.service.schedules.list()).toHaveLength(3)
    expect(parts(id)).toEqual([])
  })

  it('removes the wish when a window disconnects', async () => {
    const door = await serve(w.service), want = vi.spyOn(w.service.live, 'want')
    const window = new WebSocket(`ws://127.0.0.1:${door.port}`, [PROTOCOL, `key.${door.key}`])
    try {
      await once(window, 'open')
      const reply = once(window, 'message')
      window.send(JSON.stringify({ id: 1, method: 'live.want', params: { parts: [part('gpu', 'card_heat')] } }))
      const [frame] = await reply
      expect(JSON.parse(String(frame))).toMatchObject({ id: 1, ok: true })
      const line = want.mock.calls[0]![0]
      expect(w.service.live.wants(line)).toBe(true)
      window.close()
      await w.until(() => !w.service.live.wants(line))
      expect(want).toHaveBeenLastCalledWith(line, [])
    } finally { window.terminate(); await door.close(); want.mockRestore() }
  })
})
