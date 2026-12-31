import { expect, it } from 'vitest'
import { drawArgs } from '../../src/draw/args.ts'
import { drawNeeds } from '../../src/draw/needs.ts'
import { DRAW_VERSION, programFor } from '../../src/draw/list.ts'
import { PictureShop } from '../../src/draw/picture-shop.ts'
import { pictureUpdate } from '../../src/draw/program.ts'
import { RECIPES, recipesOf } from '../../src/draw/recipes.ts'
import { LAPTOP } from '../tuning/samples.ts'

const SHA = 'a'.repeat(40)
const file = (rfilename: string, sum: string, size = 1e9) => ({ rfilename, size, lfs: { size, sha256: sum.repeat(64) } })
const model = (siblings: object[], cardData = {}, more = {}) => ({ sha: SHA, siblings, cardData, ...more })

it('takes the generation defaults and slot contract from an installed recipe, with independent shop fallbacks', () => {
  const recipes = recipesOf({ recipes: [{
    schema_version: 1, id: 'later', name: 'Later', model_url: 'https://huggingface.co/example/later',
    slots: [{ id: 'diffusion_model', required: true }, { id: 'next_encoder', required: true }],
    effective_features: { lora: false }, defaults: { width: 832, height: 1216, steps: 17, cfg_scale: 2, sampling_method: 'euler' },
  }, {
    schema_version: 1, id: 'z-image-turbo', name: 'Turbo', slots: [{ id: 'diffusion_model', required: true }, { id: 'llm', required: true }, { id: 'vae' }, { id: 'tae' }],
    required_any: [['tae', 'vae']], effective_features: { lora: false }, defaults: { steps: 10 },
  }] })
  const later = recipes.find((r) => r.id === 'later')!, turbo = recipes.find((r) => r.id === 'z-image-turbo')!
  expect(later).toMatchObject({ bases: ['example/later'], sizes: { tall: [832, 1216], wide: [1216, 832], square: [1000, 1000] }, lora: false, wording: { steps: 17, guidance: 2 } })
  expect(turbo).toMatchObject({ lora: false, slots: [{ id: 'diffusion_model' }, { id: 'llm', companions: [expect.objectContaining({ repo: 'unsloth/Qwen3-4B-Instruct-2507-GGUF' })] }, { id: 'vae' }], wording: { steps: 10 } })
  const args = drawArgs({ modelId: 'later', text: 'sample', width: 832, height: 1216, steps: 17, guidance: 2, seed: 1, loras: [] },
    later, { model: '', words: 'words', not: 'not', out: 'out', look: 'look', loras: 'loras' }, { diffusion_model: 'weights', next_encoder: 'encoder' })
  expect(args.slice(0, 4)).toEqual(['--diffusion-model', 'weights', '--next-encoder', 'encoder'])
})

