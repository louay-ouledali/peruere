/**
 * Only the first decision of a model: does it take the right tool, or rightly none? Straight to the engine, without the app around it, and
 * nothing is carried out. Each sentence stands alone. So many ways of showing the tools can be compared in the time one long run takes.
 *
 *   node packages/android/dev/choose.ts --model <file.gguf> --engine <its folder> --name gemma [--shapes today,places] [--group pages] [--think low|128] [--set fresh|live]
 *   node packages/android/dev/choose.ts --sizes      how much each shape puts in front, no model
 *
 * It writes source/tries/choose-<name>.md and .json.
 */
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { freshOf, judgeFirst, SHAPES, type Fresh, type FirstJudged } from './shapes.ts'
import { MORE } from './talks-more.ts'

const { values: a } = parseArgs({ options: { model: { type: 'string' }, engine: { type: 'string' }, name: { type: 'string' }, shapes: { type: 'string' }, group: { type: 'string' }, think: { type: 'string' }, sizes: { type: 'boolean' }, port: { type: 'string' }, set: { type: 'string' }, most: { type: 'string' }, budget: { type: 'string' }, draft: { type: 'string' } } })
const names = a.shapes?.split(',') ?? Object.keys(SHAPES), unknown = names.filter((n) => !SHAPES[n])
if (unknown.length) { console.error(`There is no shape ${unknown.join(', ')}. There are: ${Object.keys(SHAPES).join(', ')}.`); process.exit(2) }
if (a.sizes) {
  for (const n of names) { const s = SHAPES[n]!(); console.log(`${n.padEnd(16)} ${String(s.tools.length).padStart(3)} tools, about ${Math.round(s.system.length / 3.6)} tokens of words and ${Math.round(s.tools.reduce((k, t) => k + JSON.stringify(t).length, 0) / 3.2)} of tools`) }
  process.exit(0)
}
if (!a.model || !a.engine) { console.error('Give --model <file.gguf> and --engine <its folder>.'); process.exit(2) }
const busy = execFileSync('tasklist', { encoding: 'utf8' }).split('\n').filter((l) => /llama-server|genshin|qwen3-asr/i.test(l))
if (busy.length) { console.error(`Not now: ${busy[0]!.split(/\s{2,}/)[0]} is running.`); process.exit(3) }
// The screen stays on while this runs, because Windows slows the card down to a tenth without it. No setting changes.
const stay = spawn('powershell.exe', ['-NoProfile', '-Command', `$k = Add-Type -PassThru -Name Stay -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'; [void]$k::SetThreadExecutionState([uint32]2147483651); Wait-Process -Id ${process.pid}`], { stdio: 'ignore', windowsHide: true })

const at = resolve(a.engine), program = statSync(at).isDirectory() ? join(at, 'llama-server.exe') : at, port = Number(a.port) || 18_433, key = randomBytes(16).toString('hex')
// The engine fits the layers to the card by itself. A small model that guesses ahead only matters for one that always thinks (--draft <gguf>).
const engine = spawn(program, ['-m', resolve(a.model), '-c', '16384', '-np', '1', '--jinja', '--host', '127.0.0.1', '--port', String(port), '--no-webui', '--offline', '-fa', 'on', '-ctk', 'q8_0', '-ctv', 'q8_0', '-b', '1024', '-ub', '512', ...(a.draft ? ['-md', resolve(a.draft), '--spec-type', 'draft-dflash2', '--spec-draft-n-max', '4', '-ngld', '99'] : [])], { cwd: dirname(program), stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, env: { ...process.env, LLAMA_API_KEY: key } })
let log = '', gone = false
engine.stderr.on('data', (d: Buffer) => { log = (log + d.toString()).slice(-6_000) })
engine.on('exit', () => { gone = true })
function end(code: number): never { try { engine.kill() } catch { /* gone */ } try { stay.kill() } catch { /* gone */ } process.exit(code) }
for (const s of ['SIGINT', 'SIGTERM', 'SIGBREAK'] as const) process.on(s, () => end(130))
const headers = { 'content-type': 'application/json', authorization: `Bearer ${key}` }, url = `http://127.0.0.1:${port}`
for (let n = 0; ; n++) {
  if (gone || n > 240) { console.error(`The engine did not start.\n${log.split('\n').slice(-12).join('\n')}`); end(1) }
  if (await fetch(`${url}/health`, { headers, signal: AbortSignal.timeout(2_000) }).then((r) => r.ok, () => false)) break
  await new Promise((r) => setTimeout(r, 250))
}

