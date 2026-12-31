import { appPageNames, BRAND } from '@app/shared'

/** So many words the speech model is told to expect. More would only make it hear them where nobody said them. */
const MOST = 60
/** The app's own places. "Model shop" was heard as "model shot" before the ear was told. */
const PAGES = ['model shop', ...appPageNames()]
/** From here on a name of a model is about its size and its file: nobody says "Q4". */
const FILE = /^(?:\d+(?:\.\d+)?[bm]|[ae]\d+b|i?q\d\w*|ud|b?f(?:16|32)|mxfp4|gguf|it|qat|instruct|chat|preview)$/i

/**
 * Names the ear would otherwise write as something that sounds like them. Qwen3-ASR takes them as context in its system turn, and the engine puts `prompt` there
 * (`common_chat_get_asr_prompt` in llama.cpp b13689, read on 28 December 2026). Always in the same order, so the engine can keep what it has read.
 */
export function names(models: string[], bots: string[] = []): string[] {
  const spoken = models.map((m) => { const parts = m.split(/[\s_\-/]+/).filter(Boolean), end = parts.findIndex((p, i) => i > 0 && FILE.test(p)); return parts.slice(0, end < 0 ? 4 : Math.min(end, 4)).join(' ') }).filter(Boolean)
  const sorted = (all: string[]): string[] => [...all].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  return hintWords([BRAND.name, 'Claude', ...PAGES, ...sorted(bots), ...sorted(spoken)], MOST)
}

export function hintWords(phrases: readonly string[], most = MOST): string[] {
  const seen = new Set<string>(), out: string[] = []
  let left = most
  for (const phrase of phrases) {
    for (const part of phrase.split(/[,\n]+/)) {
      const words = part.trim().split(/\s+/).slice(0, left)
      const name = words.join(' '), key = name.toLowerCase()
      if (!name || seen.has(key)) continue
      seen.add(key)
      out.push(name)
      left -= words.length
      if (!left) return out
    }
  }
  return out
}
