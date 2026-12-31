/**
 * Measures, and changes nothing: how much of a request stays the same as the one before, so a model has to read only what follows. The table stands in source/map/same-start.md.
 * `SAME=1 npx vitest run test/sessions/same-start.test.ts --disableConsoleIntercept` prints it again.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Session, SessionKind } from '@app/shared'
import { LIGHT, world, type Do, type Seen, type World } from '../mix/helpers.ts'

const KEY = 'made-up-key-1234'
const connect = { fetch: async () => ({ status: 200, text: JSON.stringify({ items: [] }), retryAfter: null }), open: () => {} }
/** About 4,500 letters, ten rounds. */
const long = (i: number): string => `Part ${i}. ${'The shop sells tea, lamps and small tables, and each of them has its own supplier and its own price. '.repeat(44)}`

/** A request the way it reaches the model: instructions, then the tools, then the messages. */
function parts(seen: Seen): [name: string, text: string][] {
  const [system, ...rest] = seen.turns, tools = (seen.extras.tools ?? []) as { function: { name: string } }[]
  return [['instructions', system!.content], ...tools.map((t): [string, string] => [`tool ${t.function.name}`, JSON.stringify(t)]),
    ...rest.map((t, i): [string, string] => [`message ${i + 1} of ${rest.length} (${t.role})`, `${t.role}\n${t.content}${t.tool_calls ? JSON.stringify(t.tool_calls) : ''}${t.reasoning_content ?? ''}`])]
}
function compare(before: Seen, now: Seen): { same: number; all: number; first: string } {
  const a = parts(before), b = parts(now), all = a.reduce((n, [, t]) => n + t.length, 0)
  let same = 0
  for (let i = 0; i < a.length; i++) {
    const x = a[i]![1], y = b[i]?.[1] ?? ''
    if (x === y) { same += x.length; continue }
    let at = 0
    while (at < x.length && x[at] === y[at]) at++
    const cut = (t: string): string => t.slice(Math.max(0, at - 20), at + 50).replace(/\n/g, ' ').replace(/\|/g, '/')
    return { same: same + at, all, first: `${a[i]![0]}: was "${cut(x)}", now "${cut(y)}"${b[i] && b[i]![0].split(' ')[0] !== a[i]![0].split(' ')[0] ? ` (${b[i]![0]})` : ''}` }
  }
  return { same, all, first: 'nothing, only more follows' }
}

