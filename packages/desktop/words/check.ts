const PICKS = /\{\d+\|(?:[^|{}]|\{\d+\})*\|(?:[^|{}]|\{\d+\})*\}/g
/** The places a sentence has for values, as `{0}` or `{1|one|many}`. A place written wrongly is none. */
const places = (text: string): string => /[{}]/.test(text.replace(PICKS, '').replace(/\{\d+\}/g, '')) ? 'broken' : [...new Set([...text.matchAll(/\{(\d+)(?=[}|])/g)].map((m) => m[1]))].sort().join()

const sign = (text: string): string => /^[~!]/.exec(text)?.[0] ?? ''

/** What a language lacks, what it has too much, and where the places for values don't match. An empty text stays English on purpose. */
export function check(texts: string[], words: Record<string, string>): { missing: string[]; left: string[]; wrong: string[] } {
  const all = new Set(texts)
  return {
    missing: texts.filter((t) => !Object.hasOwn(words, t)), left: Object.keys(words).filter((t) => !all.has(t)),
    wrong: Object.entries(words).filter(([en, other]) => other !== '' && (sign(en) !== sign(other) || places(en) !== places(other))).map(([en]) => en),
  }
}
