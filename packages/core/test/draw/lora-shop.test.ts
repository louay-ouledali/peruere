import { describe, expect, it } from 'vitest'
import { LARGEST, LoraShop, nameOf, vet } from '../../src/draw/lora-shop.ts'
import { RECIPES } from '../../src/draw/recipes.ts'

const SHA = 'a'.repeat(40), SUM = 'b'.repeat(64), ID = 'mira/WatercolorStyle-SDXL-LoRA'
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.alloc(20)])
const listed = (more: object = {}) => ({ id: ID, author: 'mira', downloads: 10, tags: ['lora'], gated: false, siblings: [{ rfilename: 'style.safetensors' }, { rfilename: 'a.png' }], cardData: { license: 'openrail++', instance_prompt: 'watercolor, wet paper' }, ...more })
const file = (rfilename: string, bytes = 9e6, sha256 = SUM) => ({ rfilename, size: bytes, lfs: { size: bytes, sha256 } })
const full = (more: object = {}, files: object[] = []) => ({ sha: SHA, siblings: [file('style.safetensors'), { rfilename: 'large.png', size: 2e6 }, { rfilename: 'a b.png', size: 90_000 }, ...files], ...more })
const recipe = RECIPES.find((r) => r.id === 'sdxl')!

const headers = (width: number) => {
  const b = Buffer.from(JSON.stringify({ 'lora_unet_0_attn2_to_k.lora_down.weight': { shape: [4, width] } }))
  const length = Buffer.alloc(8); length.writeBigUInt64LE(BigInt(b.length))
  return Buffer.concat([length, b])
}

describe('what the shop for LoRAs shows', () => {
  it('keeps named licences and access status, and leaves the existing content filter in force', () => {
    expect(vet(listed({ gated: 'manual', cardData: { license: 'cc-by-nc-4.0' } }))).toMatchObject({ gated: true, license: 'cc-by-nc-4.0' })
    expect(vet(listed({ cardData: { license: 'other', license_name: 'Custom terms' } }))?.license).toBe('Custom terms')
    expect(vet(listed({ cardData: { license: 'other' } }))?.license).toBe('')
    for (const bad of [{ disabled: true }, { id: '../x' }, { id: 'a/b/c' }, { tags: ['lora', 'not-for-all-audiences'] }, { id: 'x/nsfw-style' }, { id: 'x/a_celebrity_face' }, { cardData: { license: 'mit', instance_prompt: 'naked' } }, { siblings: [{ rfilename: 'nude_v1.safetensors' }] }]) expect(vet(listed(bad)), JSON.stringify(bad)).toBeNull()
    for (const v of [null, 'x', 5, [], {}]) expect(vet(v)).toBeNull()
    expect(nameOf('a/pixel-art-xl')).toBe('Pixel art')
  })
  it('uses two list requests for twelve cards and checks one selected file in a 90-file collection', async () => {
    const reads: [string, number, number][] = [], asked: string[] = []
    const collection = Array.from({ length: 90 }, (_, i) => file(`ink-${i}.safetensors`))
    const pageRows = [listed({ siblings: [...collection, { rfilename: '../bad.safetensors' }, null], downloads: { toString: null },
      tags: [null, 8, `base_model:adapter:${recipe.bases[0]}`], author: [], cardData: { license: 'mit', trigger_words: [null, 'ink'] } }),
      listed({ id: 'mira/gate', gated: 'auto' }), { id: [], siblings: false },
      ...Array.from({ length: 10 }, (_, i) => listed({ id: `mira/style-${i}`, cardData: { license: 'mit', description: {} } }))]
    const shop = new LoraShop({
      json: async (url) => {
        asked.push(url)
        if (!url.includes('blobs=true')) return pageRows
        return full({ siblings: [...collection, null, file('large.safetensors', LARGEST + 1), file('missing.safetensors', 9e6, ''),
          { rfilename: 'a b.png', size: 90_000 }] })
      },
      bytes: async (url) => { asked.push(url); return PNG },
      range: async (f, offset, length) => {
        reads.push([f.url, offset, length]); asked.push(f.url)
        return headers(f.url.endsWith('ink-1.safetensors') ? 768 : 2048).subarray(offset, offset + length)
      },
    })
    const { offers } = await shop.page(recipe, [ID], '')
    expect(offers).toHaveLength(12)
    const collectionOffer = offers.find((o) => o.id === ID)!
    expect(collectionOffer).toMatchObject({ name: 'Watercolor Style', by: 'mira', fits: 'yes', words: ['ink'] })
    expect(collectionOffer.files).toHaveLength(90)
    expect(offers.find((o) => o.id === 'mira/gate')).toMatchObject({ gated: true })
    expect(asked).toHaveLength(2)
    expect(reads).toHaveLength(0)
    const files = await shop.open(ID)
    expect(files.offer.files).toHaveLength(90)
    expect(files.file).toBeNull()
    expect(asked).toHaveLength(3)
    const open = await shop.open(ID, files.offer.files![1]!.id)
    expect(open.offer).toMatchObject({ fileName: 'ink-1.safetensors', fits: 'no' })
    expect(open.offer.pictures?.[0]).toBe(`https://huggingface.co/${ID}/resolve/${SHA}/a%20b.png`)
    expect(open.file?.sha256).toBe(SUM)
    expect(reads.map(([, at]) => at)).toEqual([0, 8])
    expect(asked).toHaveLength(6)
    expect(await shop.look(ID)).toMatch(/^data:image\/png;base64,/)
    expect(asked).toHaveLength(8)
    const before = reads.length
    await shop.find('sdxl', '')
    expect(reads).toHaveLength(before)
  })
  it('marks unnamed licences and links gated offers without reading their files', async () => {
    const asked: string[] = []
    const shop = new LoraShop({
      json: async (url) => { asked.push(url); return url.includes('?blobs=true') ? full() : [
        listed({ id: 'x/gate', gated: 'auto', cardData: { license: 'cc-by-nc-4.0' } }),
        listed({ id: 'x/unnamed', cardData: { license: 'other' } }),
        listed({ id: 'x/free', cardData: { license: 'mit' } }),
      ] },
      bytes: async () => Buffer.from('<html>'),
      range: async () => { throw new Error('Range unavailable') },
    })
    expect(await shop.find('sd1', 'nude art')).toEqual([])
    expect(asked).toEqual([])
    const { offers, unlicensed } = await shop.page(recipe, ['artist/my-model'], '', 'likes')
    expect(unlicensed).toBe(1)
    expect(offers).toMatchObject([{ id: 'x/gate', gated: true, terms: 'not for earning money', license: { url: 'https://huggingface.co/x/gate' } }, { id: 'x/unnamed', license: { name: 'Licence not listed' } }, { id: 'x/free', terms: 'free', fits: 'unknown' }])
    expect(asked.some((u) => u.includes('/x/gate'))).toBe(false)
    expect(asked.some((u) => new URL(u).searchParams.getAll('filter').includes('base_model:adapter:artist/my-model'))).toBe(true)
    expect(asked.some((u) => new URL(u).searchParams.getAll('filter').includes('base_model:adapter:stabilityai/stable-diffusion-xl-base-1.0'))).toBe(true)
    expect(await shop.look('x/free')).toBeNull()
  })
  it('uses the requested sort and follows the exact-model cursor past the first page', async () => {
    const ask = new LoraShop({
      json: async () => full(), bytes: async () => null,
      page: async (url) => {
        const q = new URL(url).searchParams
        expect(q.get('sort')).toBe('createdAt')
        if (!q.getAll('filter').includes('base_model:adapter:artist/my-model')) return { data: [], next: null }
        const start = q.has('cursor') ? 12 : 0
        return { data: Array.from({ length: 12 }, (_, i) => listed({ id: `artist/lora-${i + start}`, createdAt: new Date(30_000 - (i + start) * 1_000).toISOString() })), next: start ? null : 'more' }
      },
    })
    const exactRecipe = { ...recipe, bases: [], sisters: [] }
    const first = await ask.page(exactRecipe, ['artist/my-model'], '', 'createdAt')
    expect(first.offers).toHaveLength(12); expect(first.next).toBeTruthy()
    const second = await ask.page(exactRecipe, ['artist/my-model'], '', 'createdAt', first.next!)
    expect(second.offers).toHaveLength(12)
    expect(second.offers[0]!.id).toBe('artist/lora-12')
    expect(second.next).toBeNull()
  })
})

