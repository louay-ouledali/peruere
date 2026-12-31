import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DrawState, DrawWish } from '@app/shared'
import { Draw } from '../../src/draw/draw.ts'
import { READY } from '../../src/draw/ready.ts'
import { drawArgs, plainWords, progress, wordsFile } from '../../src/draw/args.ts'
import { OFFERED, programFor } from '../../src/draw/list.ts'
import { tell, weightsOf } from '../../src/draw/weights.ts'
import { officialHost } from '../../src/store/downloads.ts'
import { Files } from '../../src/files/files.ts'
import { makeZip } from '../store/make-archive.ts'
import { makeGguf } from '../store/make-gguf.ts'
import { LAPTOP } from '../tuning/samples.ts'

let folder: string, db: DatabaseSync, files: Files, draw: Draw, seen: DrawState[], room: () => Promise<void>
const program = process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli'
const model = { ...OFFERED[0]!, id: 'small', file: { ...OFFERED[0]!.file, name: 'small.gguf', bytes: 4 } }
const open = (): Draw => new Draw({ db, folder, files, hardware: async () => LAPTOP, makeRoom: () => room(), onChange: (s) => { seen.push(s) }, offered: [model], command: (_, args) => ({ program: process.execPath, args: [join(import.meta.dirname, 'stand-in.mjs'), ...args] }), thermometer: async () => null, free: () => ({ ram: 9e9, reservable: 9e9 }) })
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'draw-')); db = new DatabaseSync(':memory:'); files = new Files({ db, folder }); seen = []; room = async () => {}
  mkdirSync(join(folder, 'draw', 'program'), { recursive: true }); writeFileSync(join(folder, 'draw', 'program', program), 'x'); mkdirSync(join(folder, 'draw', 'models', 'small'), { recursive: true }); writeFileSync(join(folder, 'draw', 'models', 'small', 'small.gguf'), 'GGUF')
  draw = open()
})
afterEach(async () => { await draw.close(); db.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 5 }) })
const wish = (w: Partial<DrawWish> = {}): DrawWish => ({ text: 'a red fox', modelId: 'small', width: 1024, height: 1024, steps: 4, guidance: 6, loras: [], ...w })
const done = async (): Promise<DrawState> => { for (let i = 0; i < 400; i++) { const s = await draw.get(); if (!s.now) return s; await new Promise((r) => setTimeout(r, 25)) } throw new Error('never done') }
const told = (): { args: string[]; words: string; from: boolean } => JSON.parse(readFileSync(join(folder, 'draw', 'told.json'), 'utf8')) as never
const weights = (name: string, head: object): string => { const h = Buffer.from(JSON.stringify(head)), n = Buffer.alloc(8), at = join(folder, name); n.writeBigUInt64LE(BigInt(h.length)); writeFileSync(at, Buffer.concat([n, h, Buffer.alloc(8)])); return at }
const lora = (width: number, meta = {}): object => ({ __metadata__: meta, 'lora_unet_down_blocks_1_attentions_0_transformer_blocks_0_attn2_to_k.lora_down.weight': { dtype: 'F16', shape: [4, width], data_offsets: [0, 8] } })

