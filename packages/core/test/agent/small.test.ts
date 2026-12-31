import { afterEach, describe, expect, it } from 'vitest'
import type { ToolCall } from '@app/shared'
import { meant, narrow, sent, USE } from '../../src/engine/few.ts'
import type { Answer, Extras, Turn } from '../../src/engine/engine.ts'
import { Repeats } from '../../src/agent/repeats.ts'
import { tokensOf } from '../../src/research/text.ts'
import { untried } from '../../src/work/words.ts'
import { LIGHT, world, type Do, type World } from '../mix/helpers.ts'

// What a model on this computer gets, seen the way the engine sends it: the few tools in front and the one for all others.
let w: World | undefined
afterEach(async () => { await w?.close(); w = undefined })

interface Request { turns: Turn[]; tools: string; names: string[] }
/** The stand-in does what the real engine does between the chat and the model, and keeps each request. */
function asSent(said = ''): Request[] {
  const all: Request[] = [], engine = w!.service.engine as unknown as { chat: (...a: unknown[]) => Promise<Answer> }, real = engine.chat.bind(engine)
  engine.chat = async (...a: unknown[]) => {
    const extras = a[4] as Extras, less = extras.tools && extras.few ? narrow(extras.tools, extras.few, extras.late) : null, tools = less?.tools ?? extras.tools ?? []
    all.push({ turns: structuredClone(sent(a[0] as Turn[], less?.behind ?? new Set())), tools: JSON.stringify(tools), names: tools.map((t) => t.function.name) })
    const answer = await real(...a)
    return { ...answer, ...(said && answer.calls.length ? { text: said } : {}), calls: meant(answer.calls, less?.behind ?? new Set()) }
  }
  return all
}
const chat = () => w!.service.handlers['sessions.create']({ kind: 'chat', modelId: LIGHT })
const calls = (id: string): ToolCall[] => w!.last(id).steps?.flatMap((x) => x.calls) ?? []
const plays = (...steps: Do[]): void => { w!.light = async (s) => steps[s.results.length] ?? 'Done.' }

describe('what a model on this computer reads', () => {
  it('is short at first, and the same letter for letter through ten messages, a service that joins and a restart', async () => {
    w = await world({ connect: { fetch: async () => ({ status: 200, text: '{"items":[]}', retryAfter: null }), open: () => ({ connect: async () => {}, close: async () => {} }) as never } })
    const requests = asSent(), s = await chat()
    for (let n = 1; n <= 10; n++) {
      if (n === 4) plays([[USE, { name: 'remind_me', input: { text: 'Call', in_minutes: 5 } }]])
      else plays()
      if (n === 6) { await w!.service.handlers['services.key']({ service: 'youtube', key: 'AIza-made-up-key-for-tests' }); await w!.service.handlers['sessions.update']({ id: s.id, services: ['youtube'] }) }
      if (n === 8) await w!.restart()
      await w!.say(s.id, `Message number ${n}`)
      if (n === 4) expect(calls(s.id)[0]).toMatchObject({ tool: 'remind_me', state: 'done' })
    }
    const first = requests[0]!
    expect(tokensOf(first.turns.map((t) => t.content).join('\n') + first.tools)).toBeLessThan(3_200)
    expect(first.names).toContain(USE); expect(first.names).not.toContain('set_schedule')
    for (const r of requests) { expect(r.turns[0]!.content).toBe(first.turns[0]!.content); expect(r.tools).toBe(first.tools) }
    // The joined one is told beside a message, and the model can call it through the one tool.
    expect(JSON.stringify(requests.at(-1)!.turns)).toContain('youtube for YouTube')
  })
})

describe('a step that only opened a page', () => {
  const open: Do = [['open_page', { page: 'store' }]], WISH = 'I would like to have a look where the models are sold'
  it('ends the answer with the app\'s own sentence, in the user\'s language', async () => {
    w = await world(); const s = await chat()
    plays(open); let before = w!.lightSeen.length; await w!.say(s.id, WISH)
    expect(w!.lightSeen.length - before).toBe(1); expect(w!.last(s.id)).toMatchObject({ text: 'Here is the store.', state: 'done' })
    before = w!.lightSeen.length; await w!.say(s.id, 'Ich würde gern sehen, wo die Modelle verkauft werden')
    expect(w!.lightSeen.length - before).toBe(1); expect(w!.last(s.id).text).toBe('Hier ist der Store.')
  })
  it('goes on where more was wished for, or something else was done', async () => {
    w = await world(); const s = await chat()
    for (const [said, step] of [[`${WISH}, and then tell me which is best`, open], ['one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen', open], [WISH, [...open, ['about_this_app', {}]] as Do]] as const) {
      plays(step); const before = w!.lightSeen.length; await w!.say(s.id, said)
      expect([said, w!.lightSeen.length - before, w!.last(s.id).text]).toEqual([said, 2, 'Done.'])
    }
  })
  it('keeps the model\'s own words where it said some', async () => {
    w = await world(); asSent('Over there you find them.'); const s = await chat()
    plays(open); const before = w!.lightSeen.length; await w!.say(s.id, WISH)
    expect(w!.lightSeen.length - before).toBe(1); expect(w!.last(s.id)).toMatchObject({ text: '', state: 'done' }); expect(w!.last(s.id).steps![0]!.text).toBe('Over there you find them.')
  })
})

