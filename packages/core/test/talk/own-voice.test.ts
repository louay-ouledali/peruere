import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HEART_PACK } from '../../src/talk/parts.ts'
import { NOT_A_RECORDING, NOT_PIPER, readOwn } from '../../src/talk/own-voice.ts'

const BYTES = HEART_PACK.files.find((file) => file.role === 'style')!.bytes
let folder: string
beforeEach(() => { folder = mkdtempSync(path.join(tmpdir(), 'own-voice-')) })
afterEach(() => { rmSync(folder, { recursive: true, force: true }) })
const put = (name: string, data: Buffer | string = Buffer.alloc(BYTES)): string => { const file = path.join(folder, name); writeFileSync(file, data); return file }
const card = (more: Record<string, unknown> = {}, sha = createHash('sha256').update(Buffer.alloc(BYTES)).digest('hex')): string => JSON.stringify({
  id: 'mine', name: 'Aria', frontend: 'kokoro', language: 'en-GB', gender: 'woman', sampleRate: 24_000,
  engine: { id: HEART_PACK.engine.id, license: HEART_PACK.license }, license: HEART_PACK.license, source: 'https://example.com/aria',
  files: [{ role: 'style', name: 'aria.bin', url: 'https://example.com/aria.bin', bytes: BYTES, sum: { kind: 'sha256', value: sha } }], ...more,
})

describe('a voice somebody brings', () => {
  it('is read from its file name, as Kokoro names them', () => {
    const read = readOwn(put('bm_old_tom.bin'), {})
    expect('own' in read && { name: read.own.name, british: read.own.british, gender: read.own.gender }).toEqual({ name: 'Old tom', british: true, gender: 'man' })
  })
  it('is asked about when the file does not say', () => {
    const file = put('grandpa.bin')
    expect(readOwn(file, {})).toEqual({ ask: { name: 'grandpa' } })
    expect('own' in readOwn(file, { name: 'Grandpa', language: 'en-US', gender: 'man' })).toBe(true)
  })
  it('describes itself, as a folder or as the description', () => {
    put('aria.bin'); const json = put('voice-pack.json', card())
    for (const chosen of [folder, json]) {
      const read = readOwn(chosen, {})
      expect('own' in read && read.own.name).toBe('Aria')
    }
  })
  it('is not a recording of a person', () => {
    for (const name of ['me.wav', 'me.mp3', 'me.m4a', 'me.flac', 'me.ogg']) expect(() => readOwn(put(name, 'x'), {})).toThrow(NOT_A_RECORDING)
  })
  it('is not of a kind that cannot speak here', () => {
    expect(() => readOwn(put('en_GB.onnx', 'x'), {})).toThrow(NOT_PIPER)
    put('en_GB.onnx.json', '{}')
    expect(() => readOwn(folder, {})).toThrow(NOT_PIPER)
  })
  it('is refused when it is broken or too large', () => {
    expect(() => readOwn(put('af_small.bin', Buffer.alloc(100)), {})).toThrow(/not a Kokoro voice/)
    expect(() => readOwn(put('af_large.bin', Buffer.alloc(BYTES + 4)), {})).toThrow(/not a Kokoro voice/)
    const broken = Buffer.alloc(BYTES); broken.writeFloatLE(Number.NaN, 400)
    expect(() => readOwn(put('af_broken.bin', broken), {})).toThrow(/damaged/)
    expect(() => readOwn(put('voice-pack.json', 'no json'), {})).toThrow(/does not describe/)
    expect(() => readOwn(put('voice-pack.json', ' '.repeat(300_000)), {})).toThrow(/too large/)
    put('aria.bin')
    expect(() => readOwn(put('voice-pack.json', card({}, 'a'.repeat(64))), {})).toThrow(/not the one/)
    expect(() => readOwn(put('voice-pack.json', card({ language: 'fr-FR' })), {})).toThrow(/another language/)
  })
  it('is nothing when there is nothing in the folder', () => {
    mkdirSync(path.join(folder, 'empty'))
    expect(() => readOwn(path.join(folder, 'empty'), {})).toThrow(/No voice is in there/)
  })
})