it('lists only what the program can draw with, in two requests, and opens the recommended bundle with the public VAE', async () => {
  const paths: string[] = [], z = RECIPES.find((r) => r.id === 'z-image-turbo')!
  const source = z.sources![0]!, llm = z.slots[1]!.companions![0]!, vae = z.slots[2]!.companions![0]!
  const collection = Array.from({ length: 90 }, (_, i) => file(`model-${i}.gguf`, 'e'))
  collection[4] = file('model-Q4_K_M.gguf', 'e')
  const goodVae = { rfilename: vae.file, lfs: { size: 335_304_388, sha256: 'afc8e28272cd'.padEnd(64, 'd') } }
  const exact = 'other/drawing-model'
  const replies: Record<string, object> = {
    [source.repo]: model([file(source.file, 'b')]),
    [llm.repo]: model([file(llm.file, 'c')], { license: 'apache-2.0' }),
    [vae.repo]: model([goodVae], { license: 'apache-2.0' }),
    [exact]: model(collection, { base_model: 'cagliostrolab/animagine-xl-4.0' }),
  }
  const shop = new PictureShop({
    bytes: async () => null,
    json: async (url) => {
      paths.push(url); const repo = new URL(url).pathname.replace('/api/models/', '')
      if (!replies[repo]) throw new Error(`Unexpected request for ${repo}`)
      return replies[repo]
    },
    page: async (url) => {
      paths.push(url)
      return { data: [{ id: exact, siblings: [...collection, null, { rfilename: 4 }], downloads: {}, cardData: { base_model: ['cagliostrolab/animagine-xl-4.0', null], good: [5, 'Inked panels'] } },
        { id: 'other/unknown', downloads: 900_000, tags: [null], cardData: 'broken' }, { id: 'other/gate', gated: 'auto' }, { id: ['malformed'] },
        { id: 'other/uncensored', tags: ['text-to-image'] }, { id: 'other/celebrity' },
        ...Array.from({ length: 8 }, (_, i) => ({ id: `other/model-${i}` }))], next: null }
    },
  }, () => RECIPES.filter((r) => r.id !== 'flux2-klein-4b'))
  const first = await shop.page('')
  expect(paths).toHaveLength(2)
  // Without words nothing stands there that the program doesn't know, that needs an account, or that holds no model.
  expect(first.offers.map((o) => o.repo)).toEqual([source.repo, exact])
  const turbo = first.offers[0]!
  expect(turbo).toMatchObject({ repo: source.repo, recipe: z.id, recommended: '12gb', parts: [] })
  const anime = first.offers[1]!
  expect(anime).toMatchObject({ repo: exact, recipe: 'sdxl', anime: true, wording: { tags: true, adds: expect.stringContaining('masterpiece') }, good: ['Inked panels'] })
  expect(anime.files).toHaveLength(90)
  expect(anime.files![0]!.name).toBe('model-Q4_K_M.gguf')
  const search = await shop.page('drawing')
  expect(search.offers.find((o) => o.repo === 'other/gate')).toMatchObject({ gated: true, unavailable: expect.any(String) })
  expect(search.offers.some((o) => o.repo === 'other/uncensored' || o.repo === 'other/celebrity')).toBe(false)
  paths.length = 2
  const opened = await shop.open(turbo.id)
  expect(paths).toHaveLength(5)
  expect(opened.parts).toMatchObject([{ role: 'diffusion_model' }, { role: 'llm' }, { role: 'vae', file: { sha256: goodVae.lfs.sha256, bytes: 335_304_388 } }])
  expect(opened.parts.every((p) => p.file.url.includes('/resolve/' + SHA + '/'))).toBe(true)
  expect(paths.some((url) => url.includes('black-forest-labs/FLUX.1-schnell'))).toBe(false)
  await shop.open(search.offers.find((o) => o.repo === 'other/gate')!.id)
  expect(paths).toHaveLength(5)
})

it('requires the matching release asset and checksum before offering an update', () => {
  const base = programFor(LAPTOP)!
  const version = 'master-1500-123abcd', name = new URL(base.url).pathname.split('/').at(-1)!.replace('400a530', '123abcd')
  const browser_download_url = `https://github.com/leejet/stable-diffusion.cpp/releases/download/${version}/${name}`
  const asset = { name, browser_download_url, state: 'uploaded', size: 2e7, digest: `sha256:${SHA}000000000000000000000000` }
  const listing = (assets: object[]) => [{ tag_name: version, draft: false, assets }]
  expect(pictureUpdate(base, DRAW_VERSION, listing([asset]))).toMatchObject({ version, file: { name, bytes: 2e7 } })
  expect(pictureUpdate(base, DRAW_VERSION, listing([{ ...asset, digest: null }]))).toBeNull()
  expect(pictureUpdate(base, version, listing([asset]))).toBeNull()
})

it('resolves a new recipe and its declared file formats without an app recipe for that family', async () => {
  const repo = 'maker/next-model', weights = file('files/picture.future', 'a'), encoder = file('files/words.st', 'b')
  const recipes = recipesOf({ recipes: [{
    schema_version: 1, id: 'later', model_url: `https://huggingface.co/${repo}`,
    slots: [{ id: 'diffusion_model', required: true, extensions: ['future'] }, { id: 'abc_encoder', required: true, extensions: ['st'] }],
  }] })
  const shop = new PictureShop({
    bytes: async () => null,
    json: async (url) => new URL(url).pathname === `/api/models/${repo}` ? model([weights, encoder], {
      components: { diffusion_model: { file: weights.rfilename }, abc_encoder: { file: encoder.rfilename } },
    }) : [{ id: repo }],
  }, () => recipes)
  const page = await shop.page('next-model')
  expect(page.offers).toMatchObject([{ recipe: 'later', parts: [] }])
  expect([await shop.open(page.offers[0]!.id)]).toMatchObject([{ recipe: 'later', parts: [
    { role: 'diffusion_model', source: weights.rfilename }, { role: 'abc_encoder', source: encoder.rfilename },
  ] }])
})

