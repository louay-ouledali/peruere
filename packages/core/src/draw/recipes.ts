import { DRAW_LIMITS, DRAW_SIZES, DRAW_USUAL, type DrawShape } from '@app/shared'
import type { Wording } from './list.ts'

export interface CompanionSource { repo: string; file: string; checksumPrefix?: string; bytes?: number }

export interface Recipe {
  id: string
  name: string
  bases: string[]
  sisters?: string[]
  /** The pipeline tags of Hugging Face that are this family, for a page that names no base model. */
  pipelines?: string[]
  slots: { id: string; companions?: CompanionSource[]; extensions?: string[] }[]
  sizes: Record<DrawShape, [number, number]>
  architectures?: string[]
  tensorPrefixes?: string[]
  lora: boolean
  loraTarget?: { names: RegExp; width: number }
  input?: 'initial' | 'reference'
  good?: string[]
  sampler: string
  scheduler?: string
  flowShift?: number
  diffusionFlashAttention?: boolean
  offload?: boolean
  hires?: boolean
  wording: Wording
  license?: string
  recommended?: '12gb'
  sources?: CompanionSource[]
}

const sentences = { tags: false, adds: '', not: '', ...DRAW_USUAL }
const classic = { slots: [{ id: 'model' }], lora: true, sampler: 'dpm++2m', wording: sentences, input: 'initial' as const }
const split = { sizes: DRAW_SIZES.sdxl!, sampler: 'euler', lora: true }
const shortPrompt = 'Lead with the people and their framing, then the other main subject, then place, light and style. Keep important details early in the CLIP context (77 tokens including special tokens). For a visible face, use a chest-up or half-body composition and a tall frame for one person. For photos, describe lens, light and skin texture. Use the exact color and object count, and omit generic quality slogans.'
const zPrompt = 'Write a photographer’s note in natural sentences. Give the kind of picture, people and framing, faces, objects, background, light and lens in that order. Use chest-up or half-body framing when faces matter. Describe skin, light and film concretely. Give each object’s count and each color directly. Place any visible lettering in quotes.'
const zExamples = [
  'Film still from a live-action movie. A battle-worn man in his forties stands in the foreground, seen from the chest up, facing the camera, his face sharp and clearly lit, sweat and dirt on his skin, short grey-black beard. He holds an old, dull katana with a chipped blade across his body. Behind him, slightly out of focus, a huge army of hundreds of soldiers with spears charges toward us through dust. Deep crimson red evening light, dark sky. Shot on 35mm film, 50mm lens, natural skin texture.',
  'Film still from a live-action movie. A woman in her thirties dressed as a modern ninja, dark layered cloth and worn leather, hood down, face uncovered and in sharp focus, natural skin with pores and a small scar on the cheek, wet black hair, calm fierce look into the camera. She holds one old, dull katana with both hands. Rainy night street in a cyberpunk city, crimson red signs reflecting on the wet ground, a crowd of armoured soldiers running toward her in the background. Half body, 85mm lens, natural skin texture.',
  'A cozy coffee shop front at dusk, a wooden sign above the door with the words "LOUAY\'S COFFEE" in clean white letters, on the window a small handwritten note that says "Open until 9". Warm light from inside, wet pavement, photo.',
  'Anime key visual, clean line art and cel shading, hand-painted background. A boy and a girl in school uniforms stand close together on a hill under a cherry tree at sunset, she laughs, he looks at her shyly, petals in the wind, a small town and the sea below. Warm orange and pink light.',
]
const fluxVae: CompanionSource = { repo: 'Comfy-Org/MOSS-Image', file: 'vae/flux2-vae.safetensors', checksumPrefix: '868fe7b343cc8f3a19dbcfcafbc3d5f888802be3f89bd81b65b3621a066ce8f3', bytes: 336_211_292 }
/** Source metadata for recipes the runtime advertises. */
const sources = new Map<string, Recipe>([
  ['ernie-image-turbo', {
    ...split, id: 'ernie-image-turbo', name: 'ERNIE-Image Turbo', bases: ['baidu/ERNIE-Image-Turbo'], license: 'apache-2.0',
    good: ['Text in pictures', 'Structured layouts', 'Realistic photos', 'Quick'],
    wording: { ...sentences, steps: 8, guidance: 1, guide: 'Use natural sentences for the scene, style, text placement and hierarchy. Give the exact lettering, size and color for each area.' },
    sources: [{ repo: 'unsloth/ERNIE-Image-Turbo-GGUF', file: 'ernie-image-turbo-Q4_0.gguf', checksumPrefix: 'b348c3727bc9f105d74026f42c9015d37bec3c9921b86015de853912dd34cd76' }],
    slots: [{ id: 'diffusion_model' }, { id: 'llm', companions: [
      { repo: 'unsloth/Ministral-3-3B-Instruct-2512-GGUF', file: 'Ministral-3-3B-Instruct-2512-Q4_K_M.gguf', checksumPrefix: 'fd46fc371ff0509bfa8657ac956b7de8534d7d9baaa4947975c0648c3aa397f4' },
    ] }, { id: 'vae', companions: [fluxVae] }],
  }],
  ['longcat-image', {
    ...split, id: 'longcat-image', name: 'LongCat Image', bases: ['meituan-longcat/LongCat-Image'], license: 'apache-2.0',
    good: ['Realistic photos', 'Text in pictures', 'Chinese lettering'],
    wording: { ...sentences, steps: 20, guidance: 4, guide: 'Describe the picture in natural language, including placement and exact visible text. Use Chinese or English according to the wish.' },
    sources: [{ repo: 'vantagewithai/LongCat-Image-GGUF', file: 'comfy/LongCat-Image-Q4_K_M.gguf', checksumPrefix: '8231f4f177bcb5422cd76028ce740183eda5541fc1b09f5aa6e95bd4fba6992c' }],
    slots: [{ id: 'diffusion_model' }, { id: 'llm', companions: [
      { repo: 'mradermacher/Qwen2.5-VL-7B-Instruct-GGUF', file: 'Qwen2.5-VL-7B-Instruct.Q4_K_M.gguf', checksumPrefix: '0f00a930ba3108b6861ddadf74d8ebbd82e257c63eba728e62c3e8970f5eed94' },
    ] }, { id: 'vae', companions: [
      { repo: 'Comfy-Org/Z-Image-Turbo', file: 'split_files/vae/ae.safetensors', checksumPrefix: 'afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38', bytes: 335_304_388 },
    ] }],
  }],
  ['moss-image-sft', {
    ...split, id: 'moss-image-sft', name: 'MOSS-Image SFT', bases: ['OpenMOSS-Team/MOSS-Image-SFT'], license: 'apache-2.0',
    good: ['Text in pictures', 'Structured layouts'], flowShift: 5,
    wording: { ...sentences, steps: 20, guidance: 3, guide: 'Use natural language for the scene and quoted, exact lettering. Describe relative position, order and scale when the layout matters.' },
    sources: [{ repo: 'leejet/MOSS-Image-SFT-GGUF', file: 'MOSS-Image-SFT-Q4_0.gguf', checksumPrefix: 'b59d2461fa431d670471f74ab54fd90a0bfb36799fd3ffbec1cf103568a883b8' }],
    slots: [{ id: 'diffusion_model' }, { id: 'llm', companions: [
      { repo: 'unsloth/Qwen3.5-9B-GGUF', file: 'Qwen3.5-9B-Q4_K_M.gguf', checksumPrefix: '03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8' },
    ] }, { id: 'tokenizer', extensions: ['json'], companions: [
      { repo: 'OpenMOSS-Team/MOSS-Image-Base', file: 'tokenizer/tokenizer.json', checksumPrefix: '06b9509352d2af50381ab2247e083b80d32d5c0aba91c272ca9ff729b6a0e523', bytes: 19_989_325 },
    ] }, { id: 'vae', companions: [fluxVae] }],
  }],
])
export const ANIMAGINE = 'cagliostrolab/animagine-xl-4.0'
const ILLUSTRIOUS = 'OnomaAIResearch/Illustrious-xl-early-release-v0'
export const RECIPES: Recipe[] = [
  { ...classic, id: 'sd1', name: 'Stable Diffusion 1.5', pipelines: ['diffusers:StableDiffusionPipeline'], bases: ['stable-diffusion-v1-5/stable-diffusion-v1-5', 'runwayml/stable-diffusion-v1-5'], sizes: DRAW_SIZES.sd1!, scheduler: 'discrete' },
  { ...classic, id: 'sdxl', name: 'Stable Diffusion XL', pipelines: ['diffusers:StableDiffusionXLPipeline'], bases: ['stabilityai/stable-diffusion-xl-base-1.0'], sisters: [ILLUSTRIOUS, ANIMAGINE, 'LyliaEngine/NoobAI-XL-V1.1', 'AstraliteHeart/pony-diffusion-v6-xl', 'SG161222/RealVisXL_V5.0'], sizes: DRAW_SIZES.sdxl!, scheduler: 'karras', wording: { ...sentences, guide: shortPrompt } },
  {
    ...split, id: 'z-image-turbo', name: 'Z-Image Turbo', pipelines: ['diffusers:ZImagePipeline'], architectures: ['z-image', 'z_image'], bases: ['Tongyi-MAI/Z-Image-Turbo'], license: 'apache-2.0',
    recommended: '12gb', good: ['Realistic photos', 'Text in pictures', 'General illustration'], diffusionFlashAttention: true,
    wording: { ...sentences, steps: 9, guidance: 1, guide: zPrompt, examples: zExamples },
    slots: [{ id: 'diffusion_model' }, { id: 'llm', companions: [{ repo: 'unsloth/Qwen3-4B-Instruct-2507-GGUF', file: 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf' }] }, { id: 'vae', companions: [
      { repo: 'Comfy-Org/Z-Image-Turbo', file: 'split_files/vae/ae.safetensors', checksumPrefix: 'afc8e28272cd', bytes: 335_304_388 },
      { repo: 'black-forest-labs/FLUX.1-schnell', file: 'ae.safetensors', checksumPrefix: 'afc8e28272cd', bytes: 335_304_388 },
    ] }],
    loraTarget: { names: /(?:^|[._])(?:noise_refiner|context_refiner|layers[._]\d+[._]attention)[._]/i, width: 3840 },
    sources: [{ repo: 'jayn7/Z-Image-Turbo-GGUF', file: 'z_image_turbo-Q4_K_M.gguf' }],
  },
  {
    ...split, id: 'flux2-klein-4b', name: 'FLUX.2 Klein 4B', pipelines: ['diffusers:Flux2KleinPipeline'], architectures: ['flux2-klein-4b'], bases: ['black-forest-labs/FLUX.2-klein-4B'], license: 'apache-2.0',
    input: 'reference', good: ['Quick', 'Image editing'], diffusionFlashAttention: true,
    wording: { ...sentences, steps: 4, guidance: 1, guide: 'Use natural sentences for subject, action, style and layout. For an edit, describe the specific change and what to preserve.' },
    loraTarget: { names: /(?:^|[._])(?:double_stream_modulation_(?:img|txt)|single_stream_modulation|to_qkv_mlp_proj)[._]/i, width: 3072 },
    slots: [{ id: 'diffusion_model' }, { id: 'llm', companions: [{ repo: 'unsloth/Qwen3-4B-GGUF', file: 'Qwen3-4B-Q4_K_M.gguf' }] }, { id: 'vae', companions: [{ repo: 'Comfy-Org/Flux-2-Dev', file: 'split_files/vae/flux2-vae.safetensors' }] }],
    sources: [{ repo: 'leejet/FLUX.2-klein-4B-GGUF', file: 'flux-2-klein-4b-Q4_0.gguf' }],
  },
]
export function recipeId(id: string): string {
  if (['sd1-5', 'sd1x', 'sd1-checkpoint'].includes(id)) return 'sd1'
  if (['sdxl-base', 'sdxl-checkpoint'].includes(id)) return 'sdxl'
  return id
}
export const repoId = (v: unknown): v is string => typeof v === 'string' && /^\w[\w.-]{0,99}\/\w[\w.-]{0,99}$/.test(v)
export const object = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
export const strings = (v: unknown): string[] => Array.isArray(v) ? v.filter((s): s is string => typeof s === 'string') : []
export const words = (v: unknown, max: number): string => typeof v === 'string' ? v.replace(/[<>\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''
const extensionsOf = (value: unknown): string[] => strings(value).map((s) => s.toLowerCase().replace(/^\./, '')).filter((s) => /^[a-z0-9]{1,24}$/.test(s))

/** The binary owns its slot list, features and generation defaults. Shop metadata fills in fields it does not publish. */
export function recipesOf(value: unknown): Recipe[] {
  const rows = object(value).recipes
  const recipes = new Map(RECIPES.map((r) => [r.id, r]))
  if (!Array.isArray(rows)) return [...recipes.values()]
  for (const raw of rows) {
    const row = object(raw), defaults = object(row.defaults)
    if (row.schema_version !== 1 || typeof row.id !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/.test(row.id) || !Array.isArray(row.slots)) continue
    const id = recipeId(row.id), fallback = recipes.get(id) ?? sources.get(id)
    const required = new Set(row.slots.filter((s) => object(s).required === true).map((s) => object(s).id))
    if (Array.isArray(row.required_any)) for (const group of row.required_any) {
      const options = strings(group)
      const chosen = fallback?.slots.find((s) => options.includes(s.id))
      if (chosen || options[0]) required.add(chosen?.id ?? options[0])
    }
    const descriptors = row.slots.map(object)
    const slots = descriptors.map((s) => s.id).filter((s): s is string => typeof s === 'string' && /^[a-z][a-z0-9_]*$/.test(s))
    if (!required.size || [...required].some((s) => typeof s !== 'string' || !slots.includes(s)) || (typeof row.mode === 'string' && /video/i.test(row.mode)) || slots.some((s) => s.startsWith('high_noise'))) continue
    const selected = slots.filter((s) => required.has(s) || fallback?.slots.some((f) => f.id === s))
    if (!selected.some((s) => s === 'model' || s === 'diffusion_model')) continue
    const repo = typeof row.model_url === 'string' ? /^https:\/\/huggingface\.co\/([^?#]+)\/?$/.exec(row.model_url)?.[1]?.replace(/\/$/, '') : undefined
    const number = (v: unknown, min: number, max: number, back: number): number => typeof v === 'number' && v >= min && v <= max ? v : back
    const sizes = fallback?.sizes ?? DRAW_SIZES.sdxl!
    const [min, max] = DRAW_LIMITS.side
    const width = number(defaults.width, min, max, sizes.square[0]), height = number(defaults.height, min, max, sizes.square[1])
    const native: [number, number] = width % 8 === 0 && height % 8 === 0 && width * height <= DRAW_LIMITS.pixels ? [width, height] : sizes.square
    const side = Math.floor(Math.sqrt(native[0] * native[1]) / 8) * 8
    const wording: Wording = fallback?.wording ?? sentences
    const features = object(row.effective_features)
    recipes.set(id, {
      ...fallback, id, architectures: [...new Set([...strings(row.architectures), ...fallback?.architectures ?? []])],
      tensorPrefixes: [...new Set([...strings(row.tensor_prefixes).filter(Boolean), ...fallback?.tensorPrefixes ?? []])],
      name: words(row.name, 100) || id,
      bases: [...new Set([...(repoId(repo) ? [repo] : []), ...(fallback?.bases ?? [])])],
      slots: selected.map((id) => {
        const formats = extensionsOf(descriptors.find((s) => s.id === id)?.extensions)
        return { ...fallback?.slots.find((f) => f.id === id), id, ...(formats.length ? { extensions: formats } : {}) }
      }),
      sizes: fallback
        ? { ...sizes, ...(native[0] === native[1] ? { square: native } : native[0] > native[1] ? { wide: native } : { tall: native }) }
        : { square: [side, side], wide: [Math.max(...native), Math.min(...native)], tall: [Math.min(...native), Math.max(...native)] },
      lora: typeof features.lora === 'boolean' ? features.lora : fallback?.lora ?? false,
      hires: features.hires === true,
      input: features.ref_images === true ? 'reference' : features.img2img === true ? 'initial' : features.img2img === false ? undefined : fallback?.input,
      sampler: words(defaults.sampling_method, 40) || fallback?.sampler || 'euler',
      scheduler: words(defaults.scheduler, 40) || fallback?.scheduler,
      flowShift: typeof defaults.flow_shift === 'number' && Number.isFinite(defaults.flow_shift) ? defaults.flow_shift : fallback?.flowShift,
      good: [...new Set([...strings(row.capabilities).map((text) => words(text, 100)).filter(Boolean), ...fallback?.good ?? []])],
      wording: { ...wording, tags: typeof defaults.prompt_format === 'string' ? defaults.prompt_format === 'tags' : wording.tags,
        guide: words(defaults.prompt_guide, 600) || wording.guide,
        steps: number(defaults.steps, 1, 100, wording.steps), guidance: number(defaults.cfg_scale, 1, 20, wording.guidance) },
    })
  }
  return [...recipes.values()]
}
