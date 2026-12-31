// Plays the model of the story `day`: a bot asks on the phone, gets a yes, hands it on with a file, and the computer goes on.
const text = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((c) => c.text ?? '').join('') : '')
const ASKED = 'Maria asks: please explain the new prices. Please also explain the delivery times. By Thursday.'
const PRICES = 'Everything costs five percent more from May.'

/** What it says or calls, or null for the usual answer of the made-up engine. */
export function play(body) {
  const [first] = body.messages, last = text(body.messages.at(-1)), at = body.messages.findLastIndex((m) => m.role === 'user' && !text(m).startsWith('(From the app')), said = text(body.messages[at]), did = body.messages.slice(at).filter((m) => m.role === 'tool').length
  if (text(first).startsWith('You find what')) return JSON.stringify({ points: [['Explain the new prices', 'please explain the new prices'], ['Explain the delivery times', 'explain the delivery times']].filter(([, q]) => last.includes(q)).map(([t, quote]) => ({ text: t, quote })) })
  if (text(first).startsWith('You check whether')) { const want = /What was asked for: (.*)/.exec(last)?.[1] ?? '', part = /<part>\n([\s\S]*)\n<\/part>/.exec(last)?.[1] ?? ''; return JSON.stringify(/prices/.test(want) && part.includes(PRICES) ? { there: 'yes', words: PRICES } : { there: 'no', words: '' }) }
  if (!body.tools) return null
  if (/New mail has come/.test(said)) return did ? 'Told the user.' : [['tell_user', { says: 'Maria asks for the new prices and the delivery times by Thursday. Shall I follow this?' }]]
  if (/^yes\b/i.test(said)) return did ? 'I follow it now.' : [['follow', { title: 'Presentation for Maria', points: ['Explain the new prices', 'Explain the delivery times'] }]]
  if (/look at this/i.test(said)) return did ? 'Dawn has it now and looks at your file.' : [['tell_bot', { bot: 'Dawn', about: ASKED }]]
  if (/still missing/i.test(said)) return 'The delivery times are still missing.'
  return null
}