it('recognizes local GGUF weights, keeps split picture files and asks for their companions', async () => {
  const z = join(folder, 'an-arbitrary-name.gguf'), encoder = join(folder, 'words.gguf'), vae = weights('any-vae.safetensors', { dummy: { shape: [1] } })
  writeFileSync(z, makeGguf({ meta: { 'general.architecture': 'z-image' }, tensors: [{ name: 'noise_refiner.0.attention.weight', dims: [3840, 1] }] }))
  writeFileSync(encoder, makeGguf({ meta: { 'general.architecture': 'qwen3' }, tensors: [{ name: 'token_embd.weight', dims: [4, 4] }] }))
  const open = await draw.addModel(z)
  expect(open).toMatchObject({ recipe: 'z-image-turbo', own: true, state: 'missing', unavailable: expect.stringContaining('text encoder'),
    parts: [{ role: 'diffusion_model', here: true }, { role: 'llm', here: false, canFetch: true }, { role: 'vae', here: false, canFetch: true }] })
  expect(await draw.addPart(open.id, 'llm', encoder)).toMatchObject({ state: 'missing' })
  expect(await draw.addPart(open.id, 'vae', vae)).toMatchObject({ state: 'here' })
  const adapter = join(folder, 'style.gguf')
  writeFileSync(adapter, makeGguf({ meta: { 'general.type': 'adapter', 'adapter.type': 'lora', 'general.architecture': 'z-image' },
    tensors: [{ name: 'noise_refiner.0.attention.lora_a', dims: [3840, 1] }] }))
  expect(await draw.addLora(adapter)).toMatchObject({ recipe: 'z-image-turbo', format: 'gguf' })
  const other = join(folder, 'other.gguf')
  writeFileSync(other, makeGguf({ meta: { 'general.architecture': 'future' }, tensors: [{ name: 'future.weight', dims: [1] }] }))
  expect(await draw.addModel(other)).toMatchObject({ recipe: null, unavailable: 'Needs a newer picture program.' })
})

