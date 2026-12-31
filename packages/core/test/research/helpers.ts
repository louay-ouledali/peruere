import type { Turn } from '../../src/engine/engine.ts'

export type Brain = (question: string, turns: Turn[]) => string | Promise<string>
/** Eight pages, each with a fact of its own about heat pumps. */
// Each one names the subject. A page that doesn't is passed over in a moment, and then a test that waits for "two pages read" can miss it.
export const FACTS = ['A heat pump costs 12,000 euros on average in 2026.', 'A heat pump lasts about 20 years.', 'Germany pays up to 70 percent of the price of a heat pump.', 'A heat pump turns 1 kilowatt hour of power into 3 to 4 of heat.', 'A heat pump costs 30,000 euros on average in 2026.', 'Old houses often need larger radiators for a heat pump.', 'The fan of a heat pump makes about 50 decibels.', 'Installing a heat pump takes 2 to 5 days.']
/** A model that does its job. */
export const good: Brain = (q) => {
  if (q.includes('write only: CLEAR')) return 'CLEAR'
  if (q.includes('Which questions have to be looked up')) return '1. What does a heat pump cost?\n2. How long does a heat pump last?'
  if (q.includes('into a search engine')) return `SEARCH: heat pump ${/last/.test(q.split('right now:')[1]!) ? 'life' : 'cost'}`
  if (q.includes('These pages were found')) return '1, 2, 3, 4, 5, 6, 7, 8'
  if (q.includes('Write down what this page says')) { const f = FACTS.find((x) => q.split('<<<')[1]!.includes(x)); return f ? `CLAIM: ${f}\nQUOTE: ${f}` : 'NOTHING' }
  if (q.includes('Is that enough')) return 'ENOUGH'
  if (q.includes('contradict each other, so that')) { const l = q.split('\n'), n = (t: string): string | undefined => /^(\d+)\./.exec(l.find((x) => x.includes(t)) ?? '')?.[1]; return n('12,000') && n('30,000') ? `AGAINST: ${n('12,000')}, ${n('30,000')}` : 'NONE' }
  if (q.includes('Write the outline')) return 'TITLE: Heat pumps\nSECTION: Costs | 1\nSECTION: Life | 2'
  if (q.includes('Write its section')) return [...q.matchAll(/^\[(\d+)\] (.*?) \(/gm)].map((m) => `${m[2]!.replace(/\.$/, '')} [${m[1]}].`).join(' ')
  if (q.includes('does the source say')) return [...q.matchAll(/^(\d+)\. Sentence/gm)].map((m) => `${m[1]} yes`).join('\n')
  if (q.includes('Write each one again')) return [...q.matchAll(/^(\d+)\. /gm)].map((m) => `${m[1]}. OUT`).join('\n')
  if (q.includes('Sum it up')) return [...q.matchAll(/[^.\n]*\[\d+\]\./g)].slice(0, 3).map((m) => m[0].trim()).join(' ')
  return '?'
}
