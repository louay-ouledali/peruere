import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { EngineStatus } from '@app/shared'
import type { Engine } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import { openShelf } from '../../src/store/index.ts'
import { FACTS, good } from '../research/helpers.ts'
import { until } from '../store/local-server.ts'
import { LAPTOP } from '../tuning/samples.ts'
import { world, you, type World } from '../web/helpers.ts'
import { fakeProvider, type Said } from './fake-provider.ts'

/** Everything that can use a model has to work with a group, also when one of its models is used up on the way. */
let folder: string, w: World, service: Service, groupId: string, first: Awaited<ReturnType<typeof company>>, second: Awaited<ReturnType<typeof company>>, closing: (() => Promise<unknown>)[]
const company = async (name: string, /** After so many answers it is at its limit. */ enough: number) => {
  const p = await fakeProvider({
    '/v1/models': () => ({ json: { data: [{ id: name, context_length: 131_072 }] } }),
    '/v1/chat/completions': (body, n): Said => {
      if (n > enough) return { status: 429, headers: { 'retry-after': '7200' }, json: { error: { message: 'Rate limit reached.' } } }
      const q = String(body.messages.at(-1).content), text = good(q, body.messages) as string
      return { sse: [{ choices: [{ delta: { content: text === '?' ? `${name} says hello.` : text } }] }, { choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 100, completion_tokens: 20 } }, 'data: [DONE]'] }
    },
  })
  return { ...p, count: () => p.chats('/v1/chat/completions').length }
}
const h = (): Service['handlers'] => service.handlers
beforeEach(async () => {
  folder = mkdtempSync(join(tmpdir(), 'groups-all-')); mkdirSync(join(folder, 'project')); closing = []
  w = await world(); first = await company('first', 3); second = await company('second', 1_000)
  const shelf = await openShelf(join(folder, 'store'), { catalog: () => [], engineBuilds: () => [] }), status: EngineStatus = { state: 'stopped', modelId: null, contextTokens: null, backend: null, fit: null }
  const engine = { status, onChange: () => {}, pid: null, ram: () => 0, serves: () => false, stop: async () => {}, count: async () => 10 } as unknown as Engine
  service = new Service({ folder: join(folder, 'data'), version: '0', shelf, engine, readHardware: async () => LAPTOP, web: w.options, schedules: { every: 0 }, research: { space: 0, patience: 0.01 }, addresses: { mistral: `${first.origin}/v1`, deepseek: `${second.origin}/v1` } })
  await service.ready
  closing.push(() => shelf.close(), () => service.close(), first.close, second.close, () => w.end())
  await h()['connections.add']({ kind: 'mistral', name: 'One', key: 'key-one' }); await h()['connections.add']({ kind: 'deepseek', name: 'Two', key: 'key-two' })
  const { models } = await h()['connections.list']()
  groupId = (await h()['groups.save']({ name: 'Free', way: 'order', waits: false, members: models.map((m) => m.id) })).groups[0]!.modelId
})
afterEach(async () => { for (const c of closing) await c(); rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

it('researches to the end when one is used up on the way, and says who worked on it', async () => {
  await service.web.set({ service: 'you', on: true })
  FACTS.forEach((f, i) => { w.sites[`p${i}.test/`] = `<title>Page ${i}</title><main><p>${f}</p><p>${'Many people ask about heating at home and what they should choose. '.repeat(6)}</p></main>` })
  let n = 0
  w.services['api.you.com'] = () => ({ text: you((n++ % 2 ? [1, 3, 5, 7] : [0, 4, 2, 6]).map((i) => ({ title: `Page ${i}`, url: `http://p${i}.test/`, snippets: ['About heat pumps'] }))) })
  const { id } = await h()['sessions.create']({ kind: 'chat', modelId: groupId })
  expect((await h()['research.estimate']({ sessionId: id })).length).toBeGreaterThan(0)
  await h()['research.start']({ sessionId: id, task: 'What about heat pumps?', size: 'quick', alone: true })
  await until(() => !service.chat.working(id))
  const m = service.sessions.messages(id).at(-1)!
  expect(m).toMatchObject({ state: 'done', research: { state: 'done' } })
  expect(m.text).toContain('# Heat pumps')
  expect(m.stats!.by!.slice().sort()).toEqual(['first at One', 'second at Two'])
  expect(m.stats!.sentTo!.slice().sort()).toEqual(['One', 'Two'])
  // Several pages are read at the same time, so a few may already be on their way when the first refusal comes. After that nobody asks it again.
  expect(first.count()).toBeLessThan(10)
  expect(second.count()).toBeGreaterThan(5)
})
it('answers a schedule', async () => {
  const s = await h()['schedules.add']({ title: 'Morning', task: 'Say hello.', when: { kind: 'days', every: 1, start: '2026-12-27', times: ['08:00'] }, kind: 'chat', folder: null, modelId: groupId, effort: 'off', permission: 'ask-risky', web: false, into: 'new', missed: 'skip' })
  expect(s.problem).toBeUndefined()
  await h()['schedules.run']({ id: s.id })
  await until(() => service.sessions.list().length === 1 && !service.chat.working(service.sessions.list()[0]!.id))
  const [run] = (await h()['schedules.list']()).find((x) => x.id === s.id)!.runs
  expect(run).toMatchObject({ state: 'done' })
  expect(service.sessions.messages(run!.sessionId!).at(-1)).toMatchObject({ text: 'first says hello.', stats: { by: ['first at One'] } })
  // Without the group the schedule says what is wrong, instead of taking another model.
  await h()['groups.remove']({ id: (await h()['connections.list']()).groups[0]!.id })
  expect((await h()['schedules.list']())[0]!.problem).toBeTruthy()
})
it('can have a role, and stays in the profiles', async () => {
  await h()['settings.set']({ mainModelId: groupId, roles: { chat: null, work: groupId } })
  expect((await h()['sessions.create']({ kind: 'work', folder: join(folder, 'project') })).modelId).toBe(groupId)
  expect((await h()['sessions.create']({ kind: 'chat' })).modelId).toBe(groupId)
  const copy = await h()['profiles.copy']({ name: 'Mine' })
  await h()['settings.set']({ mainModelId: '@deepseek/second', roles: { chat: null, work: null } })
  await h()['profiles.use']({ id: copy.id })
  expect(await h()['settings.get']()).toMatchObject({ mainModelId: groupId, roles: { work: groupId } })
  expect((await h()['profiles.list']()).all[0]!.missing).toEqual([])
  const path = join(folder, 'mine.json')
  await h()['profiles.save']({ id: copy.id, path })
  expect((await h()['profiles.read']({ path })).left.join(' ')).not.toContain('@group')
  // A group that is gone is named by the name it had.
  await h()['groups.remove']({ id: (await h()['connections.list']()).groups[0]!.id })
  for (const p of (await h()['profiles.list']()).all) expect(p.missing.join(' ')).not.toContain('@group')
  expect((await h()['sessions.create']({ kind: 'chat' })).modelId).not.toBe(groupId)
})
