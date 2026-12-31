// Plays the model of the story `meeting`: before it, what it is about and what is open. After it, what came out goes into what Flint follows.
const text = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((c) => c.text ?? '').join('') : '')
const PRICES = 'Everything costs five percent more from May.'

/** What it says or calls, or null for the usual answer of the made-up engine. */
export function play(body) {
  const [first] = body.messages, last = text(body.messages.at(-1)), at = body.messages.findLastIndex((m) => m.role === 'user' && !text(m).startsWith('(From the app')), said = text(body.messages[at]), tools = body.messages.slice(at).filter((m) => m.role === 'tool'), did = tools.length
  if (text(first).startsWith('You find what')) return JSON.stringify({ points: /how long delivery takes/.test(last) ? [{ text: 'Say how long delivery takes', quote: 'say how long delivery takes' }] : [] })
  if (text(first).startsWith('You check whether')) { const want = /What was asked for: (.*)/.exec(last)?.[1] ?? '', part = /<part>\n([\s\S]*)\n<\/part>/.exec(last)?.[1] ?? ''; return JSON.stringify(/prices/.test(want) && part.includes(PRICES) ? { there: 'yes', words: PRICES } : { there: 'no', words: '' }) }
  if (!body.tools) return null
  // The job that begins with appointments gets along what the bots follow for this one.
  if (/appointment begins soon/i.test(said)) return `At ${new Date(Date.now() + 10 * 60_000).toTimeString().slice(0, 5)}, Spring offer with Maria, Room 2. ${/still open: [^\n]*delivery times/i.test(said) ? 'Still open in your talk: the delivery times.' : 'I was told nothing about what you follow.'}`
  return null
}