describe('how much of a request stays the same', () => {
  let w: World
  afterEach(async () => { vi.useRealTimers(); await w?.close(); w = undefined as never })
  const h = (): World['service']['handlers'] => w.service.handlers
  /** A chat of ten long rounds, ready for what happens next. */
  async function chat(kind: SessionKind = 'chat', more = {}, shown = false, window = 32_768): Promise<Session> {
    w = await world(more)
    const s = await h()['sessions.create']({ kind, modelId: LIGHT, ...(kind === 'work' ? { folder: w.project } : {}) })
    await h()['sessions.update']({ id: s.id, contextTokens: window, permission: 'free-in-folder' })
    w.light = async () => 'Noted, I keep that in mind for the rest of this chat.'
    // A window that shows a chat says so before the first message, also when nothing stands beside it.
    if (shown) h()['side.tell']({ sessionId: s.id, parts: [] })
    for (let i = 1; i <= 10; i++) await w.say(s.id, long(i))
    return s
  }
  const last = (): Seen => w.lightSeen.at(-1)!
  const rows: [what: string, same: number, all: number, first: string][] = []
  const measure = (what: string, before: Seen, now = last()): void => { const r = compare(before, now); rows.push([what, r.same, r.all, r.first]) }

  it('going on', async () => { const s = await chat(); const before = last(); await w.say(s.id, 'And now?'); measure('just going on', before) })
  it('stop and once more', async () => {
    const s = await chat()
    let here!: () => void
    const ready = new Promise<void>((r) => { here = r })
    w.light = async (_, signal): Promise<Do> => { here(); return new Promise<Do>((_, no) => signal.addEventListener('abort', () => no(signal.reason), { once: true })) }
    await h()['chat.send']({ sessionId: s.id, text: 'Sum it all up.' }); await ready; const before = last()
    h()['chat.stop']({ sessionId: s.id }); await w.idle(s.id)
    w.light = async () => 'Here it is.'; await h()['chat.again']({ sessionId: s.id }); await w.idle(s.id)
    measure('stopped, then once more', before)
  })
  it('another chat in between', async () => {
    const s = await chat(); const before = last()
    const other = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT }); await w.say(other.id, 'Something else.'); await w.say(s.id, 'And now?')
    measure('another chat in between', before)
  })
  it('the list of tasks appears', async () => {
    const s = await chat('work'); const before = last(); let n = 0
    w.light = async () => (n++ ? 'The list stands.' : [['tasks', { list: ['Read the files', 'Write the page', 'Check it'] }]])
    await w.say(s.id, 'Make a page about the shop.'); measure('the list of tasks appears (next request of the same answer)', before)
    const inside = last(); w.light = async () => 'Done.'; await w.say(s.id, 'And now?'); measure('the message after the one with the list', inside)
  })
  it('the side is opened', async () => {
    const s = await chat('chat', {}, true); const before = last()
    h()['side.tell']({ sessionId: s.id, parts: [{ id: 'n1', kind: 'text', name: 'Prices', text: 'Tea 4, lamps 30.' }] }); await w.say(s.id, 'And now?')
    measure('something is put beside the chat', before)
    const r = compare(before, last()); expect(r.same).toBe(r.all)
  })
  it('a window tells of a new chat only after its first message', async () => {
    w = await world()
    const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT })
    await w.say(s.id, long(1)); const before = last()
    h()['side.tell']({ sessionId: s.id, parts: [] }); await w.say(s.id, 'And now?')
    measure('the window tells of a new chat after its first message', before)
    const r = compare(before, last()); expect(r.same).toBe(r.all)
  })
  it('a word brings a tool in a small window', async () => {
    const s = await chat('chat', {}, false, 24_000); const before = last()
    await w.say(s.id, 'Remind me tomorrow to order tea.')
    measure('a word of the user brings a tool, in a window of 24,000', before)
  })
  it('a service is switched on', async () => {
    const s = await chat('chat', { connect }); const before = last()
    await h()['services.key']({ service: 'youtube', key: KEY }); await h()['sessions.update']({ id: s.id, services: ['youtube'] }); await w.say(s.id, 'And now?')
    measure('a service is switched on', before)
    // All that stood there stays, up to the end of the tools and beyond: only more follows, or its own tool comes after the others.
    const was = parts(before), now = parts(last())
    expect(now.slice(0, was.filter(([n]) => !n.startsWith('message')).length)).toEqual(was.filter(([n]) => !n.startsWith('message')))
  })
  it('a memory is added', async () => {
    const s = await chat(); const before = last()
    await h()['memory.add']({ text: 'The shop opens at nine.' }); await w.say(s.id, 'When does the shop open?')
    measure('a memory is added', before)
  })
  it('the day changes', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 30, 23, 50) })
    const s = await chat(); const before = last()
    vi.setSystemTime(new Date(2026, 11, 31, 0, 10)); await w.say(s.id, 'And now?')
    measure('the day changes', before)
  })
  it('the bot changes', async () => {
    const s = await chat(); const before = last()
    await h()['bots.add']({ name: 'Ash', line: '', character: 'Brief.', modelId: null, effort: null, speed: null, tools: [], memory: 'shared', permission: 'ask-risky', quiet: null, reads: [] })
    const bot = w.service.bots.list().find((b) => b.name === 'Ash')!
    await h()['sessions.update']({ id: s.id, botId: bot.id }); await w.say(s.id, 'And now?')
    measure('the chat goes to another bot', before)
  })
  it('gives the table', () => {
    expect(rows).toHaveLength(12)
    if (!process.env['SAME']) return
    console.log(['| What happened | Letters the same | Of | First different thing |', '|---|---|---|---|', ...[...rows].sort((a, b) => a[1] / a[2] - b[1] / b[2]).map(([what, same, all, first]) => `| ${what} | ${same.toLocaleString('en-US')} (${Math.round((100 * same) / all)} %) | ${all.toLocaleString('en-US')} | ${first} |`)].join('\n'))
  })
})
