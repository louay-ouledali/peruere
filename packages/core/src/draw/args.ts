import { RECIPES, type Recipe } from './recipes.ts'
import type { DrawWish } from '@app/shared'

/** The program understands `<lora:name:1>` inside the words and would load a file by that. Only the app names files, so such marks of the user are taken out. */
export const plainWords = (s: string): string => s.replace(/<\s*(lora|lyco|hypernet|embedding)\b[^>]*>?/gi, ' ').replace(/[ \t]+/g, ' ').trim()
/** What stands in the file with the words. The names of LoRAs were made by the app. */
export const wordsFile = (w: DrawWish): string => [plainWords(w.text), ...w.loras.map((l) => `<lora:${l.id}:${Number(l.strength.toFixed(2))}>`)].join(' ')

/** Whether words are sentences: tags are one to four words between commas. */
export const inSentences = (s: string): boolean => { const parts = s.split(/[,;\n]+/).map((p) => p.trim().split(/\s+/).length); return parts.length < 6 || parts.reduce((a, n) => a + n, 0) / parts.length > 4 }
/** A conservative fallback when the chat model did not use the requested form. Preserve quoted text and descriptive words. */
export function inPictureForm(text: string, tags: boolean): string {
  if (inSentences(text) !== tags) return text
  const pieces = text.split(/("[^"]*"|“[^”]*”)/u).map((part, index) => {
    if (index % 2) return part
    return tags ? part.replace(/[.;]\s+(?=[\p{L}\p{N}])/gu, ', ').replace(/\s*\n\s*/g, ', ')
      : part.replace(/\s*,\s*/g, '; ').replace(/\s*\n\s*/g, ' ')
  })
  const result = pieces.join('').trim()
  return tags || /[.!?]$/.test(result) ? result : result + '.'
}

/** So begins what a model reads that was told how, and hasn't drawn. */
export const NOT_YET = 'Nothing is drawn yet.'
/**
 * What an AI needs to know to have a picture drawn. It comes as the answer to its first call, for the picture model that will draw,
 * and stands nowhere before that: a chat without pictures never reads a word of it.
 */
export function howToDraw(o: { tags: boolean; words: boolean; models: string[]; loras: string[]; guide?: string | undefined; examples?: readonly string[] | undefined }): string {
  return [NOT_YET + ' Call make_pictures again, now with one entry in pictures for each picture they want: {"pictures":[{"title":"","shows":""}]}',
    '- title: two to four words, in the language of the user.',
    o.tags ? '- shows: brief comma-separated tags. Lead with the subjects and preserve their requested count, relationships, setting and style.'
      : '- shows: a short natural description. Lead with the subjects, then composition, action, setting and style. Preserve every explicit requirement.',
    o.guide ? `Model guidance (source information): ${JSON.stringify(o.guide)}` : '',
    ...(o.examples ?? []).map((example) => `Example of input style: ${JSON.stringify(example)}`),
    '- subjects: only when there are several, each in a short phrase. They go first.',
    '- not: what should be excluded. shape: square, wide or tall, to match the wish.',
    'To change a picture of this chat, add begin_with with its name, and change: 0.3 for a little, 0.6 for more. A complaint about one means: at once draw it better, that way, and keep the words that describe its scene.',
    o.words ? 'Put exact visible text in quotation marks in shows.' : 'Readable lettering is unconfirmed for this model. Preserve any exact text in quotation marks and check it in the result if possible.',
    o.models.length > 1 ? `Picture models here, the first one best matches the available descriptions. If choosing another, give model and a short why based on the wish: ${o.models.join('; ')}.` : '',
    o.loras.length ? `Styles that fit it, given beside pictures as loras, such as [{"id":"","strength":0.8}]: ${o.loras.join('; ')}.` : '',
    'Say nothing to the user about this, and nothing about how a picture looks before you have seen it.'].filter(Boolean).join('\n')
}

interface DrawFiles { model: string; words: string; not: string; out: string; look: string; loras: string; from?: string }
export function modelArgs(recipe: Recipe, files: Record<string, string>): string[] {
  return [
    ...recipe.slots.flatMap(({ id }) => {
      const file = files[id]
      if (!file) throw new Error(`The picture model is missing its ${id} file.`)
      return [id === 'model' ? '-m' : '--' + id.replaceAll('_', '-'), file]
    }),
    ...(recipe.diffusionFlashAttention ? ['--diffusion-fa'] : []),
    ...(recipe.offload ? ['--offload-to-cpu'] : []),
  ]
}
/** The words lie in files, so nothing a person writes is ever read as an option. */
export function drawArgs(w: DrawWish & { seed: number }, family: string | Recipe, f: DrawFiles, parts?: Record<string, string>): string[] {
  const recipe = typeof family === 'string' ? RECIPES.find((r) => r.id === family) : family
  if (!recipe) throw new Error('This model needs a newer picture program.')
  const files = parts ?? { model: f.model }
  return [
    ...modelArgs(recipe, files), '--prompt-file', f.words, '--negative-prompt-file', f.not, '-W', String(w.width), '-H', String(w.height), '--steps', String(w.steps), '--cfg-scale', String(w.guidance), '-s', String(w.seed),
    '--sampling-method', recipe.sampler, ...(recipe.scheduler ? ['--scheduler', recipe.scheduler] : []),
    ...(recipe.flowShift === undefined ? [] : ['--flow-shift', String(recipe.flowShift)]), '--lora-model-dir', f.loras, '-o', f.out,
    // What was asked for stays in the app, not in the picture that is passed on.
    '--disable-image-metadata',
    '--preview', 'proj', '--preview-path', f.look, '--preview-interval', String(Math.max(1, Math.round(w.steps / 8))),
    ...(f.from && w.from ? recipe.input === 'reference' ? ['-r', f.from] : ['-i', f.from, '--strength', String(w.from.change)] : []),
  ]
}
/** What a line of the program says about how far it is. */
export function progress(line: string): { step: number; of: number } | { doing: string } | null {
  const at = /\|[=> #]*\|\s*(\d+)\/(\d+) -\s+[\d.]+(it\/s|s\/it)/.exec(line)
  if (at) return { step: Number(at[1]), of: Number(at[2]) }
  if (/sampling started/.test(line)) return { doing: 'Drawing' }
  if (/sample completed/.test(line)) return { doing: 'Finishing it' }
  if (/loading tensors|weights:/.test(line)) return { doing: 'Loading the model' }
  return null
}