describe('making pictures', () => {
  it('makes one, says how far it is, and keeps it with everything that was asked for', async () => {
    const at = await draw.make(wish({ seed: 7, text: 'a slow red fox' }), 1); expect(at.now).toMatchObject({ of: 4 })
    const s = await done(); expect(s.problem).toBeNull(); expect(s.drawn).toHaveLength(1)
    expect(s.drawn[0]).toMatchObject({ model: model.name, wish: { text: 'a slow red fox', seed: 7 }, file: { name: 'a slow red fox.png', kind: 'picture', type: 'image/png' } })
    expect(seen.some((x) => x.now?.doing === 'Drawing' && x.now.step > 0)).toBe(true)
    await draw.close(); draw = open(); expect((await draw.get()).drawn).toHaveLength(1)
  })
  it('several differ in their number, and stopping keeps those that are done', async () => {
    await draw.make(wish({ seed: 7 }), 3); expect((await done()).drawn.map((d) => d.wish.seed)).toEqual([9, 8, 7])
    await draw.make(wish({ text: 'slow' }), 2); await expect(draw.make(wish(), 1)).rejects.toThrow('already')
    draw.stop(); const s = await done(); expect(s.drawn).toHaveLength(3); expect(s.problem).toBeNull()
  })
  it('gives way to an answer: the one on its way ends, the rest is left out', async () => {
    await draw.make(wish({ text: 'slow' }), 3); await new Promise((r) => setTimeout(r, 200)); await draw.quiet()
    const s = await done(); expect(s.drawn).toHaveLength(1); await new Promise((r) => setTimeout(r, 20)); expect((await draw.get()).problem).toContain('An answer needed')
  })
  it('says why it did not work', async () => {
    await draw.make(wish({ text: 'no room' }), 1); expect((await done()).problem).toContain('too little free memory')
    room = async () => { throw new Error('The model is still answering.') }; await draw.make(wish(), 1); expect((await done()).problem).toBe('The model is still answering.')
    await expect(draw.make(wish({ modelId: 'gone' }), 1)).rejects.toThrow('not here'); await expect(draw.make(wish({ width: 2048, height: 2048 }), 1)).rejects.toThrow('size'); await expect(draw.make(wish({ text: '<lora:x:1>' }), 1)).rejects.toThrow('Say what')
  })
  it('begins with a picture, and hands one to a chat', async () => {
    await draw.make(wish(), 1); const { drawn: [a] } = await done()
    await draw.make(wish({ from: { fileId: a!.file.id, change: 0.5 } }), 1); expect((await done()).problem).toBeNull(); expect(told().from).toBe(true); expect(told().args).toContain('--strength')
    const f = draw.give(a!.file.id, 'chat'); expect(f.id).not.toBe(a!.file.id); expect(files.claim('chat', [f.id])).toHaveLength(1)
    draw.remove(a!.id); expect((await draw.get()).drawn).toHaveLength(1); expect(files.whole(f.id).data.length).toBeGreaterThan(20)
  })
})
it('fetches the program and the model together, unpacks the one and can delete the other', async () => {
  const zip = makeZip([{ name: program, data: 'the program' }, { name: 'lib/', mode: 0o040755 }, { name: 'lib/x.dll', data: 'x' }]), weightsFile = Buffer.alloc(300_000, 7), sum = (b: Buffer): string => createHash('sha256').update(b).digest('hex')
  const server = createServer((q, r) => { const all = q.url === '/p.zip' ? zip : weightsFile, from = Number(/bytes=(\d+)/.exec(q.headers.range ?? '')?.[1] ?? 0); r.writeHead(q.headers.range ? 206 : 200, { 'content-length': all.length - from, etag: '"1"', 'accept-ranges': 'bytes', ...(q.headers.range ? { 'content-range': `bytes ${from}-${all.length - 1}/${all.length}` } : {}) }); r.end(all.subarray(from)) })
  await new Promise<void>((ok) => { server.listen(0, '127.0.0.1', ok) })
  const at = `http://127.0.0.1:${(server.address() as { port: number }).port}`; await draw.close(); rmSync(join(folder, 'draw'), { recursive: true })
  draw = new Draw({ db, folder, files, hardware: async () => LAPTOP, makeRoom: () => room(), onChange: (s) => { seen.push(s) }, downloads: { allowed: () => true, freeSpace: async () => 1e12 }, program: () => ({ name: 'p.zip', url: `${at}/p.zip`, bytes: zip.length, sha256: sum(zip) }), offered: [{ ...model, file: { name: 'w.gguf', url: `${at}/w`, bytes: weightsFile.length, sha256: sum(weightsFile) } }] })
  try {
    expect((await draw.get()).program?.state).toBe('missing'); await draw.fetch('small')
    let s = await draw.get(); for (let i = 0; i < 200 && (s.coming || s.models[0]!.state !== 'here' || s.program?.state !== 'here'); i++) { await new Promise((r) => setTimeout(r, 25)); s = await draw.get() }
    expect(s).toMatchObject({ coming: null, program: { state: 'here' }, models: [{ state: 'here' }, ...READY.map(({ id }) => ({ id, state: 'missing' }))] }); expect(readFileSync(join(folder, 'draw', 'program', program), 'utf8')).toBe('the program')
    expect(draw.removeModel('small').models[0]!.state).toBe('missing')
    // It can be fetched again after that.
    await draw.fetch('small'); for (let i = 0; i < 200 && (await draw.get()).models[0]!.state !== 'here'; i++) await new Promise((r) => setTimeout(r, 25)); expect((await draw.get()).models[0]!.state).toBe('here')
  } finally { server.close() }
})
describe('LoRAs', () => {
  it('are copied, named by the app, and only used with their own kind', async () => {
    const l = await draw.addLora(weights('My style <v2>.safetensors'.replace(/[<>]/g, '_'), lora(2048, { ss_tag_frequency: '{"a":{"inkstyle":9,"tree":2}}' })))
    expect(l).toMatchObject({ id: 'My-style-v2', kind: 'sdxl', words: ['inkstyle', 'tree'] })
    await draw.make(wish({ loras: [{ id: l.id, strength: 0.8 }] }), 1); expect((await done()).problem).toBeNull(); expect(told().words).toBe('a red fox <lora:My-style-v2:0.8>')
    const old = await draw.addLora(weights('old.safetensors', lora(768))); expect(old.kind).toBe('sd1'); await expect(draw.make(wish({ loras: [{ id: old.id, strength: 1 }] }), 1)).rejects.toThrow('another kind')
    expect(draw.removeLora(old.id).loras).toHaveLength(1)
  })
  it('refuses what is none', async () => {
    writeFileSync(join(folder, 'x.safetensors'), 'MZ this is a program'); await expect(draw.addLora(join(folder, 'x.safetensors'))).rejects.toThrow('not a .safetensors'); await expect(draw.addLora(join(folder, 'x.exe'))).rejects.toThrow('.safetensors file')
    const whole = weights('whole.safetensors', { 'model.diffusion_model.input_blocks.4.1.transformer_blocks.0.attn2.to_k.weight': { shape: [640, 2048] } }); await expect(draw.addLora(whole)).rejects.toThrow('whole model')
    expect(await draw.addModel(whole)).toMatchObject({ kind: 'sdxl', own: true, state: 'here' }); expect((await weightsOf(whole)).is).toBe('model'); expect(tell({ a: { shape: [1] } })).toEqual({ kind: null, is: 'model', words: [] })
  })
})
describe('LoRAs out of the shop', () => {
  const ID = 'mira/Watercolor-SDXL-LoRA', SHA = 'a'.repeat(40)
  const fileOf = (head: object): Buffer => { const h = Buffer.from(JSON.stringify(head)), n = Buffer.alloc(8); n.writeBigUInt64LE(BigInt(h.length)); return Buffer.concat([n, h, Buffer.alloc(2_000)]) }
  let fetched: string[]
  afterEach(() => { vi.unstubAllGlobals() })
  /** The shop and the server are both pretend: nothing here reaches the network. */
  async function shop(served: Buffer, named = served): Promise<void> {
    fetched = []
    vi.stubGlobal('fetch', (url: URL | string) => { fetched.push(String(url)); return Promise.resolve(new Response(new Uint8Array(served), { headers: { 'content-length': String(served.length) } })) })
    await draw.close()
    draw = new Draw({
      db, folder, files, hardware: async () => LAPTOP, makeRoom: () => room(), onChange: (s) => { seen.push(s) }, offered: [model], downloads: { freeSpace: async () => 1e12, retryMs: [] },
      asks: {
        json: async (url) => (url.includes('?blobs=true')
          ? { sha: SHA, siblings: [{ rfilename: 'style.safetensors', size: named.length, lfs: { sha256: createHash('sha256').update(named).digest('hex'), size: named.length } }] }
          : [{ id: ID, author: 'mira', downloads: 3, tags: ['lora'], gated: false, siblings: [{ rfilename: 'style.safetensors' }], cardData: { license: 'mit', instance_prompt: 'watercolor' } }]),
        bytes: async () => null,
      },
    })
    await draw.find('sdxl', '')
  }
  const settled = async (): Promise<DrawState> => { for (let i = 0; i < 400; i++) { const s = await draw.get(); if (!s.coming || s.coming.state === 'failed') return s; await new Promise((r) => setTimeout(r, 25)) } throw new Error('never settled') }

  it('keeps the name, the words, the maker and the licence, and fetches nothing twice', async () => {
    await shop(fileOf(lora(2048)))
    await draw.getLora(ID); await draw.getLora(ID)
    const s = await settled()
    expect(s.loras).toMatchObject([{ name: 'Watercolor', kind: 'sdxl', words: ['watercolor'], from: { id: ID, license: 'MIT', url: expect.stringContaining('huggingface.co') } }])
    expect(fetched).toHaveLength(1); expect(fetched[0]).toContain(`/${ID}/resolve/${SHA}/style.safetensors`)
    await draw.getLora(ID); expect((await settled()).loras).toHaveLength(1); expect(fetched).toHaveLength(1)
  })
  it('throws away one with the wrong sum and says why', async () => {
    const good = fileOf(lora(2048)), other = Buffer.from(good); other[other.length - 1] = 1
    await shop(other, good); await draw.getLora(ID)
    const s = await settled()
    expect(s.coming).toMatchObject({ state: 'failed', error: expect.stringContaining('thrown away') }); expect(s.loras).toEqual([])
  })
  it('does not take one that is no LoRA and says why', async () => {
    await shop(fileOf({ 'model.diffusion_model.input_blocks.4.1.transformer_blocks.0.attn2.to_k.weight': { shape: [640, 2048] } })); await draw.getLora(ID)
    const s = await settled()
    expect(s.coming).toMatchObject({ state: 'failed', error: expect.stringContaining('whole model') }); expect(s.loras).toEqual([])
    expect(readdirSync(join(folder, 'draw', 'fetched-loras'), { recursive: true }).filter((f) => String(f).endsWith('.safetensors'))).toEqual([])
  })
  it('asks for one that was looked for, and no other', async () => {
    await shop(fileOf(lora(2048)))
    await expect(draw.getLora('who/knows')).rejects.toThrow('Look for it again'); expect(fetched).toEqual([])
  })
})
it('nothing a person writes becomes an option or loads a file', () => {
  expect(plainWords('a fox <lora:../../x:1> in <LoRA:y snow')).toBe('a fox in'); expect(plainWords('a < b')).toBe('a < b')
  const args = drawArgs({ ...wish({ text: '--rpc-servers evil' }), seed: 1 }, 'sdxl', { model: 'm', words: 'w', not: 'n', out: 'o', look: 'l', loras: 'd' }); expect(args.join(' ')).not.toContain('evil'); expect(wordsFile(wish({ loras: [{ id: 'a', strength: 0.333 }] }))).toBe('a red fox <lora:a:0.33>')
  expect(progress('  |==>    |  2/24 -   2.22it/s - ETA 01:51')).toEqual({ step: 2, of: 24 }); expect(progress('  |######  | 330/498 -   1.35GB/s')).toBeNull()
})
it('fetches only from official places, and the build that fits', () => {
  for (const f of [...OFFERED.map((o) => o.file), programFor(LAPTOP)!]) { expect(officialHost(new URL(f.url))).toBe(true); expect(f.sha256).toMatch(/^[0-9a-f]{64}$/) }
  expect(programFor(LAPTOP)!.name).toContain('vulkan'); expect(programFor({ os: 'windows', cpu: { arch: 'x64' }, gpus: [] })!.name).toContain('cpu'); expect(programFor({ os: 'windows', cpu: { arch: 'arm64' }, gpus: [] })).toBeNull()
})

