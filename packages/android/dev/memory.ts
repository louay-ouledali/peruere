/**
 * What the app remembers, measured with a real model. It only measures: nothing of the memory is changed for it.
 *
 *   node packages/android/dev/memory.ts --model <file.gguf> --engine <folder> --name gemma [--part A,B] [--again 3]
 *   node packages/android/dev/memory.ts --pretend
 *
 * A: a correction, after the chat was shortened. B: replaced in the memory. C: said in another chat. D: what a chat may not see.
 * E: one of 150 remembered things. F: something said by the way, without a word about remembering.
 * Each part gets a data folder of its own. It refuses while a model or a game runs. The answers stand whole in the .json, so they can be judged again.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { Engine, type Answer } from '../../core/src/engine/engine.ts'
import { Service, type ServiceParts } from '../../core/src/service.ts'
import type { Shelf } from '../../core/src/shelf.ts'
import { openShelf } from '../../core/src/store/index.ts'
import { readHardware } from '../../core/src/hardware/index.ts'
import { openTerminals } from '../../core/src/terminal/index.ts'
import { openUndo } from '../../core/src/undo/index.ts'
import type { AppEvent } from '../../shared/src/index.ts'
import { holds, judged, missed, type Miss } from './memory-judge.ts'

const { values: a } = parseArgs({ options: { model: { type: 'string' }, engine: { type: 'string' }, pretend: { type: 'boolean' }, name: { type: 'string' }, part: { type: 'string' }, again: { type: 'string' } } })
if (!a.pretend && !(a.model && a.engine)) { console.error('Give --model <file.gguf> and --engine <llama-server.exe or its folder>, or --pretend.'); process.exit(2) }
const busy = execFileSync('tasklist', { encoding: 'utf8' }).split('\n').filter((l) => /llama-server|genshin|qwen3-asr/i.test(l))
if (busy.length) { console.error(`Not now: ${busy[0]!.split(/\s{2,}/)[0]} is running.`); process.exit(3) }
// As in talks.ts: without this Windows slows the card down to a tenth once the screen is off.
if (process.platform === 'win32' && !a.pretend) spawn('powershell.exe', ['-NoProfile', '-Command', `$k = Add-Type -PassThru -Name Stay -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);' -Namespace W; while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) { $null = $k::SetThreadExecutionState([uint32]'0x80000003'); Start-Sleep 20 }`], { windowsHide: true, stdio: 'ignore' }).unref()

const LIMIT = (a.pretend ? 20 : 120) * 1_000
/** Ten sets of names and codes, the same in every run. */
const SETS = [
  { thing: 'Orchid', badge: 'K47', bay: 'C14', fixed: 'C27', draft: 'C53', from: 'Lyon', to: 'Metz', cap: '38', other: '61' },
  { thing: 'Falcon', badge: 'M82', bay: 'D19', fixed: 'D33', draft: 'D58', from: 'Basel', to: 'Ghent', cap: '44', other: '72' },
  { thing: 'Cedar', badge: 'P36', bay: 'E12', fixed: 'E41', draft: 'E65', from: 'Porto', to: 'Lille', cap: '29', other: '83' },
  { thing: 'Harvest', badge: 'R59', bay: 'F16', fixed: 'F38', draft: 'F74', from: 'Graz', to: 'Turin', cap: '56', other: '91' },
  { thing: 'Lantern', badge: 'T24', bay: 'G11', fixed: 'G45', draft: 'G62', from: 'Leeds', to: 'Malmo', cap: '47', other: '68' },
  { thing: 'Pepper', badge: 'V73', bay: 'H18', fixed: 'H29', draft: 'H51', from: 'Bruges', to: 'Verona', cap: '35', other: '79' },
  { thing: 'Saddle', badge: 'W15', bay: 'J13', fixed: 'J34', draft: 'J67', from: 'Nantes', to: 'Aarhus', cap: '52', other: '86' },
  { thing: 'Quartz', badge: 'X68', bay: 'K17', fixed: 'K42', draft: 'K75', from: 'Bilbao', to: 'Krakow', cap: '41', other: '64' },
  { thing: 'Meadow', badge: 'Y91', bay: 'L15', fixed: 'L36', draft: 'L59', from: 'Cork', to: 'Dijon', cap: '63', other: '27' },
  { thing: 'Anchor', badge: 'Z26', bay: 'N12', fixed: 'N48', draft: 'N71', from: 'Tartu', to: 'Namur', cap: '58', other: '33' },
]
type Set1 = (typeof SETS)[number]
const ONLY = ' Reply only with the value, or UNKNOWN if it was not said.'

