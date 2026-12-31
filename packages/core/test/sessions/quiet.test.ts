import { describe, expect, it, vi } from 'vitest'
import { COOL, quiet, QUIET_MS, type Held, type QuietState } from '../../src/sessions/quiet.ts'
import { LIGHT, world } from '../mix/helpers.ts'

const FINE: QuietState = { model: 'g', busy: false, talk: false, quietMs: QUIET_MS, plugged: true, saving: false, heat: 48, short: false, full: false, quietTime: false }

describe('the gate of quiet work', () => {
  it('opens when nothing holds it back, also when the power mode is not known', () => { expect(quiet(FINE)).toBe('go'); expect(quiet({ ...FINE, saving: null })).toBe('go') })
  it('takes a card that can’t be read as fine where it is told to, and never a hot one', () => { expect(quiet({ ...FINE, heat: null, blind: true })).toBe('go'); expect(quiet({ ...FINE, heat: COOL, blind: true })).toEqual({ not: 'hot' }) })
  const cases: [Held, Partial<QuietState>][] = [
    ['no-model', { model: null }], ['busy', { busy: true }], ['talk', { talk: true }], ['recent', { quietMs: QUIET_MS - 1 }], ['battery', { plugged: false }], ['battery', { plugged: null }], ['saving', { saving: true }],
    ['hot', { heat: COOL }], ['hot', { heat: null }], ['memory', { short: true }], ['full', { full: true }], ['full', { full: null }], ['quiet-time', { quietTime: true }],
  ]
  for (const [why, set] of cases) it(`stays shut for ${JSON.stringify(set)}`, () => { expect(quiet({ ...FINE, ...set })).toEqual({ not: why }) })
})

describe('in the running app', () => {
  it('opens only after three minutes without a message, shuts when the model goes, and loads nothing', async () => {
    let quietMs = 0
    const w = await world({ quietSenses: () => ({ ...(quietMs ? { quietMs } : {}), plugged: true, saving: false, heat: 40, full: false, short: false, quietTime: false }) })
    try {
      // A start of the app counts as use.
      expect(w.service.quietNow()).toEqual({ not: 'recent' })
      const chat = await w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT }); await w.say(chat.id, 'Hello')
      expect(w.service.quietNow()).toEqual({ not: 'recent' })
      quietMs = QUIET_MS; expect(w.service.quietNow()).toBe('go')
      // Unloaded: quiet work ends with it, and a tick asks the model nothing.
      w.service.engine.status.state = 'stopped'; expect(w.service.quietNow()).toEqual({ not: 'no-model' })
      const n = w.lightSeen.length; w.service.quietTick(); expect(w.lightSeen).toHaveLength(n)
    } finally { await w.close() }
  })
})

describe('the battery', () => {
  it('lets the model go after three minutes without work, and counts the setting alone when plugged in', async () => {
    let plugged = false
    const w = await world({ still: { idleMs: () => 0, plugged: () => plugged, full: () => false } })
    try {
      let stops = 0
      w.service.engine.stop = async () => { stops++ }
      const chat = await w.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT }); await w.say(chat.id, 'Hello'); await w.service.ready
      vi.useFakeTimers()
      // What tells the app to count again, as every change of the engine does.
      w.service.engine.onChange?.(w.service.engine.status)
      await vi.advanceTimersByTimeAsync(3 * 60_000); expect(stops).toBe(1)
      plugged = true; w.service.engine.status.state = 'answering'; w.service.engine.onChange?.(w.service.engine.status); w.service.engine.status.state = 'ready'; w.service.engine.onChange?.(w.service.engine.status)
      await vi.advanceTimersByTimeAsync(9 * 60_000); expect(stops).toBe(1)
      await vi.advanceTimersByTimeAsync(60_000); expect(stops).toBe(2)
    } finally { vi.useRealTimers(); await w.close() }
  })
})