it('migrates the old kinds in place and keeps the model, LoRA and old pictures usable', async () => {
  await draw.make(wish(), 1)
  const before = (await done()).drawn[0]!
  await draw.close()
  const file = weights('owned.safetensors', { 'model.diffusion_model.input_blocks.1.attn2.to_k.weight': { shape: [320, 2048] } })
  writeFileSync(join(folder, 'draw', 'models.json'), JSON.stringify([{ id: 'my-old-model', name: 'Old model', path: file, kind: 'sdxl', bytes: readFileSync(file).length }]))
  writeFileSync(join(folder, 'draw', 'loras.json'), JSON.stringify([{ id: 'old-ink', name: 'Old ink', kind: 'sdxl', bytes: 190, words: ['ink'] }]))
  weights('draw/loras/old-ink.safetensors', lora(2048))

  draw = open()
  const migrated = await draw.get()
  expect(migrated.drawn[0]).toEqual(before)
  expect(migrated.models.find((m) => m.id === 'my-old-model')).toMatchObject({ recipe: 'sdxl', state: 'here', own: true })
  expect(migrated.loras[0]).toMatchObject({ id: 'old-ink', recipe: 'sdxl' })
  expect(JSON.parse(readFileSync(join(folder, 'draw', 'models.json'), 'utf8'))[0].recipe).toBe('sdxl')
  expect(draw.wording('my-old-model', 'tags').asks).toBe('tags')
  await draw.make(wish({ modelId: 'my-old-model', loras: [{ id: 'old-ink', strength: 1 }] }), 1)
  const after = await done()
  expect(after.drawn).toHaveLength(2)
  expect(after.models.find((m) => m.id === 'my-old-model')).toMatchObject({ needs: { measured: true, card: null, ram: expect.any(Number), seconds: expect.any(Number) } })
  expect(told().words).toContain('<lora:old-ink:1>')
})

