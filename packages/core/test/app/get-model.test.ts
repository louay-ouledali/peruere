import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Session, ToolCall } from '@app/shared'
import { CATALOG } from '../tuning/samples.ts'
import { LIGHT, world, type World } from '../mix/helpers.ts'

let w: World
const began: string[] = []
beforeEach(async () => { began.length = 0; w = await world(); w.service.handlers['downloads.start'] = (async ({ modelId }: { modelId: string }) => { began.push(modelId) }) as unknown as World['service']['handlers']['downloads.start'] })
afterEach(async () => { await w.close() })
const h = (): World['service']['handlers'] => w.service.handlers
const here = async (): Promise<Session> => h()['sessions.create']({ kind: 'chat', modelId: LIGHT })
const calls = (id: string): ToolCall[] => w.last(id).steps?.flatMap((x) => x.calls) ?? []
const plays = (steps: [string, unknown][]): void => { w.light = async (s) => (steps[s.results.length] ? [steps[s.results.length]!] : 'Done.') }
const asking = async (id: string): Promise<ToolCall> => { await w.until(() => w.service.sessions.get(id).state === 'needs-you'); return calls(id).find((c) => c.state === 'asking')! }

describe('a model of the store, asked for in a chat', () => {
  // One that isn't on this computer, and whose name no other one holds.
  const free = CATALOG.find((c) => c.id !== 'dense-4b' && CATALOG.filter((o) => o.name.toLowerCase().includes(c.name.toLowerCase())).length === 1)!
  it('is downloaded only after a yes, with its size and licence in the question', async () => {
    const s = await here(); plays([['get_model', { name: free.name }]])
    await h()['chat.send']({ sessionId: s.id, text: `Install ${free.name}` })
    const c = await asking(s.id); expect(c.summary).toBe(`Download ${free.name}`); expect(c.why).toMatch(/GB|MB/); expect(c.why).toContain(free.license.name); expect(began).toEqual([])
    await h()['tools.answer']({ sessionId: s.id, callId: c.id, decision: 'once' }); await w.idle(s.id)
    expect(began).toEqual([free.id]); expect(calls(s.id)[0]!.output).toContain('has begun')
  })
  it('stays where it is after a no', async () => {
    const s = await here(); plays([['get_model', { name: free.name }]])
    await h()['chat.send']({ sessionId: s.id, text: `Install ${free.name}` })
    await h()['tools.answer']({ sessionId: s.id, callId: (await asking(s.id)).id, decision: 'no' }); await w.idle(s.id); expect(began).toEqual([])
  })
  it('that the store doesn\'t have asks nobody, and says where to look', async () => {
    const s = await here(); plays([['get_model', { name: 'Nobody 900B' }]]); await w.say(s.id, 'Install Nobody 900B')
    expect(calls(s.id)[0]).toMatchObject({ state: 'failed' }); expect(calls(s.id)[0]!.output).toContain('no checked model called "Nobody 900B"'); expect(began).toEqual([])
  })
})
it('it can say how far downloads are, which programs are open and how warm the card is, without a question to the user', async () => {
  const s = await here(); plays([['about_this_app', { part: 'downloads' }], ['about_this_app', { part: 'programs' }], ['about_this_app', { part: 'computer' }]]); await w.say(s.id, 'How far is it?')
  expect(calls(s.id).map((c) => [c.state, c.summary])).toEqual([['done', 'Look how far the downloads are'], ['done', 'Look which programs are open'], ['done', 'Look at this computer']])
  expect(calls(s.id)[0]!.output).toBe('Nothing is being downloaded.'); expect(calls(s.id)[2]!.output).toMatch(/temperature|degrees/)
})
