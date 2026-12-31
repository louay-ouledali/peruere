import { afterEach, expect, it, vi } from 'vitest'
import { voiceCue } from '../src/renderer/src/voice/cue.ts'

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

it('plays two soft rising notes for talk and one lower tick for dictation before releasing capture', async () => {
  vi.useFakeTimers()
  const notes: { hz: number; endsAt: number }[] = [], peaks: number[] = []
  const close = vi.fn(async () => {})
  class Audio {
    state = 'running'
    currentTime = 0
    destination = {}
    close = close
    async resume() {}
    createGain() {
      return { connect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime(value: number) { peaks.push(value) }, exponentialRampToValueAtTime() {} } }
    }
    createOscillator() {
      return {
        frequency: { value: 0 }, onended: undefined as (() => void) | undefined, connect(gain: { connect(): void }) { return gain }, start() {},
        stop(at: number) {
          notes.push({ hz: this.frequency.value, endsAt: at })
          setTimeout(() => this.onended?.(), at * 1000)
        },
      }
    }
  }
  vi.stubGlobal('AudioContext', Audio)
  const capture = vi.fn()
  const begins = voiceCue('talk', true).then(capture)
  await vi.advanceTimersByTimeAsync(350)
  expect(capture).not.toHaveBeenCalled()
  await vi.runAllTimersAsync()
  await begins
  expect(notes.map((n) => n.hz)).toEqual([440, 587])
  expect(notes.at(-1)?.endsAt).toBeCloseTo(0.365)
  const dictate = voiceCue('dictate', true)
  await vi.runAllTimersAsync()
  await dictate
  expect(notes.at(-1)).toMatchObject({ hz: 180, endsAt: 0.135 })
  expect(peaks.filter(Boolean)).toEqual([0.1, 0.1, 0.1])
  await voiceCue('talk', false)
  expect(close).toHaveBeenCalledTimes(2)
})
