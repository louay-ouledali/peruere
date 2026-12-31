/** One assistant through its first days: set up in a chat, woken by a page and by itself, up to its lid, over a restart. A false clock, a false page and a false model. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import type { Push, Schedule, ScheduleCard, ToolCall } from '@app/shared'
import type { SchedulesOptions } from '../../src/schedule/schedules.ts'
import { Engine } from '../../src/engine/engine.ts'
import { Service } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'
const FAKE = join(import.meta.dirname, '..', 'fake-engine.mjs')
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
let base: string, folder: string, project: string, service: Service, now: Date, installed: string[]
const news: Push['schedule.news'][] = []
const start = async (outside: Partial<SchedulesOptions> = {}): Promise<Service> => {
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => installed.map((id) => ({ id, specId: 'dense-4b', name: id === 'm1' ? 'Small' : id, files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts, downloaded: false, addedAt: '' })), addModels: async () => [], removeModel: async () => {},
    engineBuilds: () => [], bestEngine: () => null, engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'x', backend: 'cuda', folder, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  const s = new Service({ folder, version: '0', shelf, readHardware: async () => LAPTOP, engine: new Engine(folder, (_, args) => ({ program: process.execPath, args: [FAKE, ...args] })), schedules: { every: 0, now: () => now, ...outside } })
  s.onPush((topic, data) => { if (topic === 'schedule.news') news.push(data as Push['schedule.news']) })
  await s.ready
  return s
}
let page: string
const again = (): Promise<Service> => start({ page: async () => page })
beforeEach(async () => { news.length = 0; installed = ['m1']; now = new Date(2026, 11, 26, 7, 0); page = 'Green tea: 10'; base = mkdtempSync(join(tmpdir(), 'first-')); folder = join(base, 'app'); mkdirSync(folder); writeFileSync(join(folder, 'engine.exe'), ''); service = await again() })
afterEach(async () => { await service.close().catch(() => {}); rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) })

const until = async (ok: () => boolean): Promise<void> => { for (let i = 0; i < 600; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 15)) } throw new Error('It took too long.') }
const h = (): Service['handlers'] => service.handlers
const one = (): Schedule => service.schedules.list()[0]!
const clock = async (day: number, hour: number, minute = 0): Promise<void> => { now = new Date(2026, 11, day, hour, minute); await service.schedules.tick() }
const over = (): Promise<void> => until(() => !one().runs.some((r) => ['waiting', 'running'].includes(r.state)) && !service.chat.busy)
/** The model is gone again after its work. */
const rested = (): Promise<void> => until(() => service.engine.status.state === 'stopped')
const asked = (n = 0): string => service.sessions.messages(one().runs[n]!.sessionId!)[0]!.text
const at = (iso: string | null): string | null => iso && new Date(iso).toString().slice(4, 21)
const restart = async (): Promise<void> => { await service.close(); service = await again() }

it('is set up, sleeps, wakes, speaks, writes, rests, reaches its lid and goes on the next day', async () => {
  // Set up in a chat: all of it is shown first, and nothing is there before the yes.
  const task = `do ${JSON.stringify([[['tell_user', { says: 'Look at the tea.' }], ['write_sheet', { text: 'Seen once.' }], ['wake_me', { in_minutes: 30, why: 'Look again.' }]], 'Noted.'])}`
  const chat = await h()['sessions.create']({ kind: 'chat', modelId: 'm1' })
  await h()['chat.send']({ sessionId: chat.id, text: `do ${JSON.stringify([[['set_schedule', { title: 'Tea prices', task, wake_on: 'page', url: 'https://prices.example/tea', rest: true, quietly: true }]], 'Done.'])}` })
  await until(() => service.sessions.get(chat.id).state !== 'answering')
  const call = (): ToolCall => service.sessions.messages(chat.id).at(-1)!.steps![0]!.calls[0]!
  expect(call().state, call().output).toBe('asking'); expect(service.schedules.list()).toEqual([])
  const card = call().input as unknown as ScheduleCard
  await h()['tools.answer']({ sessionId: chat.id, callId: call().id, decision: 'once', schedule: { ...card.schedule, most: { runs: 3 } } }); await until(() => service.sessions.get(chat.id).state === 'idle')
  expect(one()).toMatchObject({ title: 'Tea prices', on: true, rest: true, quietly: true, most: { runs: 3 }, runs: [] })

  // Closed and opened again: the model is not loaded, and it sleeps while the page stays as it is.
  await restart(); expect(service.engine.status.state).toBe('stopped')
  await clock(26, 8); await clock(26, 9); expect(one().runs).toEqual([]); expect(service.engine.status.state).toBe('stopped')

  // The page changes: the model is loaded, works, and goes again.
  page = 'Green tea: 9'
  await clock(26, 10); await over()
  expect(one().runs[0]).toMatchObject({ state: 'done', by: ['When prices.example changes'] }); expect(asked()).toContain('> Green tea: 9')
  expect(news.map((n) => n.says)).toEqual(['Look at the tea.']); expect(one().sheet).toBe('Seen once.'); expect(at(one().wake?.at ?? null)).toBe('Dec 26 2026 10:30')
  await rested()

  // Its own time, over a restart. The sheet comes along.
  await restart(); expect(one().sheet).toBe('Seen once.'); expect(at(one().wake?.at ?? null)).toBe('Dec 26 2026 10:30')
  await clock(26, 10, 29); expect(one().runs).toHaveLength(1)
  await clock(26, 10, 30); await over(); expect(one().runs).toHaveLength(2)
  expect(asked()).toContain('You set this time yourself'); expect(asked()).toContain('Seen once.'); await rested()
  await clock(26, 11); await over(); expect(one().runs.map((r) => r.state)).toEqual(['done', 'done', 'done']); await rested()

  // The lid: the next one does not run, says so once, and no model is loaded for it.
  news.length = 0; await clock(26, 11, 30)
  expect(one().runs[0]).toMatchObject({ state: 'missed', why: expect.stringContaining('the most you set') }); expect(news).toHaveLength(1)
  page = 'Green tea: 8'; await clock(26, 12, 30); expect(news).toHaveLength(1); expect(service.engine.status.state).toBe('stopped')

  // The next day it goes on, after another restart.
  await restart(); news.length = 0
  await clock(27, 8); await over(); page = 'Green tea: 7'; await clock(27, 9); await over()
  expect(one().runs[0]).toMatchObject({ state: 'done' }); expect(asked()).toContain('> Green tea: 7'); expect(news.map((n) => n.says)).toContain('Look at the tea.'); await rested()
  const log = await h()['schedules.log']({ id: one().id }); expect(log.week.runs).toBe(log.runs.filter((r) => r.sessionId).length)
})
