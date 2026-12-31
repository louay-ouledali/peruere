import { SOUNDS, TREES } from './letters.ts'

/** A question about the letters around, the two sounds before or the stress, what follows on yes and on no. Or the number of a sound. */
type Node = number | [question: number, value: number, yes: Node, no: Node]
const SIGNS = new Map([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'].map((c, i) => [c, i]))
const QUESTIONS = 11
let trees: Node[] | null = null

function unpack(): Node[] {
  let at = 0
  const next = (): number => SIGNS.get(TREES[at++]!)! * 64 + SIGNS.get(TREES[at++]!)!
  const node = (): Node => { const n = next(); return n < QUESTIONS ? [n, next(), node(), node()] : n - QUESTIONS }
  return Array.from({ length: 26 }, node)
}
const code = (letter: string | undefined): number => (letter === undefined ? 0 : letter.charCodeAt(0) - 96)

/** How a word probably sounds, from its letters alone. Checked on 7,061 words it had not seen: 7 of 10 were right, 9 of 10 had one wrong sound at most. */
export function guess(word: string): string {
  const w = word.normalize('NFD').toLowerCase().replace(/[^a-z]/g, '')
  trees ??= unpack()
  let before = 0, earlier = 0, stressed = 0, out = ''
  for (let i = 0; i < w.length; i++) {
    const seen = [w[i - 1], w[i + 1], w[i - 2], w[i + 2], w[i - 3], w[i + 3], w[i - 4], w[i + 4]].map(code).concat(before, earlier, stressed)
    let n = trees[code(w[i]) - 1]!
    while (typeof n !== 'number') n = seen[n[0]] === n[1] ? n[2] : n[3]
    out += SOUNDS[n]!
    earlier = before
    before = n
    if (SOUNDS[n]!.includes('ˈ')) stressed = 1
  }
  // Every word needs one stress. Without one the voice mumbles.
  return stressed ? out : out.includes('ˌ') ? out.replace('ˌ', 'ˈ') : out.replace(/[AIOWYaiuæɑɔəɛɜɪʊʌ]/, 'ˈ$&')
}
