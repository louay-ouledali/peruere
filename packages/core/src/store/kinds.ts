import type { ModelCompatibility } from '@app/shared'

/**
 * Architectures the engine can run and talk with: the list in src/llama-arch.cpp of llama.cpp b13689, checked 2026-12-25.
 * Left out are the ones that only read, hear, speak or draft: they load, but can't hold a conversation.
 */
const TALKS = new Set(`llama llama4 deci falcon grok gpt2 gptj gptneox mpt baichuan starcoder refact bloom stablelm qwen qwen2 qwen2moe qwen2vl sensenova_u1 qwen3 aion flint qwen3moe clover_moe qwen3next qwen3vl qwen3vlmoe
qwen35 qwen35moe clef clef-omni clef2 vllm-decision2 qwen4exp phi2 phi3 phimoe plamo plamo2 plamo3 codeshell orion internlm2 minicpm minicpm3 gemma gemma2 gemma3 gemma3n gemma4 starcoder2 mamba mamba2 maple jamba falcon-h1 xverse
command-r cohere2 cohere2moe dbrx olmo olmo2 olmoe muse-glimmer muse-spark openelm arctic deepseek deepseek2 deepseek2-ocr deepseek32 deepseek4 deepseek41 xing4_0 chatglm glm4 glm4moe glm-dsa glm-loop bitnet t5 jais jais2 nemotron
nemotron_h nemotron_h_moe metis16 exaone exaone4 exaone-moe rwkv6 rwkv6qwen2 rwkv7 arwkv7 granite granitemoe granitehybrid graniteswitch granite_swa chameleon plm bailingmoe bailingmoe2 bailingmoe3 dots1 dots3note arcee afmoe
minicpm5_moe laguna ernie4_5 ernie4_5-moe hunyuan-moe hunyuan-dense hunyuan_vl hy_v3 hy_v4 hy_v4_flash smollm3 gpt-oss lfm2 lfm2moe lfm3 quark zaya1 dream smallthinker llada llada-moe seed_oss grovemoe apertus minimax-01 hrm_text
limite minimax-m2 minimax-m3 cogvlm rnd1 pangu-embedded mistral3 mistral4 mistral-large4 nemochonk paddleocr mimo2 step35 spark2_5 maincoder maion-coder kimi-linear kimi-k3 kimi-k31 raon1 glm5-next talkie mellum nanbeige k2-horizon
beam ergo bienenelfe1 kolibri1 ricursive inkling2 inkling2_loop domynedge`.split(/\s+/))
export const BASE_VERSION = 'b13689'
export const familyName = (name: string): boolean => /^[a-z0-9._-]{1,64}$/.test(name) && !/[\r\n]/.test(name)
export const baselineFamilies = (): string[] => [...TALKS]

// Names of known helpers, encoders and non-conversational models. Unknown names
// still need the model's task metadata and a local conversation check.
const NON_CHAT = /(?:^|[-_.])(?:clip|embed(?:dings?)?|rerank(?:er)?|bert|modernbert|roberta|vit|whisper|wavtokenizer|encodec|kokoro|tts|asr|diffusion|vocoder|projector|mmproj|assistant|dflash2?|medusa|eagle[0-9]*)(?:[-_.]|$)/
export const conversationFamily = (arch: string): boolean => familyName(arch) && arch !== 'unknown' && (TALKS.has(arch) || !NON_CHAT.test(arch))
export function canTalk(arch: string, families?: readonly string[], later: readonly { offer: Extract<ModelCompatibility, { state: 'newer' }>; families: readonly string[] }[] = []): ModelCompatibility {
  if (!conversationFamily(arch)) return { state: 'no' }
  if (families ? families.includes(arch) : TALKS.has(arch)) return { state: TALKS.has(arch) ? 'yes' : 'maybe' }
  return later.find((entry) => entry.families.includes(arch))?.offer ?? { state: 'no' }
}

/** What makers write on models that do something else. Everything unknown stays in. */
const OTHER = new Set(['text-to-image', 'image-to-image', 'text-to-video', 'image-to-video', 'text-to-speech', 'text-to-audio', 'audio-to-audio', 'audio-classification', 'automatic-speech-recognition', 'feature-extraction', 'sentence-similarity', 'text-ranking', 'text-classification', 'token-classification', 'fill-mask', 'image-to-3d', 'image-segmentation', 'image-classification', 'object-detection', 'depth-estimation'])
export const forTalking = (task: unknown): boolean => !OTHER.has(String(task))

type License = [name: string, url: string, commercialUse: boolean]
const CC = 'https://creativecommons.org/licenses'
export const LICENSES: Record<string, License> = {
  'apache-2.0': ['Apache 2.0', 'https://www.apache.org/licenses/LICENSE-2.0', true], mit: ['MIT', 'https://opensource.org/license/mit', true],
  'bsd-2-clause': ['BSD 2-Clause', 'https://opensource.org/license/bsd-2-clause', true], 'bsd-3-clause': ['BSD 3-Clause', 'https://opensource.org/license/bsd-3-clause', true],
  'cc0-1.0': ['CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/', true], 'cc-by-4.0': ['CC BY 4.0', `${CC}/by/4.0/`, true], 'cc-by-sa-4.0': ['CC BY-SA 4.0', `${CC}/by-sa/4.0/`, true],
  'cc-by-nc-4.0': ['CC BY-NC 4.0', `${CC}/by-nc/4.0/`, false], 'cc-by-nc-sa-4.0': ['CC BY-NC-SA 4.0', `${CC}/by-nc-sa/4.0/`, false], 'cc-by-nc-nd-4.0': ['CC BY-NC-ND 4.0', `${CC}/by-nc-nd/4.0/`, false],
}
