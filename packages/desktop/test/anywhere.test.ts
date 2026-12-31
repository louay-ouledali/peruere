import { beforeEach, describe, expect, it, vi } from 'vitest'

const asked: string[] = [], said: { state: string; problem?: string }[] = [], put: string[] = []
let press: (what: string) => void = () => {}, open: () => void = () => {}, ends = async (): Promise<void> => {}
const dropped = vi.fn()
vi.mock('../src/renderer/src/lib/client.ts', () => ({ client: { ask: async (m: string) => { asked.push(m); return m === 'voice.finish' ? { text: 'Hello there' } : {} }, on: () => () => {} } }))
vi.mock('../src/renderer/src/lib/store.ts', () => ({ useApp: { getState: () => ({ open: null }) } }))
vi.mock('../src/renderer/src/lib/format.ts', () => ({ wrong: (e: Error) => e.message }))
vi.mock('../src/renderer/src/voice/state.ts', () => ({ refreshVoice: async () => {}, useVoice: { getState: () => ({ taken: false, status: { settings: { model: 'm', microphone: null }, models: [{ id: 'm', state: 'ready' }] } }) } }))
vi.mock('../src/renderer/src/voice/recorder.ts', () => ({ record: () => new Promise((done) => { open = () => done({ end: () => ends(), drop: dropped }) }) }))
const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 10))

beforeEach(async () => {
  vi.resetModules(); asked.length = said.length = put.length = 0; dropped.mockClear(); ends = async () => {}
  vi.stubGlobal('document', { hasFocus: () => false }); vi.stubGlobal('localStorage', { getItem: () => '' })
  vi.stubGlobal('window', { bridge: { dictate: { onPress: (f: typeof press) => { press = f }, now: (x: { state: string }) => said.push(x), put: (t: string) => put.push(t), loud: () => {}, key: async () => '' } } })
  ;(await import('../src/renderer/src/voice/anywhere.ts')).followDictation()
})
describe('speaking into other programs', () => {
  it('writes what was said', async () => { press('start'); await settle(); open(); await settle(); press('finish'); await settle(); expect(put).toEqual(['Hello there ']); expect(asked).toEqual(['voice.start', 'voice.finish']) })
  it('ends when the key comes again before it listens', async () => {
    press('start'); await settle(); press('start'); open(); await settle()
    expect(said.at(-1)).toEqual({ state: 'idle' }); expect(dropped).toHaveBeenCalledTimes(1); expect(asked).toEqual(['voice.start', 'voice.stop']); expect(put).toEqual([])
    press('start'); await settle(); open(); await settle(); expect(said.at(-1)).toEqual({ state: 'listening' })
  })
  it('leaves no recording behind when the microphone fails at the end', async () => {
    ends = async () => { throw new Error('The microphone is gone.') }
    press('start'); await settle(); open(); await settle(); press('finish'); await settle()
    expect(said.at(-1)).toEqual({ state: 'idle', problem: 'The microphone is gone.' }); expect(asked).toEqual(['voice.start', 'voice.stop'])
  })
})
