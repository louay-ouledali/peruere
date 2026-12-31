import { fakeProvider, type Said } from '../../core/test/connector/fake-provider.ts'

/** A strong model at a stand-in for a cloud provider, for looking at two models in one chat. It plays the same scripts as the stand-in engine: "do [step, step]". */
export async function strong(): Promise<{ origin: string; close: () => Promise<void>; empty: boolean }> {
  interface Turn { role: string; content: string; tool_calls?: unknown[] }
  const usage = { prompt_tokens: 4_200, completion_tokens: 650 }, me = { origin: '', close: async () => {}, empty: false }
  const say = (delta: object, finish_reason: string): Said => ({ sse: [{ choices: [{ delta, finish_reason }], usage }] })
  const provider = await fakeProvider({
    '/models': () => ({ json: { data: [{ id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro' }] } }), '/user/balance': () => ({ json: { is_available: true, balance_infos: [{ currency: 'USD', total_balance: '7.40', granted_balance: '0', topped_up_balance: '7.40' }] } }),
    '/chat/completions': (body) => {
      if (me.empty) return { status: 402, json: { error: { message: 'Insufficient Balance' } } }
      const all = (body as { messages: Turn[] }).messages, at = all.findLastIndex((m) => m.role === 'user' && m.content.includes('do [')), text = all[at]?.content ?? ''
      if (!text.includes('do [')) return say({ content: 'Yeast eats the sugar in the flour and gives off gas. The dough holds the gas back, so it grows.\n\nSourdough does the same with wild yeast and bacteria. It takes longer, and the bread keeps longer.' }, 'stop')
      const step = script(text.slice(text.indexOf('do [') + 3))[all.slice(at).filter((m) => m.tool_calls).length] ?? 'Done.'
      return typeof step === 'string' ? say({ content: step }, 'stop') : say({ tool_calls: step.map(([name, input], index) => ({ index, id: `c${index}`, function: { name, arguments: JSON.stringify(input) } })) }, 'tool_calls')
    },
  })
  return Object.assign(me, { origin: provider.origin, close: async () => { await provider.close() } })
}
/** Something may stand after it, as in a piece of work that is tried again. */
function script(t: string): (string | [string, unknown][])[] { for (let end = t.lastIndexOf(']'); ; end = t.lastIndexOf(']', end - 1)) try { return JSON.parse(t.slice(0, end + 1)) as (string | [string, unknown][])[] } catch (e) { if (end <= 0) throw e } }
const run = (seconds: number, ok = true): unknown => [['run_command', { command: `node -e "setTimeout(()=>process.exit(${ok ? 0 : 1}),${seconds * 1000})"` }]]
/** Three pieces: one checked, one that takes a while, one that nobody checked. `file` is there and holds `old`. */
export const plan = (file: string, old: string, seconds = 5): string => `Put the prices in order and write down how. do ${JSON.stringify([
  [['give_work', { pieces: [
    { title: 'Read the list and mend the second line', what: `Change the second line of ${file}. Leave the rest as it is. do ${JSON.stringify([[['read_file', { path: file }]], [['edit_file', { path: file, old_text: old, new_text: 'two, mended' }]], run(0), 'DONE\nThe second line is mended, and the check passes.'])}`, where: file, check: 'Run the check' },
    { title: 'Run the long check over all lists', what: `Run the check and say what it found. do ${JSON.stringify([run(seconds), 'DONE\nNo list has a mistake.'])}`, where: '', check: '' },
    { title: 'Write down how the lists are kept in order', what: `Write a short note about it. do ${JSON.stringify([[['write_file', { path: 'order.md', text: '# Order\n\nThe cheapest one comes first.\n' }]], 'DONE\nThe note is in order.md.'])}`, where: 'order.md', check: '' },
  ] }]], 'The second line is mended, all lists were checked, and `order.md` says how they are kept in order. Nobody checked the note.'])}`
/** The light one fails twice and the strong one takes over, then the user could go on. */
export const hard = `Find out why the build stops. do ${JSON.stringify([
  [['give_work', { pieces: [{ title: 'Run the build and find the first error', what: `Run it. do ${JSON.stringify([run(0, false), 'NOT DONE\nThe build stops and says nothing.'])}`, where: '', check: 'The build ends without an error' }, { title: 'Repair what it shows', what: 'Repair it.', where: '', check: '' }] }]],
  'The build stops without a message, so I could not find the reason. Run it once in the terminal and send me what it shows.'])}`