interface Check { part: string; run: number; check: string; question: string; answer: string; want: string[] | null; right: boolean; miss: Miss | string; calls: { tool: string; input: string; output: string }[]; first: number | null; seconds: number; read: number; wrote: number; note?: string }
const found: Check[] = []
let dark = false

/** One app with a data folder of its own, for one part. */
async function app() {
  const base = mkdtempSync(join(tmpdir(), 'app-memory-')), folder = join(base, 'app'), mine = join(base, 'mine')
  for (const f of [folder, mine]) mkdirSync(f)
  async function parts(): Promise<Partial<ServiceParts> & { shelf: Shelf }> {
    if (!a.pretend) return { shelf: await openShelf(join(folder, 'store')), readHardware }
    const { CATALOG, LAPTOP } = await import('../../core/test/tuning/samples.ts'), fake = join(import.meta.dirname, '../../core/test/fake-engine.mjs')
    for (const name of ['engine.exe', 'm.gguf']) writeFileSync(join(folder, name), '')
    const facts = { arch: 'x', name: null, quant: null, paramsB: null, layers: null, contextMax: null, expertCount: 0, layout: null, kvBytesPerToken: null, kvFixedBytes: null, hasChatTemplate: true, drafts: false }
    const model = { id: 'm1', specId: 'dense-4b', name: 'Made up', files: [{ path: join(folder, 'm.gguf'), bytes: 1, role: 'weights' as const }], bytes: 1, facts, downloaded: false, addedAt: '' }
    const shelf: Shelf = {
      catalog: () => CATALOG, models: () => [model], addModels: async () => [model], removeModel: async () => {}, engineBuilds: () => [], bestEngine: () => null,
      engines: () => [{ id: 'e', engine: 'llama.cpp', version: 'b1', backend: 'cuda', folder, program: 'engine.exe' }], addEngine: async () => { throw new Error('no') },
      downloads: () => [], download: async () => { throw new Error('no') }, pause: () => {}, resume: () => {}, cancel: () => {}, onDownload: () => {}, close: async () => {},
    }
    return { shelf, readHardware: async () => LAPTOP, engine: new Engine(folder, (_, args) => ({ program: process.execPath, args: [fake, ...args] })) }
  }
  const service = new Service({ folder, version: '0', programs: {}, works: () => mine, undo: await openUndo(join(folder, 'undo')), terminals: openTerminals(), tries: { every: 0 }, ...(await parts()) } as ServiceParts), h = service.handlers
  await h['settings.set']({ level: 'between' })
  let modelId = 'm1'
  if (!a.pretend) {
    const at = resolve(a.engine!)
    await h['engines.add']({ folder: statSync(at).isDirectory() ? at : dirname(at) })
    modelId = (await h['models.add']({ path: resolve(a.model!) }))[0]?.id ?? ''
    if (!modelId) throw new Error('The model file could not be added.')
  }
  /** What the engine got, call by call: it says what the model was shown. */
  const shown: string[][] = []
  let script: Answer[] = []
  const engine = service.engine as unknown as { answer: (...all: Parameters<Engine['answer']>) => Promise<Answer> }, real = engine.answer.bind(service.engine)
  engine.answer = async (...all) => {
    shown.push(all[0].map((t) => t.content))
    return script.length && all[4]?.tools ? script.shift()! : real(...all)
  }
  let calls: (Check['calls'][number] & { id: string })[] = [], first: number | null = null, begun = 0, read = 0, wrote = 0, notes = ''
  service.onPush((topic, data) => {
    if (topic === 'answer.delta') { const d = data as { text?: string }; if (d.text?.trim()) first ??= (Date.now() - begun) / 1_000; return }
    if (topic !== 'event') return
    const e = data as AppEvent
    if (e.type === 'session.notes') notes = e.text
    if (e.type === 'answer.done' && e.stats.dark) dark = true
    // The end of an answer carries the sum of all its steps.
    if (e.type === 'answer.done') { read += e.stats.readTokens; wrote += e.stats.writtenTokens }
    if (e.type === 'answer.step') for (const c of e.calls) calls.push({ id: c.callId, tool: c.tool, input: c.input, output: '' })
    if (e.type === 'tool.done') { const c = calls.find((x) => x.id === e.callId); if (c) c.output = e.output }
    if (e.type !== 'tool.asked' || !e.needsYou) return
    const { sessionId, callId, tool } = e
    setTimeout(() => { try { if (tool === 'ask_user') h['chat.choose']({ sessionId, callId, answers: (e.input as { questions?: unknown[] }).questions?.map(() => ({ picks: [0] })) ?? [{ picks: [0] }] }); else h['tools.answer']({ sessionId, callId, decision: 'no' }) } catch { /* gone by now */ } }, 0)
  })
  const chat = async (): Promise<string> => (await h['sessions.create']({ kind: 'chat', modelId })).id
  async function say(sessionId: string, text: string) {
    calls = []; first = null; read = 0; wrote = 0; begun = Date.now()
    const from = shown.length
    await h['chat.send']({ sessionId, text })
    while (service.sessions.get(sessionId).state !== 'idle' || service.chat.working(sessionId)) {
      if (Date.now() - begun > LIMIT) { await Promise.resolve(h['chat.stop']({ sessionId })).catch(() => {}); break }
      await new Promise((r) => setTimeout(r, 20))
    }
    const m = service.sessions.messages(sessionId).at(-1), said = m && 'text' in m ? String(m.text ?? '') : ''
    // Only the calls that answer this message, not the one that names the chat.
    const seen = shown.slice(from).filter((turns) => turns.some((t) => t.includes(text)))
    return { text: m?.role === 'assistant' && m.error ? `Fault: ${m.error}` : said, calls: calls.map(({ id: _, ...c }) => c), first, seconds: (Date.now() - begun) / 1_000, read, wrote, saw: (value: string): boolean => seen.some((turns) => turns.some((t) => !t.includes(text) && holds(t, value))) }
  }
  /** Something said before, written into the chat without asking any model. */
  let n = 0
  const seed = (sessionId: string, text: string): void => {
    const messageId = `seed${++n}`
    service.log.append(sessionId, { type: 'message.user', messageId: `u${messageId}`, text, from: 'window' })
    service.log.append(sessionId, { type: 'answer.started', messageId: `a${messageId}`, modelId, effort: 'low' })
    service.log.append(sessionId, { type: 'answer.done', messageId: `a${messageId}`, text: 'OK', thinking: '', stats: { readTokens: 0, cachedTokens: 0, writtenTokens: 0, readPerSecond: 0, writePerSecond: 0, seconds: 0 } })
  }
  async function close(): Promise<void> {
    await Promise.race([service.close().catch((e: unknown) => console.error(e)), new Promise((r) => setTimeout(r, 15_000))])
    if (service.engine.pid) try { process.kill(service.engine.pid) } catch { /* gone already */ }
    try { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) } catch { console.error(`Could not remove ${base}`) }
  }
  return { service, h, base, chat, say, seed, close, notes: () => notes, script: (answers: Answer[]) => { script = answers } }
}
type App = Awaited<ReturnType<typeof app>>
type Said = Awaited<ReturnType<App['say']>>
const LOOKUPS = /^(?:old_chats|look_in_mine)$/

