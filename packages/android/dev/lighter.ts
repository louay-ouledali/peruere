/**
 * How much a real model reads for each message of one chat, and how long the first word takes. It walks through what made whole chats be read anew on 30 December:
 * talking and typing in turn, a tool of the app, shortening the memory, another chat in between. It only measures.
 *
 *   node packages/android/dev/lighter.ts --model <file.gguf> --engine <folder> --name gemma
 *   node packages/android/dev/lighter.ts --pretend
 *
 * About three minutes with a 12B model. It has a data folder of its own that goes away again, and refuses while a model or a game runs.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { Engine, type Answer } from '../../core/src/engine/engine.ts'
import { readHardware } from '../../core/src/hardware/index.ts'
import { Service, type ServiceParts } from '../../core/src/service.ts'
import type { Shelf } from '../../core/src/shelf.ts'
import { openShelf } from '../../core/src/store/index.ts'
import { openUndo } from '../../core/src/undo/index.ts'

const { values: a } = parseArgs({ options: { model: { type: 'string' }, engine: { type: 'string' }, pretend: { type: 'boolean' }, name: { type: 'string' } } })
if (!a.pretend && !(a.model && a.engine)) { console.error('Give --model <file.gguf> and --engine <llama-server.exe or its folder>, or --pretend.'); process.exit(2) }
const busy = execFileSync('tasklist', { encoding: 'utf8' }).split('\n').filter((l) => /llama-server|genshin|qwen3-asr/i.test(l))
if (busy.length) { console.error(`Not now: ${busy[0]!.split(/\s{2,}/)[0]} is running.`); process.exit(3) }

const base = mkdtempSync(join(tmpdir(), 'app-lighter-')), folder = join(base, 'app'), LIMIT = 120_000
mkdirSync(folder)
async function pretended(): Promise<Partial<ServiceParts> & { shelf: Shelf }> {
  const { CATALOG, LAPTOP } = await import('../../core/test/tuning/samples.ts'), fake = join(import.meta.dirname, '../../core/test/fake-engine.mjs')
  for (const name of ['engine.exe', 'm.gguf']) writeFileSync(join(folder, name), '')
  const facts = { arch: 'x', name: null, quant: null, paramsB: 12, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
  const model = { id: 'm1', specId: 'dense-4b', name: 'Made up', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' as const }], bytes: 1, facts, downloaded: false, addedAt: '' }
  const shelf: Shelf = {
    catalog: () => CATALOG, models: () => [model], addModels: async () => [model], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null,
    engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'b1', backend: 'cuda', folder, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
    downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
  }
  return { shelf, readHardware: async () => LAPTOP, engine: new Engine(folder, (_, args) => ({ program: process.execPath, args: [fake, ...args] })) }
}
const service = new Service({ folder, version: '0', programs: {}, works: () => base, undo: await openUndo(join(folder, 'undo')), tries: { every: 0 }, ...(a.pretend ? await pretended() : { shelf: await openShelf(join(folder, 'store')), readHardware }) } as ServiceParts), h = service.handlers
await h['settings.set']({ level: 'between' })
let modelId = 'm1'
if (!a.pretend) {
  const at = resolve(a.engine!)
  await h['engines.add']({ folder: statSync(at).isDirectory() ? at : dirname(at) })
  modelId = (await h['models.add']({ path: resolve(a.model!) }))[0]?.id ?? ''
  if (!modelId) throw new Error('The model file could not be added.')
}

interface Row { what: string; steps: { read: number; kept: number; wrote: number }[]; tools: string[]; first: number | null; seconds: number; answer: string }
const rows: Row[] = []
let steps: Row['steps'] = [], tools: string[] = [], first = null as number | null, begun = 0
const engine = service.engine as unknown as { answer: (...all: Parameters<Engine['answer']>) => Promise<Answer> }, real = engine.answer.bind(service.engine)
engine.answer = async (...all) => {
  const r = await real(...all)
  steps.push({ read: r.stats.readTokens, kept: r.stats.cachedTokens, wrote: r.stats.writtenTokens }); tools.push(...r.calls.map((c) => c.tool))
  return r
}
service.onPush((topic, data) => { if (topic === 'answer.delta' && (data as { text?: string }).text?.trim()) first ??= (Date.now() - begun) / 1_000 })
async function say(what: string, id: string, text: string, voice = false): Promise<void> {
  steps = []; tools = []; first = null; begun = Date.now()
  if (voice) void service.chat.send(id, text, 'voice', [], undefined, undefined, undefined, true).finished.catch(() => {})
  else await h['chat.send']({ sessionId: id, text })
  while (service.sessions.get(id).state !== 'idle' || service.chat.working(id)) {
    if (Date.now() - begun > LIMIT) { h['chat.stop']({ sessionId: id }); break }
    await new Promise((r) => setTimeout(r, 20))
  }
  const m = service.sessions.messages(id).at(-1), row: Row = { what, steps, tools, first, seconds: (Date.now() - begun) / 1_000, answer: m && 'text' in m ? String(m.text).slice(0, 300) : '' }
  rows.push(row)
  console.log(`${what}: read ${steps.map((s) => s.read).join(' + ') || 0}, kept ${steps.map((s) => s.kept).join(' + ') || 0}, first word ${row.first?.toFixed(1) ?? '-'} s, ${row.seconds.toFixed(1)} s${tools.length ? `, ${tools.join(', ')}` : ''}`)
}
const chat = async (): Promise<string> => { const s = await h['sessions.create']({ kind: 'chat', modelId }); h['side.tell']({ sessionId: s.id, parts: [] }); return s.id }

try {
  const one = await chat()
  await say('1 first message after loading', one, 'Good evening! Who are you?')
  await say('2 typed', one, 'Which is heavier, a litre of oil or a litre of water? Say why in two sentences.')
  await say('3 spoken', one, 'And what about a litre of honey?', true)
  await say('4 spoken again', one, 'Why does honey never go bad?', true)
  await say('5 typed after talking', one, 'Write me a list of five things one can bake with honey.')
  await say('6 a tool of the app', one, 'Which AI models are installed here, and which would be best for coding?')
  await say('7 after that tool', one, 'Thanks. Which of the five things is the easiest?')
  await say('8 warmth, by the app itself', one, 'How hot is my graphics card?')
  await say('9 a model after the app', one, 'Is that too warm for a laptop?')
  await say('10 shorten the memory', one, 'Please shorten your memory of this chat.')
  await say('11 after shortening', one, 'What did I ask you about honey?')
  await say('12 once more', one, 'And what did you say about oil?')
  const two = await chat()
  await say('13 a new chat', two, 'Hello, I need a name for a small tea shop. Give me three.')
  await say('14 back in the first chat', one, 'Let us go on. How long does a honey cake take?')
  await say('15 and in the second', two, 'Take the second one. What could stand on its sign?')
} catch (e) { console.error(`Fault: ${String(e)}`) }
const out = resolve(join(import.meta.dirname, '../../../../source/tries')), name = a.name ?? (a.pretend ? 'pretend' : 'now')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, `lighter-${name}.json`), JSON.stringify({ at: new Date().toISOString(), model: a.model ?? 'made up', rows }, null, 1))
await Promise.race([service.close().catch((e: unknown) => console.error(e)), new Promise((r) => setTimeout(r, 15_000))])
if (service.engine.pid) try { process.kill(service.engine.pid) } catch { /* gone already */ }
try { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) } catch { console.error(`Could not remove ${base}`) }
console.log(join(out, `lighter-${name}.json`))
process.exit(0)