interface Answer { choices: { finish_reason?: string; message: { content?: string | null; tool_calls?: { function: { name: string; arguments: string } }[] } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; timings?: { cache_n?: number; prompt_n?: number } }
const thinking = /^\d+$/.test(a.think ?? '') ? { chat_template_kwargs: { enable_thinking: true }, thinking_budget_tokens: Number(a.think), reasoning_budget_message: '\nI have enough to act now.\n' }
  : a.think ? { reasoning_effort: a.think, thinking_budget_tokens: Number(a.budget) || 400, reasoning_budget_message: '\nI have enough to act now.\n' } : { chat_template_kwargs: { enable_thinking: false } }
const lists: Record<string, string> = { fresh: 'fresh.json', live: 'fresh-live.json' }, list = a.set && lists[a.set]
const whole = list ? freshOf(JSON.parse(readFileSync(join(import.meta.dirname, list), 'utf8')) as Fresh[]) : MORE.flatMap((g) => g.all.map((s) => ({ group: g.group, s })))
const all = whole.filter((x) => !a.group || a.group.split(',').includes(x.group)), groups = [...new Set(all.map((x) => x.group))], data: object[] = [], table: string[] = [], misses: string[] = []
// Answers that ended at the limit say nothing about the model. Muse without room to think lost 157 of 354 that way.
let cuts = 0, failed = false
const middle = (v: number[]): number => [...v].sort((x, y) => x - y)[Math.floor(v.length / 2)] ?? 0
try {
  for (const n of names) {
    const shape = SHAPES[n]!(), found: (FirstJudged & { group: string; seconds: number; front: number })[] = []
    for (const { group, s } of all) {
      const began = Date.now()
      if (shape.lead) {
        let front = 0, got: Awaited<ReturnType<NonNullable<typeof shape.lead>>> = null, fault = ''
        try { got = await shape.lead(s.says, async (system, says, { max, ...form }) => {
          const r = await fetch(`${url}/v1/chat/completions`, { method: 'POST', headers, signal: AbortSignal.timeout(60_000), body: JSON.stringify({ messages: [{ role: 'system', content: system }, { role: 'user', content: says }], ...form, temperature: 0, seed: 1, max_tokens: max, cache_prompt: true, chat_template_kwargs: { enable_thinking: false } }) }), b = await r.json() as Answer & { error?: { message?: string } }
          if (!r.ok) throw new Error(b.error?.message ?? String(r.status))
          front = Math.max(front, b.usage?.prompt_tokens ?? 0)
          return b.choices[0]?.message.content ?? ''
        }) } catch (e) { fault = e instanceof Error ? e.message.slice(0, 80) : String(e) }
        const j = fault ? { tool: false, input: false, why: `fault: ${fault}` } : judgeFirst(s, got, 'answered'), seconds = (Date.now() - began) / 1_000
        found.push({ ...j, group, seconds, front }); data.push({ shape: n, group, name: s.name, says: s.says, ...j, seconds, call: got })
        if (!j.input) misses.push(`| ${n} | ${group}/${s.name} | ${s.says.replaceAll('|', '¦')} | ${j.why.replaceAll('|', '¦')} |`)
        continue
      }
      const messages: object[] = [{ role: 'system', content: shape.system }, { role: 'user', content: s.says }], send = () => fetch(`${url}/v1/chat/completions`, { method: 'POST', headers, signal: AbortSignal.timeout(60_000), body: JSON.stringify({ messages, ...(shape.tools.length ? { tools: shape.tools } : {}), temperature: 0, seed: 1, max_tokens: Number(a.most) || (a.think ? 700 : 200), cache_prompt: true, ...thinking }) })
      let r = await send(), body = await r.json() as Answer & { error?: { message?: string } }
      const early = body.choices?.[0]?.message.tool_calls?.[0], told = early && shape.again?.(early.function)
      if (told) { messages.push({ role: 'assistant', content: '', tool_calls: [{ id: 'c1', type: 'function', function: early.function }] }, { role: 'tool', tool_call_id: 'c1', content: told }); r = await send(); body = await r.json() as typeof body }
      const seconds = (Date.now() - began) / 1_000, m = body.choices?.[0]?.message
      const text = m?.content ?? '', call = m?.tool_calls?.[0]?.function ?? null
      // A call the engine could not read is a miss of the model, not of this run.
      const j = r.ok ? judgeFirst(s, shape.read(text, call), call ? call.name : text) : { tool: false, input: false, why: `fault: ${body.error?.message?.slice(0, 80) ?? r.status}` }
      found.push({ ...j, group, seconds, front: body.usage?.prompt_tokens ?? 0 })
      const cut = body.choices?.[0]?.finish_reason === 'length'; if (cut) cuts++
      data.push({ shape: n, group, name: s.name, says: s.says, ...j, seconds, ...(cut ? { cut } : {}), wrote: body.usage?.completion_tokens, call, text: text.slice(0, 400), read: body.timings?.prompt_n, kept: body.timings?.cache_n })
      if (!j.input) misses.push(`| ${n} | ${group}/${s.name} | ${s.says.replaceAll('|', '¦')} | ${j.why.replaceAll('|', '¦')} |`)
    }
    const of = (g: string): string => { const f = found.filter((x) => x.group === g); return f.length ? `${f.filter((x) => x.input).length}/${f.length}` : '' }
    const line = `| ${n} | ${found.filter((x) => x.tool).length} | **${found.filter((x) => x.input).length}** of ${found.length} | ${middle(found.map((x) => x.seconds)).toFixed(2)} | ${middle(found.map((x) => x.front))} | ${groups.map(of).join(' | ')} |`
    table.push(line); console.log(line)
  }
} catch (e) { failed = true; console.error(e instanceof Error ? e.message : e, `\n${log.split('\n').slice(-8).join('\n')}`) }
const out = resolve(join(import.meta.dirname, '../../../../source/tries')), file = join(out, `choose-${a.name ?? 'now'}`)
if (existsSync(dirname(out))) mkdirSync(out, { recursive: true })
if (cuts) console.log(`CUT OFF at the limit: ${cuts} of ${data.length}. ${cuts > data.length / 20 ? 'These figures do not count.' : ''}`)
writeFileSync(`${file}.json`, JSON.stringify({ at: new Date().toISOString(), model: a.model, think: a.think ?? 'off', data }, null, 1))
writeFileSync(`${file}.md`, `# The first decision, ${a.name ?? 'now'}, ${new Date().toLocaleString('en-GB')}\n\nModel: ${a.model}, thinking ${a.think ?? 'off'}, temperature 0, each sentence alone, said once.\n\n| Shape | Right tool | And right input | Seconds, middle | Tokens in front | ${groups.join(' | ')} |\n|${'---|'.repeat(5 + groups.length)}\n${table.join('\n')}\n\n## What went wrong\n| Shape | Sentence | Said | What it did |\n|---|---|---|---|\n${misses.join('\n')}\n`)
console.log(`${file}.md`)
end(failed ? 1 : 0)
