// Plays the model of the story `voice`: a long answer about dinner, and telling Dawn about it.
const text = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((c) => c.text ?? '').join('') : '')

/** What it says or calls, or null for the usual answer of the made-up engine. */
export function play(body) {
  const last = body.messages.at(-1), said = text(body.messages.findLast((m) => m.role === 'user' && !text(m).startsWith('(From the app')))
  if (!body.tools) return null
  if (/cook tonight/i.test(said)) return 'How about a leek soup? Cut three leeks into rings and let them soften in butter for ten minutes. Add two potatoes in small pieces and a litre of stock. Let it cook for twenty minutes, then mix it smooth and stir in a little cream. Toast some bread while it cooks. It is enough for four people, and what is left tastes even better tomorrow.'
  if (/about this/i.test(said)) return last.role === 'tool' ? 'Dawn follows the leek soup now.' : [['tell_bot', { bot: 'Dawn', about: 'The leek soup for tonight' }]]
  return null
}