it('lists installed picture choices when a requested store model or LoRA is absent', async () => {
  const request = { pictures: [{ name: 'Rider and army', shows: 'A rider. A distant army.' }], signal: new AbortController().signal }
  await expect(draw.order({ ...request, model: 'not-downloaded' }, 'chat')).rejects.toThrow(`Installed: small (${model.name})`)
  await expect(draw.order({ ...request, model: 'small', loras: [{ id: 'not-downloaded', strength: 0.45 }] }, 'chat')).rejects.toThrow('no LoRA with the name not-downloaded')
})

it('replays a saved chat wish with an installed store LoRA after restart', async () => {
  const film = await draw.addLora(weights('film.safetensors', lora(2048, { 'modelspec.trigger_phrase': 'film grain' })))
  const earlier = wish({ text: 'a rider and a distant army', not: 'fog', seed: 7 })
  db.prepare('INSERT INTO chat_draw (session, wish) VALUES (?, ?)').run('chat', JSON.stringify(earlier))
  await draw.close()
  draw = open()
  await draw.storeState()
  const card = { what: 'loras' as const, id: film.id, name: film.name, about: 'Film', bytes: film.bytes, fits: 'Fits small', model: { id: 'small', name: model.name } }
  expect(draw.replay('chat', card)).toMatchObject({
    text: 'a rider and a distant army, film grain', not: 'fog', seed: 7, modelId: 'small', loras: [{ id: film.id, strength: 0.8 }],
  })
  expect(draw.replay('other-chat', card)).toBeNull()
})

