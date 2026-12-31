import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
import { Voice } from '../../src/voice/index.ts'

let folder = ''
afterEach(() => { vi.unstubAllGlobals(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })
it('takes the files of the small speech model that are there, without loading them, and lets the user switch', async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'nano-'))
  const models = path.join(folder, 'models'), at = path.join(models, 'cohere-transcribe-2-nano-q8'), data = [Buffer.from('model'), Buffer.from('ears')]
  mkdirSync(at, { recursive: true })
  writeFileSync(path.join(at, 'cohere-transcribe-2.0-nano-Q8_0.gguf'), data[0]!); writeFileSync(path.join(at, 'mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf'), data[1]!)
  // Small stand-ins for the sizes and sums.
  writeFileSync(path.join(folder, 'voice.json'), JSON.stringify({ settings: {}, installed: [], nanoFiles: data.map((d) => ({ size: d.length, sha256: createHash('sha256').update(d).digest('hex') })) }))
  const asked = vi.fn(async () => { throw new Error('Nothing may be loaded.') }); vi.stubGlobal('fetch', asked)
  const voice = new Voice({ folder, modelsFolder: () => models, engines: () => [{ id: 'e' } as never], getEngine: async () => { throw new Error('no') } } as never)
  const id = 'cohere-transcribe-2-nano-q8', state = (): string => voice.status().models.find((m) => m.id === id)!.state
  expect(state()).toBe('missing')
  await voice.download(id)
  await vi.waitFor(() => expect(state()).toBe('ready'), { timeout: 5_000 })
  expect(asked).not.toHaveBeenCalled()
  expect(voice.status().models.map((m) => m.id)).toContain('qwen3-asr-0.6b')
  voice.set({ model: id }); expect(voice.status().settings.model).toBe(id)
  voice.set({ model: 'qwen3-asr-0.6b' }); expect(voice.status().settings.model).toBe('qwen3-asr-0.6b')
  await voice.close()
})

it('understands with what came along, without a choice and without a download, and tells when that changes', async () => {
  folder = mkdtempSync(path.join(tmpdir(), 'nano-'))
  const id = 'cohere-transcribe-2-nano-q8', data = [Buffer.from('model'), Buffer.from('ears')], names = ['cohere-transcribe-2.0-nano-Q8_0.gguf', 'mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf']
  const at = path.join(folder, 'came'), models = path.join(folder, 'models'), other = path.join(models, 'qwen3-asr-0.6b')
  mkdirSync(at); names.forEach((n, i) => writeFileSync(path.join(at, n), data[i]!))
  const nanoFiles = data.map((d) => ({ size: d.length, sha256: createHash('sha256').update(d).digest('hex') }))
  // Seen on 31 December 2026: the good model lay in the installer, and the app asked for the old one and fetched it.
  writeFileSync(path.join(folder, 'voice.json'), JSON.stringify({ settings: {}, installed: [{ id: 'qwen3-asr-0.6b', folder: other, own: [] }], nanoFiles }))
  const told = vi.fn(), voice = new Voice({ folder, modelsFolder: () => models, engines: () => [{ id: 'e' } as never], getEngine: async () => {}, onChange: told, bundled: [{ kind: 'speech', id, files: nanoFiles.map((f, i) => ({ name: names[i]!, bytes: f.size, sha256: f.sha256, at: path.join(at, names[i]!) })) }] } as never)
  expect(voice.status()).toMatchObject({ settings: { model: id }, models: expect.arrayContaining([expect.objectContaining({ id, state: 'ready', bundled: true })]) })
  expect(voice.missing()).toEqual([])
  voice.set({ model: 'qwen3-asr-0.6b' }); expect(voice.missing()).toEqual(['speech']); expect(told).toHaveBeenCalled()
  await voice.close()
})
