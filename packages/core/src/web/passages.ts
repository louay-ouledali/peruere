/** Finds the parts of a text that fit a question. Only counting words, so it takes no model and no time. */

const MARKS = /\p{M}+/gu
/** Words without accents and capitals. Languages without spaces come as pairs of letters. */
export function terms(text: string): string[] {
  const out: string[] = []
  for (const w of text.normalize('NFKD').replace(MARKS, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    if (/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}]/u.test(w)) { for (let i = 0; i < Math.max(1, w.length - 1); i++) out.push(w.slice(i, i + 2)) } else out.push(stem(w))
  }
  return out
}
/** Only the commonest endings, the same for all languages: enough that "tomatoes" finds "tomato". */
const stem = (w: string): string => (w.length > 4 ? w.replace(/(?:es|s|e|en|n)$/, '') : w.length === 4 ? w.replace(/s$/, '') : w)
const COMMON = new Set('a an the of to in on for and or is are was be do does did how what who when where which why i me my you your it its this that with from by at as can best find tell about le la les un une des du de et ou est sont quel quelle quels quelles qui que quoi comment pourquoi pour dans sur avec der die das ein eine und oder ist sind wie was wer wann wo warum welche fur mit von zu im den dem el los las una y o es son como cual quien cuando donde por para con del'.split(' ').map((w) => stem(w)))
/** Words that say nothing about the matter, in a few languages. */
export const isCommon = (w: string): boolean => terms(w).every((t) => COMMON.has(t))
/** The words of a question that matter. */
export function wanted(question: string): string[] { const all = [...new Set(terms(question))], rest = all.filter((t) => !COMMON.has(t)); return rest.length ? rest : all }

interface Passage { text: string; /** Its place in the page. */ at: number; score: number }
const SIZE = 700
/** Blocks become pieces of about 700 letters. A heading stays with what follows it. */
export function cut(blocks: string[], size = SIZE): string[] {
  const out: string[] = []
  let now = ''
  const end = (): void => { if (now.trim()) out.push(now.trim()); now = '' }
  for (const b of blocks) {
    if (b.startsWith('## ') ? now.length > size / 3 : now.length + b.length > size * 1.3) end()
    if (b.length <= size * 1.6) { now += `${now ? '\n' : ''}${b}`; if (now.length >= size) end(); continue }
    end()
    for (const s of b.match(/[\s\S]{1,600}(?:[.!?。！？]["')\]]?\s+|\s|$)|[\s\S]{1,700}/g) ?? []) { now += s; if (now.length >= size * 0.8) end() }
    end()
  }
  end()
  return out
}
/** How well each piece fits, by BM25. All pieces together say which words are rare. */
export function rank(pieces: string[], question: string): Passage[] {
  const q = wanted(question)
  const docs = pieces.map((p) => { const count = new Map<string, number>(); let n = 0; for (const t of terms(p)) { count.set(t, (count.get(t) ?? 0) + 1); n++ } return { count, n } })
  const mean = docs.reduce((n, d) => n + d.n, 0) / Math.max(1, docs.length)
  const rare = new Map(q.map((t) => { const df = docs.reduce((n, d) => n + (d.count.has(t) ? 1 : 0), 0); return [t, Math.log(1 + (docs.length - df + 0.5) / (df + 0.5))] }))
  return pieces.map((text, at) => {
    const { count, n } = docs[at]!
    let score = 0, met = 0
    for (const t of q) { const f = count.get(t) ?? 0; if (f) { met++; score += rare.get(t)! * ((f * 2.2) / (f + 1.2 * (0.25 + (0.75 * n) / (mean || 1)))) } }
    return { text, at, score: score * (0.5 + (0.5 * met) / Math.max(1, q.length)) }
  })
}
/** The best pieces that fit into `room` letters, in the order of the page. Without a match the beginning, because it says what a page is about. */
export function best(blocks: string[], question: string, room: number): string[] {
  const all = rank(cut(blocks), question), found = all.filter((p) => p.score > 0).sort((a, b) => b.score - a.score || a.at - b.at)
  const out: Passage[] = []
  let left = room
  for (const p of found.length ? found : all) { if (p.text.length > left) { if (out.length) continue; out.push({ ...p, text: `${p.text.slice(0, Math.max(0, left - 1))}…` }); break } out.push(p); left -= p.text.length; if (left < 150) break }
  return out.sort((a, b) => a.at - b.at).map((p) => p.text)
}
