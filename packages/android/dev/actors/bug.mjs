// Plays the model of the story `bug`: a total that leaves out the amount, a test that says so, the repair, one fault more, and the same again after Undo.
const text = (m) => (typeof m?.content === 'string' ? m.content : Array.isArray(m?.content) ? m.content.map((c) => c.text ?? '').join('') : '')
const FIXED = 'export const total = (items) => items.reduce((sum, x) => sum + x.price * x.amount, 0)\n'
const WHOLE = 'export const total = (items) => items.reduce((sum, x) => sum + x.price * (x.amount ?? 1), 0)\n'
const FAULT = '- `src/total.mjs:1` A thing without an amount makes the total no number.\n  `x.amount` is missing then. Show it: add up `[{ price: 2 }]`.'
const RUN = ['run_command', { command: 'node --test' }], read = ['read_file', { path: 'src/total.mjs' }], write = (t) => ['write_file', { path: 'src/total.mjs', text: t }]

/** What it says or calls, or null for the usual answer of the made-up engine. */
export function play(body) {
  const [first] = body.messages, last = text(body.messages.at(-1)), at = body.messages.findLastIndex((m) => m.role === 'user' && !text(m).startsWith('(From the app')), said = text(body.messages[at]), tools = body.messages.slice(at).filter((m) => m.role === 'tool'), did = tools.length
  if (said.startsWith('Read these changes of a project')) return FAULT
  if (text(first).startsWith('You find what')) return JSON.stringify({ points: [{ text: 'A thing without an amount counts once', quote: 'A thing without an amount makes the total no number' }] })
  if (text(first).startsWith('You check whether')) { const part = /<part>\n([\s\S]*)\n<\/part>/.exec(last)?.[1] ?? '', words = '(x.amount ?? 1)'; return JSON.stringify(part.includes(words) ? { there: 'yes', words } : { there: 'no', words: '' }) }
  if (!body.tools) return null
  // What it says about the test is what the last run said.
  const verdict = () => (/\bfail 0\b/.test(text(tools.at(-1))) ? 'The test passes now.' : 'The test still fails.')
  if (/total is wrong/i.test(said)) return [[read], [RUN], [write(FIXED)], [RUN]][did] ?? `The amount was left out of the sum. ${verdict()}`
  if (/without an amount/i.test(said)) return [[write(WHOLE)], [RUN]][did] ?? `A thing without an amount counts once now. ${verdict()}`
  return null
}
