import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { InstalledModel, Message, PermissionLevel, Session, ToolCall } from '@app/shared'
import { Engine } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { TEAM_NAMES, WITH_TEAM } from '../../src/team/tools.ts'
import { described } from '../../src/agent/tools.ts'
import { openUndo } from '../../src/undo/index.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'
import { Stage, type Someone } from './stage.ts'

// Each step starts git, and that takes a while on Windows when other tests run beside it.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

/** Ana's app is the whole service with a stand-in for the model. Ben is a teammate on another computer. */
const FAKE = path.join(import.meta.dirname, '..', 'fake-engine.mjs')
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
let stage: Stage, service: Service, ben: Someone, project: string
beforeEach(async () => {
  stage = new Stage()
  const ana = stage.person('Ana'), app = path.join(stage.base, 'service')
  ben = stage.person('Ben'); project = ana.folder
  mkdirSync(app); writeFileSync(path.join(app, 'engine.exe'), '')
  const model: InstalledModel = { id: 'm1', specId: 'dense-4b', name: 'Small', files: [{ path: path.join(app, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts, downloaded: false, addedAt: '' }
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => [model], addModels: async () => [model], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null,
    engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder: app, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  service = new Service({ folder: app, version: '0', shelf, readHardware: async () => LAPTOP, undo: await openUndo(path.join(app, 'undo')), engine: new Engine(app, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] })), teams: { now: () => stage.now } })
  await service.ready
  await service.handlers['team.start']({ folder: project, team: 'Shop', name: 'Ana', place: 'origin', code: true })
  await ben.teams.join({ folder: ben.folder, link: (await service.handlers['team.invite']({ folder: project, role: 'member' })).link, name: 'Ben', place: 'origin', code: true })
  await service.handlers['team.sync']({ folder: project })
})
afterEach(async () => { await service.close().catch(() => {}); await stage.end() })

const session = async (permission: PermissionLevel = 'free-in-folder'): Promise<Session> => { const s = await service.handlers['sessions.create']({ kind: 'work', folder: project, modelId: 'm1' }); return service.sessions.update(s.id, { permission }) }
async function play(s: Session, steps: unknown[], idle = true): Promise<{ last: Message; calls: ToolCall[] }> {
  await service.handlers['chat.send']({ sessionId: s.id, text: `do ${JSON.stringify(steps)}` })
  for (let i = 0; i < 600 && (idle ? service.chat.working(s.id) : service.sessions.get(s.id).state !== 'needs-you'); i++) await new Promise((r) => setTimeout(r, 15))
  const last = service.sessions.messages(s.id).at(-1)!
  return { last, calls: last.steps?.flatMap((x) => x.calls) ?? [] }
}
const EDIT = ['edit_file', { path: 'src/a.ts', old_text: 'one', new_text: 'ONE' }], CARD = (more = {}): unknown => ['team_card', { goal: 'Capital letters', files: ['src/a.ts'], ...more }]
const text = (): string => readFileSync(path.join(project, 'src/a.ts'), 'utf8')

it('an agent says what it does before it changes something, and the others see it', async () => {
  const { calls } = await play(await session(), [[EDIT], [CARD()], [['read_file', { path: 'src/a.ts' }]], [EDIT], 'Done.'])
  expect(calls.map((c) => [c.tool, c.state])).toEqual([['edit_file', 'failed'], ['team_card', 'done'], ['read_file', 'done'], ['edit_file', 'done']])
  expect(calls[0]!.output).toContain('team_card'); expect(calls[1]).toMatchObject({ summary: 'Tell the team: Capital letters', risk: 'read' }); expect(text()).toMatch(/^ONE/)
  await service.handlers['team.sync']({ folder: project }); await ben.sync()
  expect((await ben.view()).team!.people.find((p) => p.name === 'Ana')!.cards[0]).toMatchObject({ goal: 'Capital letters', files: ['src/a.ts'], state: 'resting', ai: 'Small', code: true })
})
it('a shared part stops changes and commands without a question, and reading goes on', async () => {
  const part = { kind: 'endpoint', name: '/users', how: 'changes' as const }
  await ben.desk().card({ goal: 'Other users', files: ['web/x.ts'], parts: [part as never] })
  const s = await session('ask-always')
  const { calls } = await play(s, [[CARD({ parts: [part] })], [EDIT], [['run_command', { command: 'node -e "require(\'fs\').writeFileSync(\'x\',\'\')"' }]], [['read_file', { path: 'src/a.ts' }]], 'We have to talk.'])
  expect(calls.map((c) => c.state)).toEqual(['done', 'failed', 'failed', 'done']); expect(calls[1]!.output).toContain('stops here'); expect(text()).toMatch(/^one/)
  expect((await service.handlers['team.look']({ folder: project })).team!.clashes[0]).toMatchObject({ kind: 'part', sessionId: s.id, person: 'Ben' })
})
it('looks again when the user answers, because a teammate may have come first', async () => {
  const s = await session('ask-always')
  await play(s, [[CARD()], [EDIT], 'Done.'], false)
  await ben.desk().card({ goal: 'The same file', files: ['src/a.ts'], parts: [] }); await service.handlers['team.sync']({ folder: project })
  const call = service.sessions.messages(s.id).at(-1)!.steps!.flatMap((x) => x.calls).find((c) => c.state === 'asking')!
  await service.handlers['tools.answer']({ sessionId: s.id, callId: call.id, decision: 'once' })
  for (let i = 0; i < 600 && service.chat.working(s.id); i++) await new Promise((r) => setTimeout(r, 15))
  expect(service.sessions.messages(s.id).at(-1)!.steps!.flatMap((x) => x.calls).at(-1)).toMatchObject({ state: 'failed', output: expect.stringContaining('works in this file too') }); expect(text()).toMatch(/^one/)
})
it('works alone in a session that may only read, and in a project without a team', async () => {
  const { last } = await play(await session('read-only'), [[CARD()], 'RESULTS'])
  expect(last.text).toContain('There is no tool called team_card')
  await service.handlers['team.leave']({ folder: project })
  expect((await play(await session(), [[['read_file', { path: 'src/a.ts' }]], [EDIT], 'Done.'])).calls[1]!.state).toBe('done')
  await expect((async () => service.handlers['team.look']({ folder: stage.base }))()).rejects.toThrow('Open this folder')
})
it('costs little room in the window', () => {
  // About four letters make a token.
  const fixed = JSON.stringify(described(TEAM_NAMES)).length + WITH_TEAM.length
  expect(fixed / 4).toBeLessThan(700)
})