it('puts sure styles first, and says of a whole model that it is one', async () => {
  const row = (id: string, files: string[], tags: string[] = []) => ({ id, tags: ['lora', `base_model:adapter:${RECIPES.find((r) => r.id === 'sdxl')!.bases[0]}`, ...tags], siblings: files.map((rfilename) => ({ rfilename })), cardData: { license: 'mit' }, downloads: 5 })
  const rows = [row('a/Illustrious-v170', ['unet/model.safetensors', 'model_index.json']), row('a/Remacri', ['4x_remacri.safetensors'], ['upscaler']), row('a/plain', ['ink.safetensors']), row('a/surely', ['pytorch_lora_weights.safetensors'])]
  const big = { sha: 'a'.repeat(40), siblings: [{ rfilename: 'whole.safetensors', size: 6e9, lfs: { size: 6e9, sha256: 'b'.repeat(64) } }], cardData: { license: 'mit' }, tags: [] }
  const shop = new LoraShop({ json: async (url: string) => (url.includes('blobs=true') ? big : rows), bytes: async () => null })
  const { offers } = await shop.page(RECIPES.find((r) => r.id === 'sdxl')!, [], '')
  // The first page shows styles only. Who searches for the whole model by name finds it, and reads what it is. A tool that makes pictures larger is no style at all.
  expect(offers.map((o) => o.id)).toEqual(['a/surely', 'a/plain'])
  expect((await shop.page(RECIPES.find((r) => r.id === 'sdxl')!, [], 'illustrious')).offers.map((o) => o.id)).toEqual(['a/surely', 'a/plain', 'a/Illustrious-v170'])
  expect((await shop.open('a/Illustrious-v170')).offer.problem).toBe('This is a whole model, not a LoRA.')
})

it('shows copies of one style once, and no word where the maker wrote none', async () => {
  const sdxl = RECIPES.find((r) => r.id === 'sdxl')!, row = (id: string, prompt: string, downloads: number) => ({ id, tags: ['lora', `base_model:adapter:${sdxl.bases[0]}`], siblings: [{ rfilename: 'x.safetensors' }], cardData: { license: 'mit', instance_prompt: prompt }, downloads })
  const shop = new LoraShop({ json: async () => [row('a/pixel-art', 'None', 90), row('b/Pixel-Art', 'pixel art', 5), row('c/ink', 'ink style', 3)], bytes: async () => null })
  expect((await shop.page(sdxl, [], '')).offers.map((o) => [o.id, o.words])).toEqual([['a/pixel-art', []], ['c/ink', ['ink style']]])
})
