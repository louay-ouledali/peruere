import { createHash } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HEART_VOICE } from '@app/shared'
import { HEART_PACK, KOKORO_REPO, MISAKI, MISAKI_REV } from '../../src/talk/parts.ts'
import { talkSchemas } from '../../src/talk/schemas.ts'
import type { SpeakerFiles } from '../../src/talk/speaker.ts'
import { VoiceCatalog } from '../../src/talk/voice-catalog.ts'
import { VoicePacks } from '../../src/talk/voice-packs.ts'
import { half, localServer, shaOf, until } from '../store/local-server.ts'
import { stage, Tones, type Stage } from './stage.ts'

const REV = 'a'.repeat(40)
const STYLE_BYTES = HEART_PACK.files.find((file) => file.role === 'style')!.bytes
const emma = Buffer.alloc(STYLE_BYTES, 7), another = Buffer.alloc(STYLE_BYTES, 8)
const gold = Buffer.from('{"colour":"test"}'), silver = Buffer.from('{"schedule":"test"}')
const blob = (bytes: Buffer) => createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex')
const trees = `/api/models/${KOKORO_REPO}/tree/${REV}/voices`
const contents = `/repos/hexgrad/misaki/contents/misaki/data?ref=${MISAKI_REV}`
const styleFile = (name: string, data = emma) => ({ path: `voices/${name}.bin`, type: 'file', size: data.length, lfs: { oid: shaOf(data), size: data.length } })
const dictionaryFile = (name: string, data: Buffer) => ({ name, type: 'file', size: data.length, sha: blob(data) })
const has = (id: string) => s?.service.talk.voices.status().installed.some((pack) => pack.id === id) === true

let web: Awaited<ReturnType<typeof localServer>>, s: Stage | undefined
const json = (route: string, value: unknown): void => { web.files.set(route, Buffer.from(JSON.stringify(value))) }
const list = '/api/models?pipeline_tag=text-to-speech&search=&sort=downloads&direction=-1&limit=40&full=true&cardData=true'

beforeEach(async () => {
  web = await localServer()
  const fetchLocal = globalThis.fetch
  vi.stubGlobal('fetch', (input: string | URL, options?: RequestInit) => {
    const url = new URL(input)
    // The made-up engine listens on this computer: that is no network.
    if (url.hostname === '127.0.0.1') return fetchLocal(input, options)
    if (!['huggingface.co', 'api.github.com', 'raw.githubusercontent.com'].includes(url.hostname)) throw new Error('Unmocked network request.')
    return fetchLocal(web.origin + url.pathname + url.search, options)
  })
  json(`/api/models/${KOKORO_REPO}`, { id: KOKORO_REPO, sha: REV })
  json(trees, [styleFile('bf_emma'), styleFile('bm_future', another), styleFile('zf_future'), styleFile('af_unlisted'), styleFile('bf_wrong_size', Buffer.alloc(20))])
  json(contents, [dictionaryFile('gb_gold.json', gold), dictionaryFile('gb_silver.json', silver)])
  json(list, [])
  web.files.set(`/${KOKORO_REPO}/resolve/${REV}/voices/bf_emma.bin`, emma)
  web.files.set(`/${KOKORO_REPO}/resolve/${REV}/voices/bm_future.bin`, another)
  web.files.set(new URL(MISAKI + '/gb_gold.json').pathname, gold)
  web.files.set(new URL(MISAKI + '/gb_silver.json').pathname, silver)
})
afterEach(async () => {
  try { await s?.close() } finally { s = undefined; vi.unstubAllGlobals(); await web.close() }
})