it('estimates resource use for the given image size and replaces estimates with observed values', () => {
  const small = drawNeeds(LAPTOP, 4e9, [512, 512]), large = drawNeeds(LAPTOP, 4e9, [1024, 1024])
  expect(small.measured).toBe(false); expect(large.card!).toBeGreaterThan(small.card!)
  expect(drawNeeds(LAPTOP, 4e9, [1024, 1024], { width: 512, height: 512, card: null, ram: 7e9, seconds: 11 })).toMatchObject({ measured: true, card: null, ram: 7e9, seconds: 11 })
})

it('tells the family of a page without a base model by its pipeline, says nothing where it can not tell, and leaves styles out', async () => {
  const page = (id: string, tags: string[]) => ({ id, tags, siblings: [{ rfilename: `${id.split('/')[1]}.safetensors` }], downloads: 5 })
  const rows = [page('SG161222/Realistic_Vision_V5.1_noVAE', ['diffusers', 'safetensors', 'text-to-image', 'diffusers:StableDiffusionPipeline']),
    page('digiplay/majicMIX_realistic_v7', ['diffusers', 'text-to-image', 'diffusers:StableDiffusionPipeline']),
    page('somebody/turbo', ['text-to-image', 'diffusers:ZImagePipeline']), page('somebody/unknown', ['text-to-image']),
    page('somebody/style', ['lora', 'text-to-image', 'base_model:adapter:stabilityai/stable-diffusion-xl-base-1.0', 'diffusers:StableDiffusionXLPipeline'])]
  const shop = new PictureShop({ json: async () => rows, bytes: async () => null }, () => RECIPES)
  const { offers } = await shop.page('realistic')
  expect(Object.fromEntries(offers.map((o) => [o.repo.split('/')[1], o.recipe]))).toEqual({ 'Realistic_Vision_V5.1_noVAE': 'sd1', majicMIX_realistic_v7: 'sd1', turbo: 'z-image-turbo', unknown: null })
  expect(offers.map((o) => o.unavailable)).toEqual([undefined, undefined, undefined, undefined])
  expect(offers.at(-1)!.repo).toBe('somebody/unknown')
})
it('says a newer picture program is needed only after reading the weights', async () => {
  const bytes = 4096, row = { id: 'somebody/odd', tags: ['text-to-image', 'diffusers:StableDiffusionPipeline'], sha: SHA, siblings: [file('odd.safetensors', 'b', bytes)] }
  const header = Buffer.from(JSON.stringify({ 'some.other.weight': { dtype: 'F16', shape: [4, 1024], data_offsets: [0, 8] } })), head = Buffer.alloc(bytes)
  head.writeBigUInt64LE(BigInt(header.length)); header.copy(head, 8)
  const shop = new PictureShop({ json: async (url: string) => (url.includes('/api/models?') ? [row] : row), bytes: async () => null, range: async (_: unknown, offset: number, length: number) => head.subarray(offset, offset + length) } as never, () => RECIPES)
  const [offer] = (await shop.page('odd')).offers
  expect(offer!.unavailable).toBeUndefined()
  expect(await shop.open(offer!.id)).toMatchObject({ recipe: null, unavailable: 'Needs a newer picture program.' })
})

