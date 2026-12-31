// Plays the model of the story `report`: a research about a heat pump, then what is told to a bot, and looked up again.
const text = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((c) => c.text ?? '').join('') : '')
const FACTS = ['The state pays up to 70 percent', 'costs 12,000 euros', 'stays below 55 degrees', 'quiet enough', '3 to 4 of heat']

function research(q) {
  if (q.includes('write only: CLEAR')) return 'CLEAR'
  if (q.includes('Which questions have to be looked up')) return '1. What does a heat pump cost?\n2. Does a heat pump work in an old house?'
  if (q.includes('into a search engine')) return `SEARCH: heat pump ${/old house/.test(q.split('right now:')[1] ?? '') ? 'old house' : 'cost'}`
  if (q.includes('These pages were found')) return '1, 2, 3, 4, 5'
  if (q.includes('Write down what this page says')) { const lines = (q.split('<<<')[1] ?? '').split('\n'), f = lines.find((l) => FACTS.some((x) => l.includes(x))); return f ? `CLAIM: ${f.trim()}\nQUOTE: ${f.trim()}` : 'NOTHING' }
  if (q.includes('Is that enough')) return 'ENOUGH'
  if (q.includes('contradict each other, so that')) return 'NONE'
  if (q.includes('Write the outline')) return 'TITLE: A heat pump for a house from 1975\nSECTION: What it costs | 1\nSECTION: Which houses fit | 2'
  if (q.includes('Write its section')) return [...q.matchAll(/^\[(\d+)\] (.*?) \(/gm)].map((m) => `${m[2].replace(/\.$/, '')} [${m[1]}].`).join(' ')
  if (q.includes('does the source say')) return [...q.matchAll(/^(\d+)\. Sentence/gm)].map((m, i) => `${m[1]} ${i ? 'yes' : 'no'}`).join('\n')
  if (q.includes('Write each one again')) return [...q.matchAll(/^(\d+)\. /gm)].map((m) => `${m[1]}. OUT`).join('\n')
  if (q.includes('Sum it up')) return [...q.matchAll(/[^.\n]*\[\d+\]\./g)].slice(0, 2).map((m) => m[0].trim()).join(' ')
  return null
}

/** What it says or calls, or null for the usual answer of the made-up engine. */
export function play(body) {
  const [first] = body.messages, at = body.messages.findLastIndex((m) => m.role === 'user' && !text(m).startsWith('(From the app')), said = text(body.messages[at]), did = body.messages.slice(at).filter((m) => m.role === 'tool').length
  const asked = body.messages.length === 2 && !body.tools ? research(text(body.messages[1])) : null
  if (asked !== null) return asked
  if (!body.tools) return null
  if (/Is that so/i.test(said)) return 'Yes. The page says it word for word: “A heat pump works in an old house when the water in the radiators stays below 55 degrees” [2].'
  if (/tell flint/i.test(said)) return did ? 'Flint has it now.' : [['tell_bot', { bot: 'Flint', about: 'Whether a heat pump pays off for the house from 1975. The research says it works when the radiator water stays below 55 degrees, and costs about 12,000 euros.' }]]
  if (/what did we find out about/i.test(said)) return did ? 'We looked into it: a heat pump works in an old house when the water in the radiators stays below 55 degrees, and it costs about 12,000 euros.' : [['look_in_mine', { words: ['heat', 'pump'] }]]
  return null
}
