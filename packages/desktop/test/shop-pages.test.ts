import { describe, expect, it } from 'vitest'
import { HEART_VOICE, type ShopOption, type VoicePack, type VoiceShopStatus } from '@app/shared'
import { asked, wantedOf } from '../src/renderer/src/lib/shopwords.ts'
import { licenceOf, newBytes, removable, shortWho, suggested, waveOf, who } from '../src/renderer/src/lib/voices.ts'

const file = (name: string, bytes: number) => ({ role: name, name, url: `https://x/${name}`, bytes, sum: { kind: 'sha256' as const, value: name } })
const voice = (id: string, files: [string, number][], more: Partial<VoicePack> = {}): VoicePack => ({ id, name: id, frontend: 'kokoro', language: 'en', accent: 'British English', gender: 'woman', sampleRate: 24_000, files: files.map(([n, b]) => file(n, b)), license: { name: 'Apache 2.0', url: 'https://x' }, source: 'https://x', engine: { id: 'kokoro', license: { name: 'Apache 2.0', url: 'https://x' } }, ...more })

describe('the store search', () => {
  it('asks for a kind when only kinds are typed', () => {
    expect(asked(' Small ')).toEqual({ text: '', filters: { work: 'small' } })
    expect(asked('free code')).toEqual({ text: '', filters: { work: 'code', free: true } })
    expect(asked('pictures')).toEqual({ text: '', filters: { work: 'pictures' } })
  })
  it('keeps every other word for the names', () => {
    expect(asked('qwen code')).toEqual({ text: 'qwen code', filters: {} })
    expect(asked('constructor')).toEqual({ text: 'constructor', filters: {} })
    expect(asked('  ')).toEqual({ text: '', filters: {} })
  })
  it('names the engine and the files that were shown, when a newer engine comes along', () => {
    const page = { repo: 'a/b', revision: 'r1' }, option = { id: 'q4' } as ShopOption
    expect(wantedOf(page, option)).toEqual({ repo: 'a/b', option: 'q4' })
    expect(wantedOf(page, { ...option, compatibility: { state: 'maybe' } })).toEqual({ repo: 'a/b', option: 'q4' })
    expect(wantedOf(page, { ...option, compatibility: { state: 'newer', engineId: 'e2', version: '2', bytes: 5 } })).toEqual({ repo: 'a/b', option: 'q4', engineId: 'e2', revision: 'r1' })
  })
})

describe('the voices', () => {
  const heart = voice(HEART_VOICE, [['model', 300], ['heart', 5]]), emma = voice('bf_emma', [['model', 300], ['emma', 5], ['words', 40]], { recommendation: 'Recommended' }), george = voice('bm_george', [['model', 300], ['george', 5], ['words', 40]])
  const status = (installed: VoicePack[], downloads: VoicePack[] = []): VoiceShopStatus => ({ chosen: HEART_VOICE, installed, downloads: downloads.map((pack) => ({ pack, job: { id: pack.id, label: pack.name, kind: 'model', state: 'running', bytes: 0, totalBytes: 1 } as VoiceShopStatus['downloads'][number]['job'] })) })
  it('counts the word lists for the first British voice only', () => {
    expect(newBytes(emma, [heart])).toBe(45)
    expect(newBytes(george, [heart, emma])).toBe(5)
  })
  it('suggests a voice only while it is neither here nor coming', () => {
    expect(suggested([george, emma], status([heart]))).toBe(emma)
    expect(suggested([george, emma], status([heart, emma]))).toBeUndefined()
    expect(suggested([george, emma], status([heart], [emma]))).toBeUndefined()
  })
  it('never offers to delete the usual voice or the one in use', () => {
    expect(removable(heart, 'bf_emma')).toBe(false)
    expect(removable(emma, 'bf_emma')).toBe(false)
    expect(removable(george, 'bf_emma')).toBe(true)
  })
  it('says who speaks and what the licence allows', () => {
    expect(who(emma)).toBe('British English, woman')
    expect(licenceOf(emma)).toBe('Free to use, also for earning money')
    expect(licenceOf({ ...emma, license: { name: 'CC BY-NC 4.0', url: 'https://x' } })).toBe('Licence: CC BY-NC 4.0')
  })
})

describe('a voice on its card', () => {
  it('has its own wave, the same every time', () => {
    const emma = waveOf('bf_emma')
    expect(emma).toHaveLength(6)
    expect(emma.every((v) => v >= 0 && v < 1)).toBe(true)
    expect(waveOf('bf_emma')).toEqual(emma)
    expect(waveOf('bm_george')).not.toEqual(emma)
  })
  it('says where it is from and who speaks, shortly', () => {
    expect(shortWho({ accent: 'British English', gender: 'woman', language: 'en' } as Parameters<typeof shortWho>[0])).toBe('British, woman')
  })
})
