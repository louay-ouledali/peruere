/** Puts each word of a growing answer into a tag of its own, so that a new one can fade in. It reads the tree that the text becomes, after all else is done with it. */
interface Leaf { type: string; tagName?: string; value?: string; children?: Leaf[]; properties?: Record<string, unknown> }
/** These draw their words themselves, and a drawing or a formula comes at once. */
const WHOLE = new Set(['code', 'pre', 'svg'])
/** Longer pieces come as they are: nobody watches so many words, and each of them costs a little with every new one. `fresh`: how long a word counts as new, a little longer than it takes to come. */
export const ARRIVE = { words: 900, fresh: 450 } as const

const partsOf = (text: string): string[] => text.match(/^\s+|\S+\s*/g) ?? []
/** `born` belongs to one piece of the answer and keeps when each of its words came. So a word that is drawn anew, such as when it becomes bold, doesn't fade in twice. */
export const arriving = (born: number[], now: () => number = () => performance.now()) => () => (tree: Leaf): void => {
  const at = now(); let all = 0
  const count = (l: Leaf): void => { for (const c of l.children ?? []) if (c.type === 'text') { if (c.value!.trim()) all += partsOf(c.value!).length } else if (!WHOLE.has(c.tagName ?? '')) count(c) }
  count(tree)
  if (all > ARRIVE.words) return
  let n = 0
  const walk = (l: Leaf): void => {
    l.children = l.children?.flatMap((c): Leaf[] => {
      if (c.type !== 'text') { if (!WHOLE.has(c.tagName ?? '')) walk(c); return [c] }
      // The gaps between the rows of a table are no words, and a table may hold no other tags.
      if (!c.value!.trim()) return [c]
      return partsOf(c.value!).map((value) => {
        if (!value.trim()) return { type: 'text', value }
        const since = (born[n++] ??= at)
        return { type: 'element', tagName: 'span', properties: at - since < ARRIVE.fresh ? { className: ['new-word'] } : {}, children: [{ type: 'text', value }] }
      })
    })!
  }
  walk(tree)
}
