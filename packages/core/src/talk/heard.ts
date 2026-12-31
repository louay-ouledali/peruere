/*
 * What the ear writes down where nobody said anything: a noise becomes "嗯。", and silence now and then gives back the list
 * of names it was told to expect (`names.ts`). None of it may reach a chat.
 */

/** Sounds that are no words. */
const SOUND = /^(?:u+m+|u+h+m*|h+m+|m+h*m+|m{2,}|a+h+|e+h+|e+r+m*|ä+h+m*|euh+|[嗯啊呃哦唔哼呣诶欸]+)$/i
/** Chinese and Japanese letters. Where none stand, their marks don't belong either. */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const PLAIN: Record<string, string> = { '。': '.', '，': ',', '、': ',', '？': '?', '！': '!', '：': ':', '；': ';' }
/** So many of the expected names in a row nobody says. */
const LISTED = 4
/** So often in a row, and nothing else, nobody says one word. */
const REPEATED = 4

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? []

/** Remove hesitation sounds and adjacent repeated words, preserving sentence breaks. */
export function cleanSpeech(text: string): string {
  return text.replace(/,\s*(?:um+|uh+)\s*,/giu, ' ')
    .replace(/(?<![\p{L}\p{N}'\u2019_])(?:um+|uh+)(?![\p{L}\p{N}'\u2019_])/giu, '')
    .replace(/,(?:\s*,)+/g, ',')
    .replace(/^\s*,+\s*/, '')
    .replace(/(?<![\p{L}\p{N}'\u2019_])(\p{L}+(?:['\u2019]\p{L}+)*)(?:,?\s+\1(?![\p{L}\p{N}'\u2019_]))+/giu, '$1')
    .replace(/[ \t]+([,.!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

export function heardNothing(text: string, hints: readonly string[]): boolean {
  const words = wordsOf(text)
  if (words.every((w) => SOUND.test(w))) return true
  if (words.length > REPEATED && words.every((w) => w === words[0])) return true
  const known = new Set(hints.map((h) => wordsOf(h).join(' ')).filter(Boolean))
  let row = 0, longest = 0, else_ = 0
  for (const part of text.split(/[,，、]/).map((p) => wordsOf(p))) {
    if (!part.length) continue
    if (known.has(part.join(' '))) longest = Math.max(longest, ++row)
    else { row = 0; else_ += part.length }
  }
  return longest >= LISTED && else_ <= 3
}

/** "hello。" becomes "hello." where the text has no letters that such marks belong to. */
export function plainMarks(text: string): string {
  if (CJK.test(text)) return text
  return text.replace(/[。，、？！：；]/g, (m, at: number) => PLAIN[m]! + (/^[\p{L}\p{N}]/u.test(text.slice(at + 1)) ? ' ' : ''))
}
