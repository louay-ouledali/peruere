import { expect, it, vi } from 'vitest'
import type { VoicePack } from '@app/shared'
import { LlamaTts, type FixedTtsSession } from '../../src/talk/llama-tts.ts'

const apache = { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' }
const source = 'https://example.com/soprano'
const pack: VoicePack = {
  id: 'soprano-test', name: 'Soprano 1.1 fixture', frontend: 'llama-tts', language: 'en', sampleRate: 32_000,
  engine: { id: 'llama.cpp', license: { name: 'MIT', url: 'https://example.com/mit' } },
  license: apache, source, speaker: 'default',
  files: ['model', 'projector'].map((role) => ({
    role, name: `${role}.gguf`, url: `${source}/${role}.gguf`, bytes: 42, sum: { kind: 'sha256', value: 'a'.repeat(64) },
  })),
}
const files = new Map([['model', 'model.gguf'], ['projector', 'projector.gguf']])
function fakeEngine(properties: Awaited<ReturnType<FixedTtsSession['properties']>>) {
  const session: FixedTtsSession = {
    properties: async () => properties,
    speak: vi.fn(async () => Int16Array.of(17, 18, 19)),
    close: vi.fn(async () => {}),
  }
  const open = vi.fn(async () => session)
  return { adapter: new LlamaTts({ id: 'llama.cpp', open }), open, session }
}

it('opens verified components and sends text with the engine’s advertised fixed speaker', async () => {
  const { adapter, open, session } = fakeEngine({ frontend: 'llama-tts', sampleRate: 32_000, fixedSpeakers: ['default', 'future'] })
  const speech = await adapter.open(pack, new Map([...files, ['unlisted', 'unlisted.gguf']]))
  expect(open).toHaveBeenCalledWith(files, undefined)
  expect(speech.sampleRate).toBe(32_000)
  expect(await speech.say('Hello.')).toEqual(Int16Array.of(17, 18, 19))
  expect(session.speak).toHaveBeenCalledWith('Hello.', 'default', undefined)
  await speech.close()
  expect(session.close).toHaveBeenCalledOnce()
})

it('rejects missing components, missing presets and incompatible output', async () => {
  const { adapter, open, session } = fakeEngine({ frontend: 'llama-tts', sampleRate: 48_000, fixedSpeakers: ['different'] })
  await expect(adapter.open({ ...pack, speaker: undefined }, files)).rejects.toThrow(/fixed-speaker/)
  await expect(adapter.open(pack, new Map())).rejects.toThrow(/model component/)
  expect(open).not.toHaveBeenCalled()
  await expect(adapter.open(pack, files)).rejects.toThrow(/does not expose/)
  expect(session.speak).not.toHaveBeenCalled()
  expect(session.close).toHaveBeenCalledOnce()
})