it('opens a maker\'s own page that holds only pieces with the single file the recipe names', async () => {
  const z = RECIPES.find((r) => r.id === 'z-image-turbo')!, source = z.sources![0]!, llm = z.slots[1]!.companions![0]!, vae = z.slots[2]!.companions![0]!, own = z.bases[0]!
  const replies: Record<string, object> = {
    [own]: model([file('transformer/part-00001-of-00003.safetensors', 'a')], { license: 'apache-2.0' }), [source.repo]: model([file(source.file, 'b')]),
    [llm.repo]: model([file(llm.file, 'c')], { license: 'apache-2.0' }), [vae.repo]: model([{ rfilename: vae.file, lfs: { size: 335_304_388, sha256: 'afc8e28272cd'.padEnd(64, 'd') } }], { license: 'apache-2.0' }),
  }
  const shop = new PictureShop({ bytes: async () => null, page: async () => ({ data: [{ id: own }], next: null }), json: async (url) => { const repo = new URL(url).pathname.replace('/api/models/', ''); if (!replies[repo]) throw new Error(`Unexpected request for ${repo}`); return replies[repo] } }, () => RECIPES)
  const offer = (await shop.page('z-image')).offers.find((o) => o.repo === own)!, opened = await shop.open(offer.id)
  expect(opened.unavailable).toBeUndefined(); expect(opened.parts.map((p) => p.role)).toEqual(['diffusion_model', 'llm', 'vae']); expect(opened.parts[0]!.file.url).toContain(source.repo)
})

it('takes the model itself and none of its helpers, one of many copies, and pictures from the text of a page', async () => {
  const names = (id: string, files: string[], tags: string[], downloads: number) => ({ id, tags: ['text-to-image', ...tags], siblings: files.map((rfilename) => ({ rfilename })), downloads })
  const xl = 'diffusers:StableDiffusionXLPipeline', rows = [
    // What stood on top of the store on 31 December 2026, and none of it could be drawn with.
    names('pack/Qwen-Image-2.1', ['loras/some_lora.safetensors', 'vae/qwen_image_vae.safetensors', 'text_encoders/qwen.safetensors', 'diffusion_models/qwen_image.safetensors'], [], 9e6),
    names('pack/Pieces-XL', ['unet/diffusion_pytorch_model.safetensors', 'text_encoder/model.safetensors'], [xl], 8e6),
    names('one/Photo-XL-v3', ['vae/a_vae.safetensors', 'loras/b.safetensors', 'text_encoders/c.safetensors', 'Photo-XL-v3.safetensors'], [xl], 500),
    names('two/Photo-XL-v3', ['Photo-XL-v3.safetensors'], [xl], 90), names('three/Photo_XL_v3-GGUF', ['photo.gguf'], [xl, 'base_model:quantized:one/Photo-XL-v3'], 80),
    names('one/Photo-XL-v3-Lightning', ['Photo-Lightning.safetensors'], [xl], 70), names('some/tiny-random-xl', ['tiny.safetensors'], [xl], 60),
    names('some/sd-turbo', ['sd_turbo.safetensors'], ['diffusers:StableDiffusionPipeline'], 50),
  ]
  const readme = '![logo](https://img.shields.io/badge/a.png) ![chart](benchmark.png) <img width="4" src="https://cdn-uploads.huggingface.co/production/uploads/a/b.png"> ![x](https://elsewhere.example/c.png) ![one](drawn.webp)'
  const asked: string[] = [], shop = new PictureShop({ page: async () => ({ data: rows, next: null }), json: async () => model([file('Photo-XL-v3.safetensors', 'a')]), text: async () => readme, bytes: async (url) => { asked.push(url); return null } }, () => RECIPES)
  const { offers } = await shop.page('', undefined, RECIPES.flatMap((r) => r.sources?.map((s) => s.repo) ?? []))
  expect(offers.map((o) => o.repo)).toEqual(['one/Photo-XL-v3', 'one/Photo-XL-v3-Lightning'])
  expect(offers[0]).toMatchObject({ name: 'Photo XL v3', recipe: 'sdxl', good: ['Realistic photos'] }); expect(offers[0]!.files!.map((f) => f.name)).toEqual(['Photo-XL-v3.safetensors'])
  expect(offers[1]).toMatchObject({ good: ['Realistic photos', 'Quick'], wording: { steps: 8, guidance: 2 } })
  expect(await shop.look('one/Photo-XL-v3')).toBeNull()
  expect(asked).toEqual(['https://cdn-uploads.huggingface.co/production/uploads/a/b.png', 'https://huggingface.co/one/Photo-XL-v3/resolve/main/drawn.webp'])
})
