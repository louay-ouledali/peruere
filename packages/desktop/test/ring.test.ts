import { beforeAll, expect, it, vi } from 'vitest'
import type { Live } from '@app/shared'
import type { Thing } from '../src/renderer/src/lib/shelf.ts'

// In a file of its own: the bell is started once in the app, and the tests of live parts start it too.
let shelf: typeof import('../src/renderer/src/lib/shelf.ts')
const until = new Date(2030, 0, 1, 12, 30)
const countdown = (scheduleId: string): Live => ({ kind: 'countdown', scheduleId, from: new Date(2030, 0, 1, 12).toISOString(), until: until.toISOString() })
const thing = (id: string, value: Live, name = id): Thing => ({ id, place: 'side', is: { kind: 'live', live: value }, by: 'ai', name })

beforeAll(async () => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
  vi.stubGlobal('window', { bridge: { side: {} }, addEventListener: () => {} })
  vi.stubGlobal('addEventListener', () => {})
  vi.stubGlobal('document', Object.assign(new EventTarget(), { visibilityState: 'visible', documentElement: { dataset: {} } }))
  shelf = await import('../src/renderer/src/lib/shelf.ts')
})

it('tries blocked audio on a gesture only for a timer that is still there', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(until.getTime() - 1_000)
  shelf.useShelf.setState({}, true)
  const events = new EventTarget(), listen = events.addEventListener.bind(events)
  const addListener = vi.spyOn(globalThis, 'addEventListener').mockImplementation(listen)
  const start = vi.fn(), resume = vi.fn()
  const audio = {
    state: 'suspended', currentTime: 0, destination: {},
    resume,
    createOscillator: () => ({ frequency: { value: 0 }, start, stop: vi.fn(), connect: vi.fn() }),
    createGain: () => ({ gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() }),
  }
  // Both timers try it once by themselves, then the first touch.
  for (let i = 0; i < 3; i++) resume.mockRejectedValueOnce(new Error('Audio is blocked'))
  resume.mockImplementation(async () => { audio.state = 'running' })
  vi.stubGlobal('AudioContext', class { constructor() { return audio } })
  try {
    const { followRing } = await import('../src/renderer/src/lib/ring.ts')
    shelf.pinned('first', thing('timer', countdown('schedule')))
    shelf.pinned('first', thing('gone', countdown('removed schedule')))
    followRing()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(start).not.toHaveBeenCalled()
    events.dispatchEvent(new Event('pointerdown'))
    await vi.advanceTimersByTimeAsync(0)
    expect(start).not.toHaveBeenCalled()
    await shelf.takeAway('first', 'gone')
    events.dispatchEvent(new Event('keydown'))
    await vi.advanceTimersByTimeAsync(0)
    expect(start).toHaveBeenCalledTimes(2)
    events.dispatchEvent(new Event('pointerdown'))
    await vi.advanceTimersByTimeAsync(0)
    expect(start).toHaveBeenCalledTimes(2)
  } finally {
    shelf.useShelf.setState({}, true)
    addListener.mockRestore()
    vi.useRealTimers()
  }
})
