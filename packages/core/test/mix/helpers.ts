import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AnswerStats, ChatFile, Effort, EngineStatus, InstalledModel, Message, PairInput, Session, SessionKind } from '@app/shared'
import type { Answer, Engine, Extras, Turn } from '../../src/engine/engine.ts'
import { Service, type ServiceParts } from '../../src/service.ts'
import type { Shelf } from '../../src/shelf.ts'
import { openUndo } from '../../src/undo/index.ts'
import { fakeProvider, type Said } from '../connector/fake-provider.ts'
import { CATALOG, LAPTOP } from '../tuning/samples.ts'

export const STRONG = '@deepseek/deepseek-v4-pro', LIGHT = 'm1'
export type Do = string | [tool: string, input: unknown][]
const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
export interface Asked { messages: { role: string; content: string; tool_calls?: unknown[] }[]; tools?: { function: { name: string } }[]; max_tokens?: number }
/** What a stand-in for the light one reads. */
export interface Seen { turns: Turn[]; effort: Effort; extras: Extras; order: string; results: string[] }

/** A strong model at a stand-in for a provider, and a light one in a stand-in for the engine. Both do what a test tells them. */
export async function world(more: Partial<ServiceParts> = {}, other: Partial<InstalledModel> = {}) {
  const base = mkdtempSync(join(tmpdir(), 'mix-')), folder = join(base, 'app'), project = join(base, 'project')
  mkdirSync(folder); mkdirSync(project)
  const w = {
    base, folder, project,
    strong: (_: Asked, _n: number): Do | Said => 'STRONG SAYS HI',
    light: async (_: Seen, _signal: AbortSignal): Promise<Do> => 'DONE\nThe light one did it.',
    usage: { prompt_tokens: 1_000, completion_tokens: 100 }, lightSeen: [] as Seen[],
  }
  const sse = (d: Do): Said => ({ sse: typeof d === 'string' ? [{ choices: [{ delta: { content: d }, finish_reason: 'stop' }], usage: w.usage }] : [{ choices: [{ delta: { tool_calls: d.map(([name, input], index) => ({ index, id: `c${index}`, function: { name, arguments: typeof input === 'string' ? input : JSON.stringify(input) } })) }, finish_reason: 'tool_calls' }], usage: w.usage }] })
  const provider = await fakeProvider({
    '/models': () => ({ json: { data: [{ id: 'deepseek-v4-pro' }, { id: 'deepseek-flash' }] } }), '/user/balance': () => ({ json: { is_available: true, balance_infos: [] } }),
    '/chat/completions': (body, n) => { const d = w.strong(body as Asked, n); return typeof d === 'string' || Array.isArray(d) ? sse(d) : d },
  })
  const status: EngineStatus = { state: 'ready', modelId: LIGHT, contextTokens: 32_768, backend: null, fit: null }
  const size = (turns: Turn[]): number => Math.ceil(turns.reduce((n, t) => n + t.content.length + JSON.stringify(t.tool_calls ?? '').length, 0) / 3)
  const engine = {
    status, onChange: () => {}, overload: () => false, pid: null, heat: null, ram: () => 0, serves: () => true, stop: async () => {}, count: async (turns: Turn[]) => size(turns),
    chat: async (turns: Turn[], effort: Effort, onDelta: (d: { text?: string }) => void, signal: AbortSignal, extras: Extras = {}): Promise<Answer> => {
      const last = turns.findLastIndex((t) => t.role === 'user'), seen: Seen = { turns: structuredClone(turns), effort, extras, order: turns.find((t) => t.role === 'user')?.content ?? '', results: turns.slice(last).filter((t) => t.role === 'tool').map((t) => t.content) }
      w.lightSeen.push(seen)
      const d = await w.light(seen, signal), stats: AnswerStats = { readTokens: size(turns), cachedTokens: 0, writtenTokens: 50, readPerSecond: 1_000, writePerSecond: 50, seconds: 0.1 }
      if (typeof d === 'string') { onDelta({ text: d }); return { text: d, thinking: '', calls: [], cut: false, stats } }
      return { text: '', thinking: '', cut: false, stats, calls: d.map(([tool, input], i) => ({ id: `x${i}`, tool, input: typeof input === 'string' ? input : JSON.stringify(input) })) }
    },
  }
  const model: InstalledModel = { id: LIGHT, specId: 'dense-4b', name: 'Small', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' }], bytes: 1, facts, downloaded: false, addedAt: '' }
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => [model, { ...model, id: 'm2', name: 'Other', ...other }], addModels: async () => [], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null, engines: () => [], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  const open = async (): Promise<Service> => { const s = new Service({ folder, version: '0', shelf, engine: engine as unknown as Engine, readHardware: async () => LAPTOP, undo: await openUndo(join(folder, 'undo')), addresses: { deepseek: provider.origin }, ...more }); await s.ready; return s }
  let service = await open()
  await service.handlers['connections.add']({ kind: 'deepseek', key: 'test-key-1234567890' })
  return Object.assign(w, {
    provider, service,
    async restart(this: { service: Service }, between = (): void => {}): Promise<void> { await service.close(); between(); this.service = service = await open() },
    /** Everything that reached the provider, as text. */
    sent: (): string => provider.asked.map((a) => JSON.stringify(a.body)).join('\n'),
    asks: (): Asked[] => provider.chats('/chat/completions') as unknown as Asked[],
    session: async (kind: SessionKind = 'chat', pair: Partial<PairInput> | null = {}, inFolder = kind === 'work'): Promise<Session> => {
      const s = await service.handlers['sessions.create']({ kind, modelId: STRONG, ...(inFolder ? { folder: project } : {}) })
      // A new session begins with the pair of the last one. Here each begins without.
      if (s.pair) await service.handlers['sessions.update']({ id: s.id, pair: null })
      return service.handlers['sessions.update']({ id: s.id, permission: 'free-in-folder', web: false, ...(pair ? { pair: { light: LIGHT, ...pair } } : {}) })
    },
    attach: async (sessionId: string, name: string, text: string): Promise<ChatFile> => {
      const data = Buffer.from(text), { id, file } = await service.handlers['files.begin']({ sessionId, name, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') })
      if (file) return file
      await service.handlers['files.piece']({ id, at: 0, data: data.toString('base64') }); return service.handlers['files.end']({ id })
    },
    file: (name: string, text: string): void => writeFileSync(join(project, name), text),
    until: async (ok: () => boolean): Promise<void> => { /* A slow computer needs a while until a real browser stands. */ const end = Date.now() + 30_000; while (Date.now() < end) { if (ok()) return; await new Promise((r) => setTimeout(r, 10)) } throw new Error('It took too long.') },
    idle(id: string): Promise<void> { return this.until(() => service.sessions.get(id).state === 'idle' && !service.chat.working(id)) },
    last: (id: string): Message => service.sessions.messages(id).at(-1)!,
    async say(id: string, text: string, to?: 'strong' | 'light'): Promise<Message> { await service.handlers['chat.send']({ sessionId: id, text, ...(to ? { to } : {}) }); await this.idle(id); return this.last(id) },
    close: async (): Promise<void> => { try { await service.close() } finally { await provider.close() }; rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) },
  })
}
export type World = Awaited<ReturnType<typeof world>>
/** One round of work for the light one. */
export const give = (...pieces: unknown[]): Do => [['give_work', { pieces }]]
/** The results of the strong one's own tool, so far in this answer. */
export const reports = (b: Asked): string[] => b.messages.slice(b.messages.findLastIndex((m) => m.role === 'user')).filter((m) => m.role === 'tool').map((m) => m.content)