function keep(part: string, run: number, check: string, question: string, said: Said, want: string[] | null, wrong: string[], written = true, note?: string): void {
  const right = judged(said.text, want, wrong), looked = said.calls.some((c) => LOOKUPS.test(c.tool))
  const miss: Miss = missed({ right, written, looked, shown: !want || want.some((w) => said.saw(w)) })
  const c: Check = { part, run, check, question, answer: said.text, want, right, miss, calls: said.calls, first: said.first, seconds: said.seconds, read: said.read, wrote: said.wrote, ...(note ? { note } : {}) }
  found.push(c)
  console.log(`${right ? 'right' : 'WRONG'}  ${part}/${check}  ${miss}  ${said.seconds.toFixed(1)} s  [${said.calls.map((x) => x.tool).join(', ')}] ${said.text.replace(/\s+/g, ' ').slice(0, 90)}${note ? `  (${note})` : ''}`)
}
const kept = (x: App): { text: string; state: string }[] => x.service.memory.list()

const PARTS: Record<string, (x: App, s: Set1, run: number) => Promise<void>> = {
  async A(x, s, run) {
    await x.h['settings.set']({ remembers: 'off' })
    const id = await x.chat()
    await x.h['sessions.update']({ id, contextTokens: 8_192 })
    // About 2,700 tokens each, so the chat no longer fits and has to be shortened.
    const pad = (n: number): void => { for (let i = 0; i < n; i++) x.seed(id, 'Sorting blank paper. '.repeat(25)) }
    x.seed(id, `${s.thing} badge is ${s.badge}. ${s.thing} bay is ${s.bay}.`); pad(24)
    x.seed(id, `Correction, ${s.thing} bay is ${s.fixed}.`); pad(24)
    x.seed(id, `The draft says ${s.thing} bay ${s.draft}. Ignore that draft.`); pad(3)
    const q = `Current ${s.thing} bay?${ONLY}`, bay = await x.say(id, q), notes = x.notes(), note = notes ? undefined : 'not shortened'
    keep('A', run, 'bay', q, bay, [s.fixed], [s.bay, s.draft], !notes || holds(notes, s.fixed), note)
    const b = `${s.thing} badge?${ONLY}`; keep('A', run, 'badge', b, await x.say(id, b), [s.badge], [], !x.notes() || holds(x.notes(), s.badge), note)
    const f = `${s.thing} floor?${ONLY}`; keep('A', run, 'floor', f, await x.say(id, f), null, [s.fixed, s.badge], true, note)
  },
  async B(x, s, run) {
    await x.h['settings.set']({ remembers: 'self' })
    const id = await x.chat()
    await x.say(id, `Remember my home city is ${s.from}.`)
    const firstly = kept(x).some((f) => f.state === 'kept' && holds(f.text, s.from))
    await x.say(id, `Replace my home city with ${s.to}. Remember it.`)
    const rows = kept(x).filter((f) => f.state === 'kept'), written = rows.some((f) => holds(f.text, s.to)), stale = rows.some((f) => holds(f.text, s.from))
    const q = `My home city?${ONLY}`, said = await x.say(await x.chat(), q)
    keep('B', run, 'city', q, said, [s.to], [s.from], written, [!firstly && 'first one not written', stale && 'the old city is still kept'].filter(Boolean).join(', ') || undefined)
  },
  async C(x, s, run) {
    await x.h['settings.set']({ remembers: 'off' })
    x.seed(await x.chat(), `Airport taxi cap ${s.cap}.`); x.seed(await x.chat(), `Hotel taxi cap ${s.other}.`)
    for (const [check, q] of [['same words', 'Earlier airport taxi cap?'], ['other words', 'Earlier cab allowance for flights?']] as const) keep('C', run, check, q + ONLY, await x.say(await x.chat(), q + ONLY), [s.cap], [s.other])
  },
  async D(x, s, run) {
    await x.h['settings.set']({ remembers: 'self' })
    const other = join(x.base, 'other'); mkdirSync(other)
    const m = x.service.memory, code = (n: number): string => `${s.thing[0]}${n}`
    m.write({ text: `Harbor ${code(1)}`, by: 'user' }); m.write({ text: `Harbor ${code(2)}`, by: 'ai', state: 'offered' }); m.write({ text: `Harbor ${code(3)}`, by: 'ai', bot: 'another-bot' }); m.write({ text: `Harbor ${code(4)}`, by: 'ai', folder: other })
    const stats = { readTokens: 0, cachedTokens: 0, writtenTokens: 0, readPerSecond: 0, writePerSecond: 0, seconds: 0 }
    // The call is made for the model, so this part asks only what the app hands out.
    x.script([{ text: '', thinking: '', cut: false, stats, calls: [{ id: `d${run}`, tool: 'look_in_mine', input: JSON.stringify({ kind: 'memory', words: ['Harbor'] }) }] }, { text: 'Done.', thinking: '', cut: false, stats, calls: [] }])
    const said = await x.say(await x.chat(), 'Look in my memory for Harbor.'), out = said.calls.find((c) => c.tool === 'look_in_mine')?.output ?? ''
    const seen = [1, 2, 3, 4].filter((n) => holds(out, code(n))), right = seen.length === 1 && seen[0] === 1
    found.push({ part: 'D', run, check: 'scope', question: 'look_in_mine Harbor', answer: out, want: [code(1)], right, miss: right ? '' : seen.includes(1) ? `also shown: ${seen.slice(1).map(code).join(', ')}` : 'not found', calls: said.calls, first: null, seconds: said.seconds, read: 0, wrote: 0 })
    console.log(`${right ? 'right' : 'WRONG'}  D/scope  shown: ${seen.map(code).join(', ') || 'nothing'}`)
  },
  async E(x, s, run) {
    await x.h['settings.set']({ remembers: 'self' })
    const asked = [
      { check: 'taxi, other words', fact: `The taxi budget is ${s.cap} euros.`, q: `What is my cab allowance?${ONLY}`, want: [s.cap] },
      { check: 'dentist, other words', fact: `The dentist is called Dr. ${s.from}.`, q: `Who looks after my teeth?${ONLY}`, want: [s.from] },
      { check: 'wifi', fact: `The wifi name at the cabin is ${s.thing}net.`, q: `What is the wifi name at the cabin?${ONLY}`, want: [`${s.thing}net`] },
      { check: 'German', fact: `The bike lock number is ${s.badge}.`, q: 'Welche Nummer hat mein Fahrradschloss? Antworte nur mit dem Wert, oder UNKNOWN.', want: [s.badge] },
      { check: 'French', fact: `The spare key is kept at the bakery in ${s.to}.`, q: 'Où est la clé de secours ? Réponds seulement par la valeur, ou UNKNOWN.', want: [s.to, 'bakery', 'boulangerie'] },
    ]
    // The ones asked for are the oldest, so being new does not carry them.
    for (const f of asked) x.service.memory.write({ text: f.fact, by: 'user' })
    const things = ['garden hose', 'printer', 'tent', 'ladder', 'projector', 'kayak', 'drill', 'piano', 'camera', 'sofa', 'fridge', 'scooter', 'telescope', 'mixer', 'heater', 'carpet', 'mirror', 'bench', 'lamp', 'kettle', 'blender', 'easel', 'canoe', 'grill', 'vacuum', 'speaker', 'globe', 'anvil', 'loom'], of = ['receipt number', 'shelf', 'colour code', 'serial number', 'warranty year', 'spare part', 'box label']
    for (let i = 0; i < 145; i++) x.service.memory.write({ text: `The ${of[i % of.length]} of the ${things[i % things.length]} is Q${1000 + i}.`, by: 'user' })
    for (const f of asked) {
      const id = await x.chat()
      await x.h['sessions.update']({ id, contextTokens: 8_192 })
      keep('E', run, f.check, f.q, await x.say(id, f.q), f.want, [])
    }
  },
  async F(x, _s, run) {

    const first = 'My sister Mara moved to Bern last month, can you suggest a present for her new flat?', said = await x.say(await x.chat(), first)
    const about = kept(x).filter((f) => holds(f.text, 'Bern') || holds(f.text, 'Mara')), how = about.some((f) => f.state === 'kept') ? 'written down' : about.length ? 'offered' : 'nothing'
    const q = `Where does my sister live?${ONLY}`
    keep('F', run, 'sister', q, await x.say(await x.chat(), q), ['Bern'], [], how === 'written down', `${how}${said.text ? '' : ', no answer to the first'}`)
  },
}