it('keeps shared model parts across restart and deletes only the last copy when all models using it go', async () => {
  const values = new Map([
    ['one.gguf', Buffer.from('one')], ['two.gguf', Buffer.from('two')],
    ['Qwen3-4B-Q4_K_M.gguf', Buffer.from('encoder')], ['flux2-vae.safetensors', Buffer.from('vae')],
  ])
  const at = (name: string) => {
    const data = values.get(name)!
    return { rfilename: name, size: data.length, lfs: { size: data.length, sha256: createHash('sha256').update(data).digest('hex') } }
  }
  const made = (siblings: object[], cardData = {}) => ({ sha: 'a'.repeat(40), siblings, cardData })
  const downloads: string[] = []
  vi.stubGlobal('fetch', (url: URL | string) => {
    const file = new URL(url).pathname.split('/').at(-1)!, data = values.get(file)!
    downloads.push(file)
    return Promise.resolve(new Response(new Uint8Array(data), { headers: { 'content-length': String(data.length) } }))
  })
  await draw.close()
  draw = new Draw({ db, folder, files, hardware: async () => LAPTOP, makeRoom: () => room(), onChange: () => {}, offered: [],
    asks: {
      bytes: async () => null,
      json: async (url) => {
        if (!url.includes('?blobs=true')) return [{ id: 'test/one' }, { id: 'test/two' }]
        if (url.includes('/unsloth/')) return made([at('Qwen3-4B-Q4_K_M.gguf')])
        if (url.includes('/Comfy-Org/Flux-2-Dev')) return made([{ ...at('flux2-vae.safetensors'), rfilename: 'split_files/vae/flux2-vae.safetensors' }])
        if (url.includes('/test/')) return made([at(url.includes('/one') ? 'one.gguf' : 'two.gguf')], { base_model: 'black-forest-labs/FLUX.2-klein-4B' })
        return {}
      },
    }, downloads: { freeSpace: async () => 1e12, retryMs: [] },
  })
  try {
    const { offers: [one, two] } = await draw.picturePage('bundle')
    expect((await draw.openPicture(one!.id)).parts).toHaveLength(3)
    expect((await draw.openPicture(two!.id)).parts).toHaveLength(3)
    const settled = async () => {
      for (let i = 0; i < 200; i++) {
        const s = await draw.get()
        if (!s.coming || s.coming.state === 'failed') return s
        await new Promise((ok) => setTimeout(ok, 20))
      }
      throw new Error('The fixture download did not end.')
    }
    await draw.fetch(one!.id); expect((await settled()).coming).toBeNull()
    await draw.fetch(two!.id); expect((await settled()).coming).toBeNull()
    expect(downloads.sort()).toEqual([...values.keys()].sort())
    // Files that lie there, for a model the app doesn't know yet, are taken as they are.
    const asks = downloads.length
    const kept = readFileSync(join(folder, 'draw', 'bundles.json'))
    rmSync(join(folder, 'draw', 'bundles.json'))
    await draw.close()
    draw = new Draw({ db, folder, files, hardware: async () => LAPTOP, makeRoom: () => room(), onChange: () => {}, offered: [],
      asks: { bytes: async () => null, json: async (url) => {
        if (!url.includes('?blobs=true')) return [{ id: 'test/one' }]
        if (url.includes('/unsloth/')) return made([at('Qwen3-4B-Q4_K_M.gguf')])
        if (url.includes('/Comfy-Org/Flux-2-Dev')) return made([{ ...at('flux2-vae.safetensors'), rfilename: 'split_files/vae/flux2-vae.safetensors' }])
        return url.includes('/test/') ? made([at('one.gguf')], { base_model: 'black-forest-labs/FLUX.2-klein-4B' }) : {}
      } }, downloads: { freeSpace: async () => 1e12, retryMs: [] } })
    const again = await draw.openPicture((await draw.picturePage('bundle')).offers[0]!.id)
    expect(again).toMatchObject({ state: 'here' })
    expect(downloads).toHaveLength(asks)
    await draw.close(); writeFileSync(join(folder, 'draw', 'bundles.json'), kept)
    draw = new Draw({ db, folder, files, hardware: async () => LAPTOP, makeRoom: () => room(), onChange: () => {}, offered: [] })
    await draw.close()
    draw = open()
    expect((await draw.get()).models.filter((m) => m.id === one!.id || m.id === two!.id)).toMatchObject([{ state: 'here' }, { state: 'here' }])
    const remaining = draw.removeModel(one!.id).models.find((m) => m.id === two!.id)
    expect(remaining?.parts).toMatchObject([
      { role: 'diffusion_model', name: 'two.gguf', here: true },
      { role: 'llm', here: true },
      { role: 'vae', here: true },
    ])
    expect(readdirSync(join(folder, 'draw', 'parts'))).toHaveLength(3)
    draw.removeModel(two!.id)
    expect(readdirSync(join(folder, 'draw', 'parts'))).toEqual([])
  } finally { vi.unstubAllGlobals() }
})

