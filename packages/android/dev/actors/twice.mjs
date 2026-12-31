// Plays the model of an answer that is written anew: it names a project the file doesn't have, and takes its time with the second try.
const text = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((c) => c.text ?? '').join('') : '')
let step = 0

/** What it says or calls, or null for the usual answer of the made-up engine. */
export function play(body) {
  if (!body.tools || !body.messages.some((m) => m.role === 'user' && text(m).includes('Which projects are in list.md'))) return null
  step++
  if (step === 1) return [['read_file', { path: 'list.md' }]]
  // Slow enough that the chat can be opened before the second try: who opens it later is not told that there is one.
  if (step === 2) return { text: 'They are:\n- **alpha-tool**\n- **beta_app**\n- **delta_db**', every: 900 }
  return { text: 'They are:\n- **alpha-tool**\n- **beta_app**\n- **gamma-site**', every: 3_000 }
}
