import type { DraftPlan, FileRole, ModelSpec, Sampling } from '@app/shared'
import { GEMMA_THINK, QWEN35_THINK, QWEN4_THINK } from '../tuning/place.ts'

/**
 * The models the store offers. Sizes, sums, revisions and licences come from the Hugging Face API; layout, context memory and limits from the header of each file, read with gguf.ts.
 * Efforts and sampling come from the maker's model card and from the chat template inside the file.
 * After any change run `node packages/core/test/store/check-catalog.ts`: it compares every entry with its source.
 */
const CHECKED = '2026-12-25', LATER = '2026-12-27'

type Settings = ModelSpec['sampling']
const both = (s: Sampling): Settings => ({ thinking: s, plain: s })
const QWEN_SMALL: Settings = { thinking: { temperature: 1, top_p: 0.95, top_k: 20, min_p: 0, presence_penalty: 1.5 }, plain: { temperature: 1, top_p: 1, top_k: 20, min_p: 0, presence_penalty: 2 } }
const QWEN_35: Settings = { thinking: { temperature: 1, top_p: 0.95, top_k: 20, min_p: 0, presence_penalty: 1.5 }, plain: { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, presence_penalty: 1.5 } }
const QWEN_BIG: Settings = { thinking: { temperature: 1, top_p: 0.95, top_k: 20, min_p: 0, presence_penalty: 0 }, plain: { temperature: 0.7, top_p: 0.8, top_k: 20, min_p: 0, presence_penalty: 1.5 } }
const GEMMA = both({ temperature: 1, top_p: 0.95, top_k: 64 })
const MUSE = GEMMA, MUSE_DRAFT: DraftPlan = { kind: 'dflash2', tokens: 4 }, BONSAI_DRAFT: DraftPlan = { kind: 'mtp', tokens: 3, sure: 0.1 }
const GPT_OSS = both({ temperature: 1, top_p: 1 })
const CODER = both({ temperature: 1, top_p: 0.95, top_k: 40 })
const ORNITH = both({ temperature: 0.6, top_p: 0.95, top_k: 20 })

type Entry = Omit<ModelSpec, 'source' | 'files' | 'pictures' | 'checkedAt'> & { repo: string; revision: string; files: [role: FileRole, path: string, bytes: number, sha256: string, /** Only when it comes from somewhere else than the model. */ from?: { repo: string; revision: string }][]; checkedAt?: string }

function model({ repo, revision, files, ...rest }: Entry): ModelSpec {
  return {
    ...rest,
    source: { repo, revision, url: `https://huggingface.co/${repo}` },
    // The revision is part of the address, so a file can't change behind the app's back.
    files: files.map(([role, path, bytes, sha256, from]) => ({ name: path.split('/').pop()!, url: `https://huggingface.co/${from?.repo ?? repo}/resolve/${from?.revision ?? revision}/${path}`, bytes, sha256, role })),
    pictures: files.some(([role]) => role === 'vision'),
    ...(files.some(([role]) => role === 'draft') ? { draftBytes: files.reduce((n, [role, , bytes]) => n + (role === 'draft' ? bytes : 0), 0) } : {}),
    checkedAt: rest.checkedAt ?? CHECKED,
  }
}

/**
 * Smallest first. Things worth knowing:
 * - paramsB leaves out lookup tables and built-in draft heads. activeParamsB is the maker's figure, except for Ornith, where it is computed from the file.
 * - Qwen3.8 has low, medium and xhigh. Its template treats "high" as xhigh, so "high" is its full effort.
 * - gpt-oss and Muse Glimmer can't stop thinking completely, so they have no "off".
 * - Muse Glimmer in 3 bits brings a small draft model of another maker (DFlash 2). Measured on 27 December with a 12 GB card: 49 tokens per second.
 * - Bonsai is Qwen3.8 27B squeezed to three values per weight by its maker. It guesses three words ahead, and stops when it is unsure.
 */
