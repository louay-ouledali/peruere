import { headOf } from '../agent/found.ts'

/**
 * What of a long result matters for a question, when there is no room for all of it: every name of a list, and the lines near the words of the question,
 * with their numbers and addresses. A model that no longer sees the middle of a list makes up what stood there.
 */
const fold = (t: string): string => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const SMALL = new Set('about also been does from have into more most only over some such than that their them then there these they this what when where which will with would your alle auch dass diese eine einen einer haben kann mein nicht oder sich sind wird avec cette dans elle leur mais nous plus pour sont tout vous como desde esta este para pero sobre todos'.split(' '))
export const LEFT_OUT = '[Shortened by the app to what matters for the question. Run the tool again for the rest.]'
/** Code with its line numbers, and what a program printed. There the beginning and the end say more than single lines. */
export const inOrder = (tool: string, text: string): boolean => tool === 'run_command' || /^(?:\d+\t.*\n){3}/.test(text)

export function gist(text: string, question: string, most: number): string {
  if (text.length <= most + LEFT_OUT.length + 1) return text
  const about = [...new Set(fold(question).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3 && !SMALL.has(w)))].slice(0, 30)
  const lines = text.split('\n').flatMap((l) => (l.length > 500 ? l.split(/(?<=[.!?؟])\s+/) : [l])).map((l) => l.trim()).filter(Boolean)
  // Four or more lines of the same kind one after the other are a list.
  const heads = lines.map((l) => { const h = headOf(l); return h && h.length <= 80 ? h : null }), listed: string[] = []
  for (let i = 0; i < lines.length;) { let n = i; while (n < lines.length && heads[n]) n++; if (n - i >= 4) listed.push(...(heads.slice(i, n) as string[])); i = n + 1 }
  const names = [...new Set(listed)], room = most - LEFT_OUT.length, all = names.join(', '), first = all.length <= room * 0.7 ? all : all.slice(0, all.lastIndexOf(', ', Math.floor(room * 0.7)) + 1)
  const cut = names.length && first !== all ? ` ${names.length - first.split(', ').length} more are left out here, so don't guess them.` : ''
  let left = room - first.length - cut.length - 40
  const weighed = lines.map((line, at) => { const f = fold(line); return { at, line: line.length > 400 ? `${line.slice(0, 400)}…` : line, score: Math.min(4, about.filter((w) => f.includes(w)).length) * 3 + (at < 2 ? 4 : 0) + (/https?:\/\//.test(line) ? 1 : 0) + (/\d/.test(line) ? 1 : 0) + (/^#/.test(line) ? 1 : 0) } })
  const kept = weighed.filter((w) => w.score > 0).sort((a, b) => b.score - a.score || a.at - b.at).filter((w) => (left >= w.line.length + 1 ? ((left -= w.line.length + 1), true) : false)).sort((a, b) => a.at - b.at)
  return [LEFT_OUT, ...(names.length ? [`Names in its list: ${first}${cut}`] : []), ...kept.map((k) => k.line)].join('\n')
}