describe('the same call again', () => {
  it('is not run, and the third time ends the answer', async () => {
    w = await world(); const s = await chat()
    w!.light = async () => [['remember', { text: 'The user likes tea.' }]]
    await w!.say(s.id, 'I like tea')
    const all = calls(s.id)
    expect(all.length).toBe(3); expect(all.slice(1).map((c) => c.output)).toEqual(Array(2).fill('You already did this. Its result stands above. Answer the user now.'))
    expect(w!.last(s.id).ended).toBe('stuck'); expect((await w!.service.handlers['memory.list'](undefined)).length).toBe(1)
  })
  it('is run where the result can be another one, after a change, and after a failure', () => {
    for (const tool of ['look', 'wait', 'run_command', 'read_file', 'tasks', 'run_command in C:\\x']) {
      const r = new Repeats(); r.ran(tool, '{}', true, 'one', false); expect([tool, r.before(tool, '{}')]).toEqual([tool, null])
    }
    const r = new Repeats()
    r.ran('about_this_app', '{}', true, 'full', false); r.ran('edit_file', '{"a":1}', true, 'changed', true)
    expect(r.before('about_this_app', '{}')).toBeNull(); expect(r.before('edit_file', '{"a":1}')!.output).toContain('already did this')
    r.ran('read_page', '{}', false, 'no such page', false); expect(r.before('read_page', '{}')).toBeNull()
  })
})

describe('code that was changed and never ran', () => {
  const work = async () => { const s = await w!.service.handlers['sessions.create']({ kind: 'work', modelId: LIGHT, folder: w!.project }); return w!.service.handlers['sessions.update']({ id: s.id, permission: 'free-in-folder' }) }
  const made: Do = [['write_file', { path: 'sum.mjs', text: 'console.log(1 + 1)\n' }]], run: Do = [['run_command', { command: 'node sum.mjs' }]]
  it('sends the model back once to run it, and not when it ran or was only a text', async () => {
    w = await world(); const s = await work(), requests = asSent()
    plays(made); await w.say(s.id, 'Write sum.mjs, it prints the sum of 1 and 1.')
    expect(requests.filter((r) => JSON.stringify(r.turns.at(-1)).includes('ran nothing since'))).toHaveLength(1)
    expect(requests.map((r) => String(r.turns.at(-1)!.content)).find((t) => t.includes('ran nothing since'))).toMatch(/Without tests, call what you wrote in one short command, such as node -e/)
    expect(JSON.stringify(w.last(s.id))).not.toContain('ran nothing since')
    const before = requests.length; plays(made, run); await w.say(s.id, 'Write it again and run it.')
    expect(JSON.stringify(requests.slice(before).map((r) => r.turns.at(-1)))).not.toContain('ran nothing since')
    const later = requests.length; plays([['write_file', { path: 'notes.md', text: 'Hello\n' }]]); await w.say(s.id, 'Write notes.md.')
    expect(JSON.stringify(requests.slice(later).map((r) => r.turns.at(-1)))).not.toContain('ran nothing since')
  })
  it('counts what ran after the last change', () => {
    const c = (tool: string, input: object, state = 'done', risk = 'change'): never => ({ tool, input, state, risk }) as never
    expect(untried([c('edit_file', { path: 'a.ts' }), c('run_command', { command: 'npm test' })])).toEqual([])
    expect(untried([c('run_command', { command: 'npm test' }), c('edit_file', { path: 'a.ts' }), c('edit_file', { path: 'a.ts' }), c('write_file', { path: 'b.md' })])).toEqual(['a.ts'])
    expect(untried([c('edit_file', { path: 'a.ts' }), c('run_command', { command: 'dir' }, 'done', 'read')])).toEqual(['a.ts'])
    expect(untried([c('edit_file', { path: 'a.ts' }), c('run_command', { command: 'npm test' }, 'refused')])).toEqual(['a.ts'])
    expect(untried([c('edit_file', { path: 'a.ts' }, 'failed'), c('edit_file', { path: 'site.js' }), c('open', { what: 'index.html' })])).toEqual([])
  })
})
