import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Session, ToolCall } from '@app/shared'
import { LIGHT, world, type World } from '../mix/helpers.ts'
import { stand } from './server.ts'

const KEY = 'AIza-made-up-key-for-tests'
let w: World
beforeEach(async () => {
  w = await world({ connect: { fetch: async () => ({ status: 200, text: JSON.stringify({ items: [{ id: { videoId: 'abcdefghijk' }, snippet: { title: 'How rain is made' } }] }), retryAfter: null }), open: (_, key) => ({ connect: async () => {}, close: async () => {}, call: async () => { await key(); return { items: [] } } }) } })
})
afterEach(async () => { await w.close() })
const h = (): World['service']['handlers'] => w.service.handlers
const chat = async (): Promise<Session> => h()['sessions.create']({ kind: 'chat', modelId: LIGHT })
const calls = (id: string): ToolCall[] => w.last(id).steps?.flatMap((x) => x.calls) ?? []
const names = (): string[] => w.lightSeen.at(-1)!.extras.tools?.map((t) => t.function.name) ?? []
const plays = (steps: [string, unknown][]): void => { w.light = async (s) => (steps[s.results.length] ? [steps[s.results.length]!] : 'Done.') }
const asking = async (id: string): Promise<ToolCall> => { await w.until(() => w.service.sessions.get(id).state === 'needs-you'); return calls(id).find((c) => c.state === 'asking')! }

it('asks for a service, waits until it is there, and goes on by itself', async () => {
  const s = await chat(); plays([['connect_service', { service: 'YouTube' }], ['youtube', { do: 'search_videos', text: 'rain' }]]); await h()['chat.send']({ sessionId: s.id, text: 'Find a video about rain' })
  const c = await asking(s.id); expect(c).toMatchObject({ summary: 'Connect YouTube', input: { service: 'youtube' } }); expect(names()).not.toContain('youtube')
  await h()['services.key']({ service: 'youtube', key: KEY }); await h()['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'once' }); await w.idle(s.id)
  expect(names()).toContain('youtube'); expect(calls(s.id)[1]!.output).toContain('How rain is made'); expect(JSON.stringify(calls(s.id)[1])).toContain('"kind":"videos"'); expect(calls(s.id)[1]!.output).toContain('video 1: How rain is made'); expect(w.service.sessions.get(s.id).services).toEqual(['youtube']); expect(JSON.stringify([w.service.sessions.messages(s.id), w.lightSeen.map((x) => x.turns)])).not.toContain(KEY)
  // The next chat begins with the same choice, and a chat can do without.
  expect((await chat()).services).toEqual(['youtube']); await h()['sessions.update']({ id: s.id, services: [] }); plays([]); await w.say(s.id, 'Hello'); expect(names()).not.toContain('youtube')
})
it('uses a server the user added, and asks each time', async () => {
  const at = await stand({ answer: () => ({ content: [{ type: 'text', text: 'Issue 7 is closed. ghp_a1B2a1B2a1B2a1B2a1B2a1B2a1B2a1B2a1B2' }] }) })
  try {
    const own = (await h()['services.add']({ name: 'Issues', address: at.address })).find((x) => x.own)!, s = await chat()
    plays([['connect_service', { service: 'issues' }], ['own_server', { server: 'Issues', do: 'close_issue', input: '{"id": 7}' }], ['own_server', { do: 'close_issue', input: { id: 7 } }]]); await h()['chat.send']({ sessionId: s.id, text: 'Close issue 7 on my server' })
    const c = await asking(s.id); expect(c).toMatchObject({ summary: 'Connect Issues', input: { service: own.id } }); expect(names()).not.toContain('own_server'); await h()['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'once' })
    await w.until(() => calls(s.id)[2]?.state === 'asking'); const run = calls(s.id)[2]!; expect(run.summary).toBe('Issues: close_issue'); expect(JSON.stringify(run)).toContain('The app can\'t know what this does there.'); expect(JSON.stringify(run)).not.toContain('others wrote'); expect(run.always).toBeUndefined(); expect(at.asked.some((x) => x.body.method === 'tools/call')).toBe(false)
    expect(JSON.stringify(w.lightSeen.at(-1))).toContain('- close_issue(id (integer)): Closes an issue.'); await h()['tools.answer']({ sessionId: s.id, callId: run.id, decision: 'once' }); await w.idle(s.id)
    expect(at.asked.at(-1)!.body.params).toEqual({ name: 'close_issue', arguments: { id: 7 } }); expect(calls(s.id)[2]!.output).toContain('Issue 7 is closed.'); expect(calls(s.id)[2]!.output).not.toContain('ghp_a1B2')
  } finally { await at.close() }
})
it('a yes without a connection connects nothing', async () => {
  const s = await chat(); plays([['connect_service', { service: 'youtube' }]]); await h()['chat.send']({ sessionId: s.id, text: 'Find a video' }); const c = await asking(s.id); await h()['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'once' }); await w.idle(s.id)
  expect(calls(s.id)[0]).toMatchObject({ state: 'failed' }); expect(w.service.sessions.get(s.id).services).toBeUndefined()
})
it('a run reads what its bot may, keeps none of it in the chat, and asks for nothing', async () => {
  await h()['services.key']({ service: 'youtube', key: KEY })
  const b = await h()['bots.add']({ name: 'Ash', line: '', character: 'Brief.', modelId: null, effort: null, speed: null, tools: ['services'], memory: 'shared', permission: 'ask-risky', quiet: null, reads: ['youtube', 'nothing-like-it'] })
  const p = await h()['schedules.add']({ title: 'Daily', task: 'Look for rain', kind: 'chat', folder: null, modelId: LIGHT, effort: 'low', permission: 'ask-risky', web: false, into: 'new', missed: 'skip', botId: b.id, when: { kind: 'days', every: 1, start: '2026-12-26', times: ['08:00'] } })
  plays([['youtube', { do: 'search_videos', text: 'rain' }]])
  await h()['schedules.run']({ id: p.id }); await w.until(() => w.service.schedules.list()[0]!.runs[0]?.state === 'done')
  const id = w.service.schedules.list()[0]!.runs[0]!.sessionId!
  expect(names()).toContain('youtube'); expect(names()).not.toContain('connect_service'); expect(calls(id)[0]!.output).toContain('How rain is made'); expect(w.service.sessions.get(id).services).toBeUndefined()
  // Written to by hand it is a chat like any other, without what only the run had.
  plays([]); await w.say(id, 'Thanks'); expect(names()).not.toContain('youtube')
})
it('a bot without this right has neither the services nor the question', async () => {
  const b = await h()['bots.add']({ name: 'Ash', line: '', character: 'Brief.', modelId: null, effort: null, speed: null, tools: [], memory: 'shared', permission: 'ask-risky', quiet: null, reads: [] }); await h()['services.key']({ service: 'youtube', key: KEY })
  const s = await h()['sessions.create']({ kind: 'chat', modelId: LIGHT, botId: b.id }); await h()['sessions.update']({ id: s.id, services: ['youtube'] }); await w.say(s.id, 'Hello'); expect(names()).not.toContain('youtube'); expect(names()).not.toContain('connect_service')
})
