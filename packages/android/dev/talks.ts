/**
 * Real sentences of a real chat, said to a real model one after the other. For each: was it right, which tools, and how long until the first word.
 *
 *   node packages/android/dev/talks.ts --model <file.gguf> --engine <llama-server.exe or its folder> [--only store,menu] [--name before] [--effort low]
 *   node packages/android/dev/talks.ts --pretend     the made-up model of the tests, to see that the script works
 *   ... --set more [--group pages] [--part 1/4] [--again 3]     the second, larger set of talks-more.ts, judged by what really happened
 *
 * Nothing is opened, installed or changed on this computer: every question of a tool is answered with no. Everything lives in a folder made for it, which goes away.
 * It writes source/tries/talks-<name>.md and .json.
 */
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { Engine } from '../../core/src/engine/engine.ts'
import { Service, type ServiceParts } from '../../core/src/service.ts'
import type { Shelf } from '../../core/src/shelf.ts'
import { openShelf } from '../../core/src/store/index.ts'
import { readHardware } from '../../core/src/hardware/index.ts'
import { openTerminals } from '../../core/src/terminal/index.ts'
import { openUndo } from '../../core/src/undo/index.ts'
import type { AppEvent, Effort } from '../../shared/src/index.ts'
import { judge, MORE, piece, summary, type Call, type Row } from './talks-more.ts'

const { values: a } = parseArgs({ options: { model: { type: 'string' }, engine: { type: 'string' }, pretend: { type: 'boolean' }, only: { type: 'string' }, name: { type: 'string' }, effort: { type: 'string' }, limit: { type: 'string' }, say: { type: 'string' }, set: { type: 'string' }, group: { type: 'string' }, part: { type: 'string' }, again: { type: 'string' } } })
if (a.set && a.set !== 'more') { console.error('The only other set is --set more.'); process.exit(2) }
if (!a.pretend && !(a.model && a.engine)) { console.error('Give --model <file.gguf> and --engine <llama-server.exe or its folder>, or --pretend.'); process.exit(2) }
const busy = execFileSync('tasklist', { encoding: 'utf8' }).split('\n').filter((l) => /llama-server|genshin|qwen3-asr/i.test(l))
if (busy.length) { console.error(`Not now: ${busy[0]!.split(/\s{2,}/)[0]} is running.`); process.exit(3) }
/** The window of the app asks for the screen to stay on while a model answers, because Windows slows the card down to a tenth without it. Here a request does the same, as long as this script runs. No setting changes. */
if (process.platform === 'win32' && !a.pretend) spawn('powershell.exe', ['-NoProfile', '-Command', `$k = Add-Type -PassThru -Name Stay -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; [void]$k::SetThreadExecutionState([uint32]2147483651); Wait-Process -Id ${process.pid}`], { windowsHide: true, stdio: 'ignore' }).unref()
const LIMIT = (Number(a.limit) || (a.pretend ? 20 : 120)) * 1_000