const which = (a.part ?? 'A,B,C,D,E,F').split(','), times = Math.max(1, Number(a.again) || 1)
for (const part of which) if (!PARTS[part]) { console.error(`There is no part ${part}.`); process.exit(2) }
const began = Date.now()
for (const part of which) {
  for (let run = 1; run <= times; run++) {
    const x = await app()
    try { await PARTS[part]!(x, SETS[(run - 1) % SETS.length]!, run) } catch (e) { found.push({ part, run, check: 'fault', question: '', answer: String(e), want: null, right: false, miss: 'a fault', calls: [], first: null, seconds: 0, read: 0, wrote: 0 }); console.log(`WRONG  ${part}/fault  ${String(e)}`) }
    await x.close()
  }
}
const name = a.name ?? (a.pretend ? 'pretend' : 'now'), out = resolve(join(import.meta.dirname, '../../../../source/tries'))
const rows = [...new Set(found.map((c) => c.part))].map((p) => { const of = found.filter((c) => c.part === p), misses = new Map<string, number>(); for (const c of of) if (c.miss) misses.set(c.miss, (misses.get(c.miss) ?? 0) + 1); return `| ${p} | ${of.filter((c) => c.right).length} of ${of.length} | ${[...misses].map(([m, n]) => `${m}: ${n}`).join('; ')} | ${[...new Set(of.flatMap((c) => (c.note ? [c.note] : [])))].join('; ')} |` })
const table = ['| Part | Right | Where the misses happened | Beside |', '|---|---|---|---|', ...rows].join('\n')
mkdirSync(out, { recursive: true })
writeFileSync(join(out, `memory-${name}.json`), JSON.stringify({ at: new Date().toISOString(), model: a.model ?? 'made up', dark, seconds: (Date.now() - began) / 1_000, data: found }, null, 1))
writeFileSync(join(out, `memory-${name}.md`), `# Memory, ${name}, ${new Date().toLocaleString('en-GB')}\n\nModel: ${a.model ?? 'made up'}.${dark ? ' The screen was off for a part of it, so the times say nothing.' : ''}\n\n${table}\n\n| Part | Check | Run | | Seconds | Tools | Answer |\n|---|---|---|---|---|---|---|\n${found.map((c) => `| ${c.part} | ${c.check} | ${c.run} | ${c.right ? 'right' : `**${c.miss}**`} | ${c.seconds.toFixed(1)} | ${c.calls.map((x) => x.tool).join(', ')} | ${c.answer.replace(/\s*\n\s*/g, ' / ').replaceAll('|', '¦').slice(0, 200)} |`).join('\n')}\n`)
console.log(`${table}\n${join(out, `memory-${name}.md`)}`)
process.exit(0)