it('discovers pinned Kokoro files and qualifies Hub offers by publisher metadata', async () => {
  web.special.set(trees, (_, response) => {
    response.setHeader('link', `<https://huggingface.co${trees}?cursor=second>; rel="next"`)
    response.end(JSON.stringify([styleFile('bf_emma'), styleFile('zf_future')]))
  })
  json(trees + '?cursor=second', [styleFile('af_unlisted'), styleFile('bf_wrong_size', Buffer.alloc(20))])
  const card = {
    name: 'Fixed voice', frontend: 'llama-tts', language: 'en', sampleRate: 32_000,
    engine: { id: 'llama.cpp', license: { name: 'MIT', url: 'https://example.com/license' } },
    files: [{ path: 'voice.gguf', role: 'model' }], speakers: ['default'], speakerMode: 'fixed-presets', realPerson: false,
  }
  const ids = ['maker/future', 'maker/unnamed', 'maker/piper', 'maker/clone', 'maker/person', 'maker/gated']
  const rows = ids.map((id) => {
    const license = id.endsWith('unnamed') ? 'other' : 'apache-2.0'
    const voice_pack = id.endsWith('clone') ? { ...card, speakerMode: 'reference-only' } :
      id.endsWith('person') ? { ...card, realPerson: true } :
        id.endsWith('piper') ? { ...card, engine: { ...card.engine, id: 'piper' } } : { ...card, accent: {}, gender: [] }
    const row = { id, sha: REV, cardData: { license, license_link: 'LICENSE', license_name: [], voice_pack }, gated: id.endsWith('gated'),
      tags: [null, 'text-to-speech', 8], siblings: [null, { rfilename: 7 }, { rfilename: 'voice.gguf', size: 'wrong', lfs: { size: 2_000, sha256: 'b'.repeat(64) } }] }
    json(`/api/models/${id}?blobs=true`, row)
    return row
  })
  json(list, [...rows, null, { id: 8, cardData: {} }])
  const catalog = new VoiceCatalog()
  const found = await catalog.search('')
  expect(web.seen.filter((item) => item.path.startsWith('/api/models?'))).toHaveLength(1)
  expect(web.seen.filter((item) => item.path.includes('blobs=true'))).toHaveLength(0)
  expect((await catalog.open('maker/future:0')).pack.files).toMatchObject([{ bytes: 2_000, name: 'voice.gguf' }])
  expect(web.seen.filter((item) => item.path.includes('blobs=true'))).toHaveLength(1)
  expect(found.offers.map(({ pack, state }) => [pack.id, state])).toEqual([
    [HEART_VOICE, 'runs-now'], ['bf_emma', 'runs-now'], ['af_unlisted', 'runs-now'], ['maker/future:0', 'needs-newer'],
  ])
  expect(found.offers[1]!.pack).toMatchObject({ name: 'Emma', gender: 'woman', accent: 'British English', recommendation: expect.stringContaining('B−') })
  expect(found.offers[1]!.pack.files).toEqual(expect.arrayContaining([
    expect.objectContaining({ name: 'gb_gold.json', bytes: gold.length, sum: { kind: 'git-blob-sha1', value: blob(gold) } }),
  ]))
  expect(found.offers[3]).toMatchObject({ missing: expect.stringContaining('switched off'), pack: { license: { name: 'Apache 2.0' } } })
  expect(found.notices[0]).toMatch(/codes z .*cannot turn/)
})

it('installs British styles with one shared dictionary pair and refuses a mismatched blob', async () => {
  s = stage()
  const ask = s.ask
  await ask['talk.voices.search']({ text: '' })
  const silverPath = new URL(MISAKI + '/gb_silver.json').pathname
  web.files.set(silverPath, Buffer.alloc(silver.length, 20))
  await ask['talk.voices.get']({ id: 'bf_emma' })
  await until(() => s!.service.talk.voices.status().downloads.some(({ job }) => job.state === 'failed'))
  expect(has('bf_emma')).toBe(false)
  expect(ask['talk.voices.list']()).toMatchObject({ chosen: HEART_VOICE, downloads: [{ job: { error: expect.stringContaining('official file') } }] })
  web.files.set(silverPath, silver)
  await ask['talk.voices.get']({ id: 'bf_emma' })
  await ask['talk.voices.get']({ id: 'bm_future' })
  await until(() => has('bf_emma') && has('bm_future'))
  const at = s.service.talk.voices.files('bf_emma')!
  expect(at.words).toEqual(s.service.talk.voices.files('bm_future')!.words)
  expect(at.words.map((file) => path.basename(file))).toEqual(['gb_gold.json', 'gb_silver.json'])
  expect(web.seen.filter((item) => item.path === new URL(MISAKI + '/gb_gold.json').pathname)).toHaveLength(1)
  expect(web.seen.filter((item) => item.path === silverPath)).toHaveLength(2)
  await ask['talk.voices.choose']({ id: 'bf_emma' })
  await ask['talk.voices.delete']({ id: 'bf_emma' })
  expect(has('bf_emma')).toBe(false)
  expect(has('bm_future')).toBe(true)
  expect(at.words.every(existsSync)).toBe(true)
  expect(existsSync(at.voice)).toBe(false)
  expect(ask['talk.voices.list']()).toMatchObject({ chosen: HEART_VOICE })
})