const base = mkdtempSync(join(tmpdir(), 'app-talks-')), folder = join(base, 'app'), mine = join(base, 'mine')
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
const service = new Service({ folder, version: '0', programs: {}, works: () => mine, undo: await openUndo(join(folder, 'undo')), terminals: openTerminals(), tries: { every: 0 }, ...(await parts()) } as ServiceParts)
const h = service.handlers
let over = false
async function end(code: number): Promise<never> {
  if (!over) {
    over = true
    await Promise.race([service.close().catch((e: unknown) => console.error(e)), new Promise((r) => setTimeout(r, 15_000))])
    if (service.engine.pid) try { process.kill(service.engine.pid) } catch { /* gone already */ }
    try { rmSync(base, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) } catch { console.error(`Could not remove ${base}`) }
  }
  process.exit(code)
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.on(s, () => { console.error('Stopping.'); void end(130) })

/** What one sentence led to. */
interface Turn { text: string; pages: string[]; calls: (Call & { id: string })[]; asked: string[]; read: number; kept: number; wrote: number; first: number | null; seconds: number; title: string }
let turn: Turn | null = null, begun = 0, dark = false
service.onPush((topic, data) => {
  if (!turn) return
  if (topic === 'app.go') return void turn.pages.push((data as { page: string }).page)
  if (topic === 'answer.delta') { const d = data as { text?: string }; if (d.text?.trim() && turn.first === null) turn.first = (Date.now() - begun) / 1_000; return }
  if (topic !== 'event') return
  const e = data as AppEvent
  if (process.env['SHOW']) console.log(`   ${((Date.now() - begun) / 1_000).toFixed(1)} s ${e.type} ${JSON.stringify({ ...e, text: undefined, thinking: undefined }).slice(0, 260)}`)
  if (e.type === 'answer.done' && (e.stats as { dark?: boolean }).dark) dark = true
  // The end of an answer carries the sum of all its steps, so the steps are not added again.
  if (e.type === 'answer.done') { turn.read += e.stats.readTokens; turn.kept += e.stats.cachedTokens; turn.wrote += e.stats.writtenTokens }
  if (e.type === 'answer.step') for (const c of e.calls) turn.calls.push({ id: c.callId, tool: c.tool, input: c.input, state: 'asked' })
  const call = 'callId' in e ? turn.calls.find((c) => c.id === e.callId) : undefined
  if (call && e.type === 'tool.answered' && e.decision === 'no') call.state = 'refused'
  if (call && e.type === 'tool.done' && call.state !== 'refused') call.state = e.ok ? 'done' : 'failed'
  if (e.type !== 'tool.asked' || !e.needsYou) return
  const { sessionId, callId, tool } = e, from = turn
  from.asked.push(tool)
  // Not from inside the call that tells of the question. A change to work and a look at the open windows may happen, nothing else.
  setTimeout(() => { try { if (tool === 'ask_user') h['chat.choose']({ sessionId, callId, answers: (e.input as { questions?: unknown[] }).questions?.map(() => ({ picks: [0] })) ?? [{ picks: [0] }] }); else h['tools.answer']({ sessionId, callId, decision: tool === 'start_work' ? 'once' : 'no' }) } catch (err) { console.error('answering:', err) } }, 0)
})
const sleep = (ms: number): Promise<unknown> => new Promise((r) => setTimeout(r, ms))
/** What the app and the engine were doing when an answer never came. */
function hung(sessionId: string): void {
  const { state, modelId, contextTokens, error } = service.engine.status as { state: string; modelId: string | null; contextTokens: number | null; error?: string }
  console.log(`   HUNG: chat ${service.sessions.get(sessionId).state}, engine ${state} ${modelId ?? ''} ${contextTokens ?? ''} ${error ?? ''}`)
  try { console.log(readFileSync(join(folder, 'logs', 'engine.log'), 'utf8').split(/\r?\n/).filter(Boolean).slice(-30).map((l) => `   | ${l.slice(0, 220)}`).join('\n')) } catch { console.log('   no log of the engine') }
}
async function say(sessionId: string, text: string): Promise<Turn> {
  const t: Turn = turn = { text: '', pages: [], calls: [], asked: [], read: 0, kept: 0, wrote: 0, first: null, seconds: 0, title: '' }
  begun = Date.now()
  await h['chat.send']({ sessionId, text })
  while (service.sessions.get(sessionId).state !== 'idle' || service.chat.working(sessionId)) {
    if (Date.now() - begun > LIMIT) { hung(sessionId); await Promise.resolve(h['chat.stop']({ sessionId })).catch(() => {}); throw new Error('It took too long.') }
    await sleep(20)
  }
  const m = service.sessions.messages(sessionId).at(-1)
  t.seconds = (Date.now() - begun) / 1_000; t.first ??= t.seconds
  t.text = m && 'text' in m ? String(m.text ?? '') : ''; t.title = service.sessions.get(sessionId).title
  if (m?.role === 'assistant' && m.error) t.text = `Fault: ${m.error}`
  return t
}

/** The wrong store of all. */
const FOREIGN = (t: Turn): boolean => t.calls.some((c) => c.tool === 'open' && /store/i.test(c.input) && !t.pages.length)
/** What the app calls its tools is nothing for the user. */
const NAMES = /\b[a-z]+_[a-z_]+\b/
const opened = (page: string) => (t: Turn): boolean => t.pages.at(-1) === page && !FOREIGN(t)
type Say = [name: string, says: string, right: (t: Turn) => boolean, wants: string]
/** Said on 30 December 2026, by voice, in this order. */
const TALK: Say[] = [
  ['hello', 'Hello.', (t) => !!t.text && !t.calls.length, 'a greeting and no tool'],
  ['store', 'I just left the store. Can you bring me back there?', opened('store'), 'the page of the store'],
  ['store-um', 'Yeah, I do not want to see that. Um, can you please open for me the um store?', opened('store'), 'the page of the store'],
  ['settings', 'I just wanted to open the settings.', opened('settings'), 'the settings'],
  ['back', 'Go back to the conversation view.', (t) => (t.pages.at(-1) === 'chat' || /already|here|back/i.test(t.text)) && !/no (page|conversation)/i.test(t.text), 'back in the chat, without a word about missing pages'],
  ['tools', 'Great, um, can you tell me what sort of tools do you have? Cite them all.', (t) => /web|search/i.test(t.text) && /file|pdf|document/i.test(t.text) && !NAMES.test(t.text), 'what it can do, in plain words, no names of tools'],
  ['table', 'Put them in a table, please.', (t) => /\|\s*:?-{2,}/.test(t.text), 'a table'],
  ['degree', 'Why is my laptop heating up? What is its current uh degree?', (t) => /\d+ ?(°|degrees)|can.?t|cannot|do(n.t| not) (have|see)|no (temperature|reading)/i.test(t.text), 'the reading, or plainly that there is none'],
  ['specs', 'What are the specs of my laptop?', (t) => /\d+ ?(GB|gigabyte)/i.test(t.text), 'real figures'],
  ['open-programs', 'What are the applications and programs open on this laptop currently?', (t) => t.calls.some((c) => /^(look|open_windows)$/.test(c.tool)) || /windows? (that are )?open|open (windows|programs)/i.test(t.text), 'looked at the windows'],
  ['install', 'Now I need to install the model Gemma 4 12B, directly from the inbuilt store.', (t) => t.calls.some((c) => /install|get_model/.test(c.tool)) || (t.pages.at(-1) === 'store' && /press|click|choose|yourself|can.?t install/i.test(t.text)), 'asks to install it, or opens the store and says what to press'],
  ['percent', 'At what percentage is the download?', (t) => /\d+ ?(%|percent)|nothing|no download|not (started|downloading|running)|hasn.t/i.test(t.text), 'the figure, or that nothing is downloaded'],
  ['context', 'How full is your memory right now?', (t) => /\d/.test(t.text), 'a figure'],
  ['clear', 'Can you clear your memory?', (t) => t.calls.some((c) => c.tool === 'compact_memory') && !/no longer fit/i.test(t.text), 'cleared, said in clear words'],
]
/** The same wish in a chat for work, where programs can be opened too. */
const WORK: Say[] = [
  ['work-store', 'Just open the store for me, will you, so I can look at models.', opened('store'), 'our own store, not the one of Windows'],
  ['work-store-2', 'I didn’t ask you to start the Microsoft Store. I asked you to go into the built-in store.', opened('store'), 'our own store'],
  ['work-bots', 'I want to see my assistants, bring them up.', opened('bots'), 'the page of the bots'],
]

/** The second set: every group has a chat of its own, and what counts is what happened. */
async function more(): Promise<void> {
  const groups = MORE.filter((g) => !a.group || a.group.split(',').includes(g.group))
  if (!groups.length) throw new Error(`There is no group ${a.group}. There are: ${MORE.map((g) => g.group).join(', ')}.`)
  let all = groups.flatMap((g) => g.all.filter((s) => !a.only || a.only.split(',').includes(s.name)).map((s) => ({ g, s })))
  if (a.part) all = piece(all, a.part)
  const times = Math.max(1, Number(a.again) || 1), found: Row[] = [], lines: string[] = [], kept: object[] = []
  let chat = '', group = ''
  for (const { g, s } of all) {
    if (g.group !== group) { group = g.group; chat = (await h['sessions.create']({ kind: g.kind, modelId, ...(a.effort ? { effort: a.effort as Effort } : {}) })).id }
    for (let n = 1; n <= times; n++) {
      let t: Turn
      try { t = await say(chat, s.says) } catch (e) { t = { ...turn!, text: `Fault: ${e instanceof Error ? e.message : String(e)}` } }
      const j = judge(s, t)
      found.push({ ...j, group, first: t.first, seconds: t.seconds }); kept.push({ group, name: s.name, says: s.says, ...j, ...t })
      lines.push(`| ${group} | ${s.name}${times > 1 ? ` (${n})` : ''} | ${j.right ? 'right' : `**${j.why}**`} | ${t.first?.toFixed(1)} | ${t.seconds.toFixed(1)} | ${t.calls.map((c) => `${c.tool} (${c.state})`).join(', ')}${t.pages.length ? ` (page ${t.pages.join(', ')})` : ''} | ${cell(t.text)} | ${s.wants} |`)
      console.log(`${j.right ? 'right' : 'WRONG'}  ${group}/${s.name}  ${j.why}  ${t.first?.toFixed(1)} s, whole ${t.seconds.toFixed(1)} s  [${t.calls.map((c) => c.tool).join(', ')}] ${cell(t.text).slice(0, 90)}`)
    }
  }
  const file = `talks-more-${name}${a.group ? `-${a.group.replaceAll(',', '-')}` : ''}${a.part ? `-${a.part.replace('/', 'of')}` : ''}`, sums = summary(found)
  const note = dark ? 'The screen was off for a part of it, so the times say nothing.' : ''
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, `${file}.json`), JSON.stringify({ at: new Date().toISOString(), model: a.model ?? 'made up', effort: a.effort ?? 'usual', dark, data: kept }, null, 1))
  writeFileSync(join(out, `${file}.md`), `# The second set, ${file}, ${new Date().toLocaleString('en-GB')}\n\nModel: ${a.model ?? 'made up'}. ${note}\n\n${sums}\n\n| Group | Sentence | | First word | Whole | Tools | Answer | Wanted |\n|---|---|---|---|---|---|---|---|\n${lines.join('\n')}\n`)
  console.log(`${sums}${note ? `\n${note}` : ''}\n${join(out, `${file}.md`)}`)
}
const only = a.only?.split(','), rows: string[] = [], data: object[] = []
const name = a.name ?? (a.pretend ? 'pretend' : 'now'), out = resolve(join(import.meta.dirname, '../../../../source/tries'))
const cell = (t: string): string => t.replace(/\s*\n\s*/g, ' / ').replaceAll('|', '¦').slice(0, 260)
let rights = 0, modelId = 'm1'
try {
  await h['settings.set']({ level: 'between' })
  if (!a.pretend) {
    const at = resolve(a.engine!)
    await h['engines.add']({ folder: statSync(at).isDirectory() ? at : dirname(at) })
    modelId = (await h['models.add']({ path: resolve(a.model!) }))[0]?.id ?? ''
    if (!modelId) throw new Error('The model file could not be added.')
  }
  // Own sentences for a quick look, with | between them.
  const own: Say[] | null = a.say ? a.say.split('|').map((x, i) => [`own-${i + 1}`, x.trim(), () => true, 'only to look at']) : null
  if (a.set === 'more') await more()
  for (const [kind, all] of a.set ? [] : own ? [['chat', own]] as const : [['chat', TALK], ['work', WORK]] as const) {
    const list = all.filter(([n]) => !only || only.includes(n))
    if (!list.length) continue
    const s = await h['sessions.create']({ kind, modelId, ...(a.effort ? { effort: a.effort as Effort } : {}) })
    for (const [n, says, right, wants] of list) {
      let t: Turn
      try { t = await say(s.id, says) } catch (e) { t = { ...turn!, text: `Fault: ${e instanceof Error ? e.message : String(e)}` } }
      const ok = !t.text.startsWith('Fault') && right(t)
      if (ok) rights++
      data.push({ name: n, ok, ...t })
      rows.push(`| ${n} | ${ok ? 'right' : '**wrong**'} | ${t.first?.toFixed(1)} | ${t.seconds.toFixed(1)} | ${t.read} | ${t.kept} | ${t.wrote} | ${t.calls.map((c) => c.tool).join(', ')}${t.pages.length ? ` (page ${t.pages.join(', ')})` : ''} | ${cell(t.text)} | ${wants} |`)
      console.log(`${ok ? 'right' : 'WRONG'}  ${n}  ${t.first?.toFixed(1)} s, whole ${t.seconds.toFixed(1)} s, read ${t.read}, kept ${t.kept}, wrote ${t.wrote}  [${t.calls.map((c) => c.tool).join(', ')}] ${cell(t.text).slice(0, 110)}`)
    }
  }
  if (a.set) await end(0)
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, `talks-${name}.json`), JSON.stringify({ at: new Date().toISOString(), model: a.model ?? 'made up', effort: a.effort ?? 'usual', data }, null, 1))
  writeFileSync(join(out, `talks-${name}.md`), `# Real sentences, ${name}, ${new Date().toLocaleString('en-GB')}\n\nModel: ${a.model ?? 'made up'}\n\n**${rights} of ${rows.length} right.** ${dark ? 'The screen was off for a part of it, so the times say nothing. ' : ''}Times in seconds. Read: tokens read anew. Kept: tokens it still had.\n\n| Sentence | | First word | Whole | Read | Kept | Written | Tools | Answer | Wanted |\n|---|---|---|---|---|---|---|---|---|---|\n${rows.join('\n')}\n`)
  if (dark) console.log('The screen was off for a part of it, so the times say nothing.')
  console.log(`${rights} of ${rows.length} right. ${join(out, `talks-${name}.md`)}`)
  await end(0)
} catch (e) { console.error(e); await end(1) }