const MODELS: ModelSpec[] = [
  model({
    id: 'qwen3.5-0.8b', name: 'Qwen3.5 0.8B', maker: 'Alibaba', quant: 'UD-Q4_K_XL',
    summary: 'Tiny and quick, also without a graphics card. Good for titles, short summaries and simple questions, not for hard ones.',
    strengths: ['small-jobs', 'chat', 'pictures'], license: { name: 'Apache 2.0', url: 'https://huggingface.co/Qwen/Qwen3.5-0.8B/blob/main/LICENSE', commercialUse: true },
    repo: 'unsloth/Qwen3.5-0.8B-GGUF', revision: '6ab461498e2023f6e3c1baea90a8f0fe38ab64d0',
    files: [
      ['weights', 'Qwen3.5-0.8B-UD-Q4_K_XL.gguf', 558_772_480, '3177ebd67afe4438374da19e690bc1b98756f7e0fea9240e1be404336156a7b5'],
      ['vision', 'mmproj-F16.gguf', 204_987_232, '56e4c6cfe73b0c82e3e82bc518d7591997e61d81f723fc41a586f4fa69ea2453'],
    ],
    paramsB: 0.8, activeParamsB: 0.8, layout: { layers: 24, expertBytes: 0, lookupBytes: 0, denseBytes: 558_772_480 },
    contextMax: 262_144, kvBytesPerToken: 12_288, kvFixedBytes: 20_201_472,
    efforts: ['off', 'short', 'high'], think: QWEN35_THINK, defaultEffort: 'off', tools: true, drafts: 'none', sampling: QWEN_SMALL,
  }),
  model({
    id: 'qwen3.5-2b', name: 'Qwen3.5 2B', maker: 'Alibaba', quant: 'UD-Q4_K_XL',
    summary: 'A light helper for older computers. Answers simple questions and looks at pictures.',
    strengths: ['small-jobs', 'chat', 'pictures', 'writing'], license: { name: 'Apache 2.0', url: 'https://huggingface.co/Qwen/Qwen3.5-2B/blob/main/LICENSE', commercialUse: true },
    repo: 'unsloth/Qwen3.5-2B-GGUF', revision: 'f6d5376be1edb4d416d56da11e5397a961aca8ae',
    files: [
      ['weights', 'Qwen3.5-2B-UD-Q4_K_XL.gguf', 1_339_752_704, '0af96165ea615bea39a04118d63f0b6d35908aea850ee4a51aa6151d851b8b35'],
      ['vision', 'mmproj-F16.gguf', 668_227_264, '7035e9cb8d7c6a9681d07eef9a364783e86ea4cd73faab2eabb4f43a101830c7'],
    ],
    paramsB: 1.9, activeParamsB: 1.9, layout: { layers: 24, expertBytes: 0, lookupBytes: 0, denseBytes: 1_339_752_704 },
    contextMax: 262_144, kvBytesPerToken: 12_288, kvFixedBytes: 20_201_472,
    efforts: ['off', 'short', 'high'], think: QWEN35_THINK, defaultEffort: 'off', tools: true, drafts: 'none', sampling: QWEN_SMALL,
  }),
  model({
    id: 'gemma-4-e2b', name: 'Gemma 4 E2B', maker: 'Google', quant: 'UD-Q4_K_XL',
    summary: 'A small all-rounder that needs little memory. Good for everyday chat and short texts.',
    strengths: ['chat', 'small-jobs', 'writing', 'pictures'], license: { name: 'Apache 2.0', url: 'https://ai.google.dev/gemma/docs/gemma_4_license', commercialUse: true },
    repo: 'unsloth/gemma-4-E2B-it-qat-GGUF', revision: '66a399f68ddd113b06dff02fca9523e55465d11d',
    files: [
      ['weights', 'gemma-4-E2B-it-qat-UD-Q4_K_XL.gguf', 2_620_370_976, 'e531007218dfab990486a5de7676a6932d6ea8dea233d1f698d7c21cf8a16889'],
      ['vision', 'mmproj-F16.gguf', 985_654_080, '13c8966d1635d02e6727f27402880614906fa291850c07feda18dbcddf2291b6'],
      ['draft', 'mtp-gemma-4-E2B-it.gguf', 59_235_648, '586f2460b909008640981ec34060aa864e03c144fbabfb3173c4335087e4aae0'],
    ],
    paramsB: 2.3, activeParamsB: 2.3, layout: { layers: 35, expertBytes: 0, lookupBytes: 1_321_205_760, denseBytes: 1_299_165_216 },
    contextMax: 131_072, kvBytesPerToken: 6_144, kvFixedBytes: 31_457_280,
    efforts: ['off', 'short', 'high'], think: GEMMA_THINK, defaultEffort: 'short', tools: true, drafts: 'file', sampling: GEMMA,
  }),
  model({
    id: 'qwen3.5-4b', name: 'Qwen3.5 4B', maker: 'Alibaba', quant: 'UD-Q4_K_XL',
    summary: 'Small but capable. Reads long texts, looks at pictures and can use tools.',
    strengths: ['chat', 'small-jobs', 'pictures', 'tools', 'long-reading'], license: { name: 'Apache 2.0', url: 'https://huggingface.co/Qwen/Qwen3.5-4B/blob/main/LICENSE', commercialUse: true },
    repo: 'unsloth/Qwen3.5-4B-GGUF', revision: 'e87f176479d0855a907a41277aca2f8ee7a09523',
    files: [
      ['weights', 'Qwen3.5-4B-UD-Q4_K_XL.gguf', 2_912_109_728, 'b252c5610a42ca82d20fe2a12813e9d069eed89292907e26c783eeb0bc961bc7'],
      ['vision', 'mmproj-F16.gguf', 672_423_616, 'cd88edcf8d031894960bb0c9c5b9b7e1fea6ebee02b9f7ce925a00d12891f864'],
    ],
    paramsB: 4.2, activeParamsB: 4.2, layout: { layers: 32, expertBytes: 0, lookupBytes: 0, denseBytes: 2_912_109_728 },
    contextMax: 262_144, kvBytesPerToken: 32_768, kvFixedBytes: 52_690_944,
    efforts: ['off', 'short', 'high'], think: QWEN35_THINK, defaultEffort: 'high', tools: true, drafts: 'none', sampling: QWEN_35,
  }),
  model({
    id: 'gemma-4-e4b', name: 'Gemma 4 E4B', maker: 'Google', quant: 'UD-Q4_K_XL',
    summary: 'The bigger sister of Gemma 4 E2B. Clearer answers, still easy on the memory.',
    strengths: ['chat', 'writing', 'pictures', 'small-jobs'], license: { name: 'Apache 2.0', url: 'https://ai.google.dev/gemma/docs/gemma_4_license', commercialUse: true },
    repo: 'unsloth/gemma-4-E4B-it-qat-GGUF', revision: '8c5a9e4fd5482e2be20fe0bf013b4c262a8f4265',
    files: [
      ['weights', 'gemma-4-E4B-it-qat-UD-Q4_K_XL.gguf', 4_215_695_776, 'df0fd4ee07072c607c29a0a1cb4f98918426cca12f45a2776bdd6ee6d09a4de3'],
      ['vision', 'mmproj-F16.gguf', 990_372_672, '6a255159ee4b01b304f633a57f017dd7d5a69d30fff52abb2614bf0813cef034'],
      ['draft', 'mtp-gemma-4-E4B-it.gguf', 59_678_016, '423074e537504b4f9ec5eafed5c639fac82c96631626efccacdd3c4039b20605'],
    ],
    paramsB: 4.6, activeParamsB: 4.6, layout: { layers: 42, expertBytes: 0, lookupBytes: 1_585_446_912, denseBytes: 2_630_248_864 },
    contextMax: 131_072, kvBytesPerToken: 16_384, kvFixedBytes: 104_857_600,
    efforts: ['off', 'short', 'high'], think: GEMMA_THINK, defaultEffort: 'short', tools: true, drafts: 'file', sampling: GEMMA,
  }),
  model({
    id: 'qwen3.5-9b', name: 'Qwen3.5 9B', maker: 'Alibaba', quant: 'UD-Q4_K_XL',
    summary: 'A good middle size for chat, first steps in code and pictures.',
    strengths: ['chat', 'code', 'pictures', 'tools', 'reasoning'], license: { name: 'Apache 2.0', url: 'https://huggingface.co/Qwen/Qwen3.5-9B/blob/main/LICENSE', commercialUse: true },
    repo: 'unsloth/Qwen3.5-9B-GGUF', revision: '3885219b6810b007914f3a7950a8d1b469d598a5',
    files: [
      ['weights', 'Qwen3.5-9B-UD-Q4_K_XL.gguf', 5_966_095_584, '6f5d30666c2d8ae16a306e616d95341dcf3cc46810df84d7e6f5a7d1e4c1b293'],
      ['vision', 'mmproj-F16.gguf', 918_166_080, 'f70dc3509053962b0d0d3ee8a7eacebf5d60aa560cad78254ae8698516ae029f'],
    ],
    paramsB: 9, activeParamsB: 9, layout: { layers: 32, expertBytes: 0, lookupBytes: 0, denseBytes: 5_966_095_584, wordBytes: 572_129_280 },
    contextMax: 262_144, kvBytesPerToken: 32_768, kvFixedBytes: 52_690_944,
    efforts: ['off', 'short', 'high'], think: QWEN35_THINK, defaultEffort: 'high', tools: true, drafts: 'none', sampling: QWEN_35,
  }),
  model({
    id: 'ornith-1.5-9b', name: 'Ornith 1.5 9B', maker: 'Ornith AI', quant: 'Q5_K_M', checkedAt: LATER,
    summary: 'Good with tools and first steps in code, and quick on a card with 10 GB.',
    strengths: ['tools', 'code', 'chat', 'reasoning', 'pictures'], license: { name: 'MIT', url: 'https://huggingface.co/ornith-ai/Ornith-1.5-9B/blob/main/LICENSE', commercialUse: true },
    repo: 'ornith-ai/Ornith-1.5-9B-GGUF', revision: 'abdd624b12ebf020b767fff532ff44fe552b28c3',
    files: [
      ['weights', 'Ornith-1.5-9B-Q5_K_M.gguf', 6_642_544_576, 'e4d9634a3b6546a5c00a8680568fe1125f6c98c704ee51ae52ba07650fb4247d'],
      ['vision', 'mmproj-Ornith-1.5-9B-BF16.gguf', 921_704_672, '626f9f90627402a6bf4a999111d0fbd69b5fcca7aa8ba089d69e5f10e8858e1d'],
    ],
    paramsB: 9, activeParamsB: 9, layout: { layers: 32, expertBytes: 0, lookupBytes: 0, denseBytes: 6_642_544_576, wordBytes: 699_269_120 },
    contextMax: 262_144, kvBytesPerToken: 32_768, kvFixedBytes: 52_690_944,
    efforts: ['off', 'short', 'high'], think: QWEN35_THINK, defaultEffort: 'high', tools: true, drafts: 'built-in', sampling: ORNITH,
  }),
  model({
    id: 'gemma-4-12b', name: 'Gemma 4 12B', maker: 'Google', quant: 'UD-Q4_K_XL',
    summary: 'Writes well in many languages and is quick on a card with 10 to 12 GB.',
    strengths: ['writing', 'chat', 'reasoning', 'pictures', 'tools'], license: { name: 'Apache 2.0', url: 'https://ai.google.dev/gemma/docs/gemma_4_license', commercialUse: true },
    repo: 'unsloth/gemma-4-12B-it-qat-GGUF', revision: '980b060c40a8539ac159e0501a3e0f66a6365af3',
    files: [
      ['weights', 'gemma-4-12B-it-qat-UD-Q4_K_XL.gguf', 6_716_356_800, '90fd44e29e0d7cffeb0fd00dc73cfdab9ed0b0e95306ecf7821ea634c940c370'],
      ['vision', 'mmproj-F16.gguf', 175_115_840, 'ecc4e93128da8363b7dbf2193eab98cf1142353f52ceaa0c95c0872997aaadd3'],
      ['draft', 'mtp-gemma-4-12B-it.gguf', 253_708_800, 'fcb35dea42c71333db904cee11baac525c9ef872818ee3753f6cb156f3c6f4f6'],
    ],
    paramsB: 11.9, activeParamsB: 11.9, layout: { layers: 48, expertBytes: 0, lookupBytes: 0, denseBytes: 6_716_356_800 },
    contextMax: 262_144, kvBytesPerToken: 16_384, kvFixedBytes: 1_006_632_960,
    efforts: ['off', 'short', 'high'], think: GEMMA_THINK, defaultEffort: 'short', tools: true, drafts: 'file', sampling: GEMMA,
  }),
  model({
    id: 'gpt-oss-20b', name: 'gpt-oss 20B', maker: 'OpenAI', quant: 'MXFP4',
    summary: 'Thinks before it answers and stays quick, because it uses only a part of itself for each word. Text only.',
    strengths: ['reasoning', 'chat', 'tools', 'code'], license: { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0', commercialUse: true },
    repo: 'ggml-org/gpt-oss-20b-GGUF', revision: '41e8a94d15d62070b36cf4553a0250717ecf46b8',
    files: [
      ['weights', 'gpt-oss-20b-MXFP4.gguf', 12_109_566_624, '27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901'],
    ],
    paramsB: 20.9, activeParamsB: 3.6, layout: { layers: 24, expertBytes: 10_178_887_680, lookupBytes: 0, denseBytes: 1_930_678_944, wordBytes: 615_329_280 },
    contextMax: 131_072, kvBytesPerToken: 24_576, kvFixedBytes: 56_623_104,
    efforts: ['low', 'high'], defaultEffort: 'low', tools: true, drafts: 'none', sampling: GPT_OSS,
  }),
  model({
    id: 'gemma-4-26b-a4b', name: 'Gemma 4 26B', maker: 'Google', quant: 'UD-Q4_K_XL',
    summary: 'A large model that runs like a small one. A good choice when the card is small but there is enough memory.',
    strengths: ['chat', 'writing', 'reasoning', 'pictures', 'tools'], license: { name: 'Apache 2.0', url: 'https://ai.google.dev/gemma/docs/gemma_4_license', commercialUse: true },
    repo: 'unsloth/gemma-4-26B-A4B-it-qat-GGUF', revision: '7b92b5b28818151e8669af2e45e88d6086f490dd',
    files: [
      ['weights', 'gemma-4-26B-A4B-it-qat-UD-Q4_K_XL.gguf', 14_249_047_104, 'a7c5bc715f5ff8e99a3e8901ce7d2b42b402c669bf24f7c5250747633d0f5891'],
      ['vision', 'mmproj-F16.gguf', 1_193_058_784, 'd00f211a7d4f7fb19bd9b75d8e9342eccffb5920b08fd9562167560fdfcc5dd1'],
      ['draft', 'mtp-gemma-4-26B-A4B-it.gguf', 251_939_328, '7272d97595f0d4c74bd7b623492b7dbdaafd8b7c72f329a8270ba4eca68f768a'],
    ],
    paramsB: 25.2, activeParamsB: 3.8, layout: { layers: 30, expertBytes: 12_846_382_080, lookupBytes: 0, denseBytes: 1_402_665_024 },
    contextMax: 262_144, kvBytesPerToken: 20_480, kvFixedBytes: 629_145_600,
    efforts: ['off', 'short', 'high'], think: GEMMA_THINK, defaultEffort: 'short', tools: true, drafts: 'file', sampling: GEMMA,
  }),
  model({
    id: 'bonsai-2.5-27b', name: 'Bonsai 2.5 27B', maker: 'Prism ML', quant: 'Q2_0', checkedAt: LATER,
    summary: 'Qwen3.8 27B made very small by its maker, so it runs on a card with 12 GB. Good at code and longer tasks.',
    strengths: ['code', 'reasoning', 'tools', 'chat', 'pictures'], license: { name: 'Apache 2.0', url: 'https://huggingface.co/prism-ml/Ternary-Bonsai-2.5-27B-GGUF/blob/main/LICENSE', commercialUse: true },
    repo: 'prism-ml/Ternary-Bonsai-2.5-27B-GGUF', revision: '28a7093cc25bc151cc2b284c5570f12ce343fdcf',
    files: [
      ['weights', 'Ternary-Bonsai-2.5-27B-Q2_0-mtp.gguf', 7_912_178_944, 'b0f83de8481c3200c529aef5fb495dbfedf2a4a3f017f7a3ea0a69c67be1d306'],
      ['vision', 'Ternary-Bonsai-2.5-27B-mmproj-Q8_0.gguf', 629_246_976, '6807ede61d570bb86ba34b756a0fa109edc33668604de867c6ea6d8f1d631903'],
    ],
    paramsB: 26.9, activeParamsB: 26.9, layout: { layers: 64, expertBytes: 0, lookupBytes: 0, denseBytes: 7_912_178_944, wordBytes: 357_580_800 },
    contextMax: 262_144, kvBytesPerToken: 65_536, kvFixedBytes: 156_893_184,
    efforts: ['off', 'short', 'low', 'high'], think: QWEN35_THINK, defaultEffort: 'low', tools: true, drafts: 'built-in', draft: BONSAI_DRAFT, sampling: QWEN_BIG,
  }),
  model({
    id: 'muse-glimmer-1.5-30b-3bit', name: 'Muse Glimmer 1.5 30B, 3-bit', maker: 'Meta', quant: 'IQ3_XXS', checkedAt: LATER,
    summary: 'Muse Glimmer made small enough for a card with 12 GB. Made for code and for tasks with many steps, and reads long texts.',
    strengths: ['code', 'tools', 'reasoning', 'long-reading', 'pictures'], license: { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0', commercialUse: true },
    repo: 'ISTA-DASLab/Muse-Glimmer-1.5-30B-GSQ-RCO-GGUF', revision: '910b6e20c9764098ef08b708df2e2be98a3c8394',
    files: [
      ['weights', 'Muse-Glimmer-1.5-30B-GSQ-RCO-IQ3_XXS.gguf', 12_627_774_976, '744d7b43e7b256047920671588dc3e6ad6fb23b99f5cc68e512cfc856c620762'],
      ['vision', 'mmproj-Muse-Glimmer-1.5-30B-Q8_0.gguf', 2_055_298_080, '8934867026bc5c3a34ae42a2fc56b122c30c4e3e8c6724c3ec5ab598371dc107'],
      ['draft', 'Glimmer-1.5-30B-DFlash2-309MiB-stock-IQ2_XXS.gguf', 337_532_576, '28eed3b3b9aa6634a762d316158870654ed02ee43c1dc1c956940e5ea8f56a53', { repo: 'realmistaking/Muse-Glimmer-1.5-30B-DFlash2-794-563-309-200MiB-GGUF', revision: 'fe42aaba20039faa810e9bc7a9160f71af8869bc' }],
    ],
    paramsB: 27.9, activeParamsB: 27.9, layout: { layers: 52, expertBytes: 0, lookupBytes: 0, denseBytes: 12_627_774_976, wordBytes: 2_689_662_976 },
    contextMax: 1_048_576, kvBytesPerToken: 13_312, kvFixedBytes: 163_577_856,
    efforts: ['low', 'high', 'max'], defaultEffort: 'low', tools: true, drafts: 'file', draft: MUSE_DRAFT, sampling: MUSE,
  }),
  model({
    id: 'qwen3.8-27b', name: 'Qwen3.8 27B', maker: 'Alibaba', quant: 'UD-Q4_K_XL',
    summary: 'Strong at code and longer tasks. Wants a card with 24 GB.',
    strengths: ['code', 'tools', 'reasoning', 'chat', 'pictures'], license: { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0', commercialUse: true },
    repo: 'unsloth/Qwen3.8-27B-GGUF', revision: '4af51b3542f775b0a8e4b310bfb3f17e01c306c9',
    files: [
      ['weights', 'Qwen3.8-27B-UD-Q4_K_XL.gguf', 17_659_407_264, '2a5f3565f39cf885103da591182c1266da64745737b42b452fd3e675369f1211'],
      ['vision', 'mmproj-F16.gguf', 927_607_488, 'cbb841a9ee0636b2ec172f5bb8df2ea8dfeb01e90fe7c6126581d662a0b4e43e'],
    ],
    paramsB: 26.9, activeParamsB: 26.9, layout: { layers: 64, expertBytes: 0, lookupBytes: 0, denseBytes: 17_659_407_264, wordBytes: 715_161_600 },
    contextMax: 262_144, kvBytesPerToken: 65_536, kvFixedBytes: 156_893_184,
    efforts: ['off', 'short', 'low', 'high'], defaultEffort: 'high', tools: true, drafts: 'built-in', sampling: QWEN_BIG,
  }),
  model({
    id: 'muse-glimmer-1.5-30b', name: 'Muse Glimmer 1.5 30B', maker: 'Meta', quant: 'UD-Q4_K_XL',
    summary: 'Made for code and for tasks with many steps. Reads very long texts. Wants a card with 24 GB.',
    strengths: ['code', 'tools', 'reasoning', 'long-reading', 'pictures'], license: { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0', commercialUse: true },
    repo: 'unsloth/Muse-Glimmer-1.5-30B-GGUF', revision: '3fd47b689ebdc2e160b537717cae869a85e1811a',
    files: [
      ['weights', 'Muse-Glimmer-1.5-30B-UD-Q4_K_XL.gguf', 15_686_273_120, '638bff03d01a73b9a6efb869f8044e629f42664e947d1fc41956cdc192d584fa'],
      ['vision', 'mmproj-Muse-Glimmer-1.5-30B-Q8_0.gguf', 2_055_298_080, 'c4710bf65bd1434e801932207a8912944b0b00153c748949fd76b266f7e5eb48'],
    ],
    paramsB: 27.9, activeParamsB: 27.9, layout: { layers: 52, expertBytes: 0, lookupBytes: 0, denseBytes: 15_686_273_120, wordBytes: 756_467_712 },
    contextMax: 1_048_576, kvBytesPerToken: 13_312, kvFixedBytes: 163_577_856,
    efforts: ['low', 'high', 'max'], defaultEffort: 'high', tools: true, drafts: 'none', sampling: MUSE,
  }),
  model({
    id: 'qwen4-35b', name: 'Qwen4 35B', maker: 'Alibaba', quant: 'UD-IQ4_XS',
    summary: 'A strong all-rounder that also runs with a mid-size card and 32 GB of memory. Part of it stays on the disk.',
    strengths: ['code', 'reasoning', 'tools', 'long-reading', 'pictures', 'chat'], license: { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0', commercialUse: true },
    repo: 'unsloth/Qwen4-35B-A3B-GGUF', revision: '3260a77d6f04ad2a5b227b1915b6a1d148140fad',
    files: [
      ['weights', 'UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf', 20_516_282_464, '9ac1d6d207656af457571f7acd06896f0af1a71c40cd14ea1c99d2c1d2bd1832'],
      ['weights', 'UD-IQ4_XS/Qwen4-35B-A3B-UD-IQ4_XS-00002-of-00002.gguf', 11_520_258_240, '419b93856e79a6f2338160d98d3b6b75042c57786af92c3010405b7b808dc4b4'],
      ['vision', 'mmproj-F16.gguf', 899_283_200, '3805de49141d2695d7d399ec67766b9f9d9b5f7b00050c1f3e78b3793be77ac6'],
    ],
    paramsB: 35, activeParamsB: 3, layout: { layers: 40, expertBytes: 18_001_952_768, lookupBytes: 11_520_258_048, denseBytes: 2_514_329_888, wordBytes: 349_634_560 },
    contextMax: 1_048_576, kvBytesPerToken: 25_600, kvFixedBytes: 65_863_680,
    efforts: ['off', 'short', 'low', 'high', 'max'], think: QWEN4_THINK, defaultEffort: 'high', tools: true, drafts: 'built-in', sampling: QWEN_BIG,
  }),
  model({
    id: 'qwen3-coder-next', name: 'Qwen3 Coder Next 80B', maker: 'Alibaba', quant: 'UD-Q4_K_XL',
    summary: 'Only for code: writes, repairs and works with tools, without a thinking phase. Needs 64 GB of memory.',
    strengths: ['code', 'tools'], license: { name: 'Apache 2.0', url: 'https://huggingface.co/Qwen/Qwen3-Coder-Next/blob/main/LICENSE', commercialUse: true },
    repo: 'unsloth/Qwen3-Coder-Next-GGUF', revision: 'ce09c67b53bc8739eef83fe67b2f5d293c270632',
    files: [
      ['weights', 'Qwen3-Coder-Next-UD-Q4_K_XL.gguf', 49_608_478_720, '4bb93f0a0221ef4ff963ca9094df629c8dfdfabc3b4fdd85c1a2e4c0624fce36'],
    ],
    paramsB: 79.7, activeParamsB: 3, layout: { layers: 48, expertBytes: 46_913_290_240, lookupBytes: 0, denseBytes: 2_695_188_480, wordBytes: 330_612_736 },
    contextMax: 262_144, kvBytesPerToken: 24_576, kvFixedBytes: 79_036_416,
    efforts: ['off'], defaultEffort: 'off', tools: true, drafts: 'none', sampling: CODER,
  }),
  model({
    id: 'ornith-1.5-122b', name: 'Ornith 1.5 122B', maker: 'Ornith AI', quant: 'UD-Q4_K_XL',
    summary: 'A very large model for hard code and long tasks. Only for computers with about 96 GB of memory or more.',
    strengths: ['code', 'reasoning', 'tools'], license: { name: 'MIT', url: 'https://huggingface.co/ornith-ai/Ornith-1.5-122B/blob/main/LICENSE', commercialUse: true },
    repo: 'unsloth/Ornith-1.5-122B-GGUF', revision: '745bd742473a6cdddb1c6f78fb9a3b3a9293bd41',
    files: [
      ['weights', 'UD-Q4_K_XL/Ornith-1.5-122B-UD-Q4_K_XL-00001-of-00003.gguf', 10_942_929, '7159d31a6a6ce5528500b490880383844c3c9b21fcdaad94e66c9e65233ff359'],
      ['weights', 'UD-Q4_K_XL/Ornith-1.5-122B-UD-Q4_K_XL-00002-of-00003.gguf', 49_971_099_680, 'e66952128394bb4c75554c7e10a12a8b63dd1c7f049d876a02885a946e30c1c3'],
      ['weights', 'UD-Q4_K_XL/Ornith-1.5-122B-UD-Q4_K_XL-00003-of-00003.gguf', 29_731_729_056, '21325ec18a9e3210eeffada0fc327a25a79171918f1d04f8f0a06b61866ac9ba'],
    ],
    paramsB: 122.1, activeParamsB: 9.8, layout: { layers: 48, expertBytes: 72_936_849_408, lookupBytes: 0, denseBytes: 6_776_922_257, wordBytes: 810_516_480 },
    contextMax: 262_144, kvBytesPerToken: 24_576, kvFixedBytes: 156_303_360,
    efforts: ['off', 'short', 'high'], defaultEffort: 'high', tools: true, drafts: 'built-in', sampling: ORNITH,
  }),
]

export function catalog(): ModelSpec[] {
  return structuredClone(MODELS)
}
