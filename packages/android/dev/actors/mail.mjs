// Plays the model of the story `mail`: a mail asks for two things by Thursday, a bot proposes to follow it, and the slides hold one.
const text = (m) => (typeof m?.content === 'string' ? m.content : '')

/** What it says or calls, or null for the usual answer of the made-up engine. */
export function play(body) {
  const [first] = body.messages, last = text(body.messages.at(-1)), at = body.messages.findLastIndex((m) => m.role === 'user'), said = text(body.messages[at]), did = body.messages.slice(at).filter((m) => m.role === 'tool').length
  if (text(first).startsWith('You find what')) return JSON.stringify({ points: [] })
  if (text(first).startsWith('You check whether')) {
    const want = /What was asked for: (.*)/.exec(last)?.[1] ?? '', part = /<part>\n([\s\S]*)\n<\/part>/.exec(last)?.[1] ?? ''
    const words = /prices/i.test(want) ? 'Everything costs five percent more from May.' : 'Three days to France and Italy.'
    return JSON.stringify(part.includes(words) ? { there: 'yes', words } : { there: 'no', words: '' })
  }
  if (!body.tools) return null
  if (/New mail has come/.test(said)) {
    const thursday = new Date(); const to = (4 - thursday.getDay() + 7) % 7
    thursday.setDate(thursday.getDate() + (to < 3 ? to + 7 : to))
    const due = `${thursday.getFullYear()}-${String(thursday.getMonth() + 1).padStart(2, '0')}-${String(thursday.getDate()).padStart(2, '0')}`
    return [[['mail', { do: 'list_mail' }]], [['follow', { title: 'Presentation for Maria', due, points: ['Explain the new prices', 'Explain the delivery times'] }]], [['tell_user', { says: 'Maria asks for the new prices and the delivery times by Thursday. Shall I follow this?' }]], 'Told the user.'][did] ?? 'Told the user.'
  }
  return null
}