it('stops and resumes a voice download through the shop handlers', async () => {
  s = stage()
  await s.ask['talk.voices.search']({ text: '' })
  const stylePath = `/${KOKORO_REPO}/resolve/${REV}/voices/bf_emma.bin`
  web.special.set(stylePath, half(emma, 4_096, 'hang'))
  await s.ask['talk.voices.get']({ id: 'bf_emma' })
  await until(() => (s!.service.talk.voices.status().downloads[0]?.job.bytes ?? 0) >= 4_096)
  await s.ask['talk.voices.stop']({ id: 'bf_emma' })
  expect(s.ask['talk.voices.list']()).toMatchObject({ downloads: [{ job: { state: 'paused' } }] })
  web.special.delete(stylePath)
  await s.ask['talk.voices.get']({ id: 'bf_emma' })
  await until(() => has('bf_emma'))
  expect(web.seen).toEqual(expect.arrayContaining([expect.objectContaining({ path: stylePath, range: 'bytes=4096-' })]))
})

class IdentifiedVoice extends Tones {
  #tone = 0
  override async start(files?: SpeakerFiles): Promise<void> {
    await super.start()
    this.#tone = files?.voice.endsWith('bf_emma.bin') ? 7 : 3
  }
  override async say(text: string, speed: number, signal?: AbortSignal): Promise<Int16Array> {
    const sound = await super.say(text, speed, signal)
    sound[0] = this.#tone
    return sound
  }
}

it('revoices waiting live sentences and keeps the piece already playing', async () => {
  const speakers: IdentifiedVoice[] = []
  s = stage({ makeSpeaker: () => { const speaker = new IdentifiedVoice(); speakers.push(speaker); return speaker } })
  await s.ask['talk.voices.search']({ text: '' })
  await s.ask['talk.voices.get']({ id: 'bf_emma' })
  await until(() => has('bf_emma'))
  expect(await s.ask['talk.voices.try']({ id: 'bf_emma' })).toMatchObject({ sampleRate: 24_000, sound: expect.any(String) })
  expect(talkSchemas['talk.voices.try'].safeParse({ id: 'bf_emma', recording: 'sample' }).success).toBe(false)
  await s.service.talk.start({ id: 't', sessionId: s.session, voiceChanges: true })
  await s.until(() => s!.state() === 'listening')
  s.say('do ["One. Two. Three."]')
  await s.until(() => s!.pieces.length === 1 && speakers.some((speaker) => speaker.said.includes('Two.')))
  await s.ask['talk.voices.choose']({ id: 'bf_emma' })
  s.service.talk.played({ id: 't', n: 0 })
  await s.until(() => s!.pieces.length === 2)
  s.service.talk.played({ id: 't', n: 1 })
  await s.until(() => s!.pieces.length === 3)
  expect(s.pieces.map(({ n, text, sound }) => [n, text, Buffer.from(sound, 'base64').readInt16LE(0)])).toEqual([
    [0, 'One.', 3], [1, 'Two.', 7], [2, 'Three.', 7],
  ])
})

it('takes a voice of your own, keeps it over a restart and deletes only its copy', async () => {
  s = await stage()
  const mine = path.join(s.folder, 'bf_nanny.bin')
  writeFileSync(mine, emma)
  const added = await s.ask['talk.voices.add']({ path: mine })
  if (!('added' in added)) throw new Error('It should know all from the name.')
  const id = added.added
  expect(added.status.installed.find((pack) => pack.id === id)).toMatchObject({ name: 'Nanny', accent: 'British English', gender: 'woman', own: true })
  expect((await s.ask['talk.voices.choose']({ id })).chosen).toBe(id)
  // What is read again from the disk, as after a restart.
  const again = new VoicePacks({ folder: path.join(s.folder, 'talk'), modelsFolder: () => s!.folder, heart: { files: () => null, job: () => undefined } as never, changed: () => {} })
  expect(again.chosen).toBe(id)
  await again.close()
  const status = await s.ask['talk.voices.delete']({ id })
  expect(status.installed.some((pack) => pack.id === id)).toBe(false)
  expect(status.chosen).toBe(HEART_VOICE)
  expect(existsSync(mine)).toBe(true)
})