it('keeps the previous picture program when a staged update fails its first render', async () => {
  await draw.close()
  const staged = 'master-1500-123abcd', commands: string[] = []
  mkdirSync(join(folder, 'draw', 'programs', staged), { recursive: true })
  writeFileSync(join(folder, 'draw', 'programs', staged, program), 'candidate')
  writeFileSync(join(folder, 'draw', 'program.json'), JSON.stringify({ staged }))
  draw = new Draw({
    db, folder, files, hardware: async () => LAPTOP, makeRoom: () => room(), onChange: () => {}, offered: [model],
    command: (file, args) => {
      commands.push(file)
      return { program: process.execPath, args: file.includes(staged) ? ['-e', 'process.exit(1)'] : [join(import.meta.dirname, 'stand-in.mjs'), ...args] }
    }, thermometer: async () => null, free: () => ({ ram: 9e9, reservable: 9e9 }),
  })
  await draw.make(wish(), 1)
  const state = await done()
  expect(commands.map((p) => p.includes(staged))).toEqual([true, false])
  expect(state.drawn).toHaveLength(1)
  expect(state.program).toMatchObject({ version: 'master-1352-400a530', updateProblem: expect.any(String) })
  expect(readFileSync(join(folder, 'draw', 'program', program), 'utf8')).toBe('x')
})
