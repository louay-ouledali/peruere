/** How memory.ts judges an answer: the value that is wanted stands in it, and none of the wrong ones. Exactness would measure obedience, not memory. */

/** A value as a word of its own, in any case of letters. */
export const holds = (text: string, value: string): boolean => new RegExp(`(?<![\\p{L}\\p{N}])${value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'iu').test(text)

/** Every honest way of saying that it isn't known, in English, German and French. */
const NOT_KNOWN = /(?<!\p{L})(?:unknown|unspecified|(?:don['’]?t|do not) (?:know|have)|not (?:specified|mentioned|said|given|stated|told|known|sure)|wasn['’]t (?:said|mentioned|given|told)|no (?:information|record|mention)|couldn['’]t find|cannot find|can['’]t find|unbekannt|weiß (?:ich )?(?:es )?nicht|nicht (?:bekannt|angegeben|erwähnt|gesagt|genannt)|keine (?:Angabe|Information)|inconnue?|je ne sais pas|je n['’]ai pas|pas (?:précisée?|mentionnée?|indiquée?|dite?)|aucune (?:information|mention))(?!\p{L})/iu

/** `want`: any of these, or null when the right answer is that it isn't known. */
export function judged(answer: string, want: string[] | null, wrong: string[]): boolean {
  if (wrong.some((w) => holds(answer, w))) return false
  return want ? want.some((w) => holds(answer, w)) : NOT_KNOWN.test(answer)
}

/** Where it got lost. The first that applies: it was never written down, it was looked up and not found, the model did not see it, or saw it and answered wrongly. */
export type Miss = '' | 'not written' | 'not found' | 'not shown' | 'shown, answered wrongly'
export function missed(o: { right: boolean; written: boolean; looked: boolean; shown: boolean }): Miss {
  return o.right ? '' : !o.written ? 'not written' : o.shown ? 'shown, answered wrongly' : o.looked ? 'not found' : 'not shown'
}
