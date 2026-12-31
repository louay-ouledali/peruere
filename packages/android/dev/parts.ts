/**
 * What fills a chat before anything is said, counted with the model's own tokenizer and template.
 *
 *   node packages/android/dev/parts.ts --model <file.gguf> --engine <folder with llama-server> [--out <file>]
 *   node packages/android/dev/parts.ts --pretend
 *
 * The requests are the ones the app would send, made with made-up files and memories and caught before a model sees them.
 * The model is then loaded once, on the processor, and only asked to fill its template and count. No answer is written.
 * Only numbers and the names of tools are kept, no text.
 */
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import type { Turn } from '../../core/src/engine/engine.ts'
import { LIGHT, world } from '../../core/test/mix/helpers.ts'

const { values: o } = parseArgs({ options: { model: { type: 'string' }, engine: { type: 'string' }, out: { type: 'string' }, pretend: { type: 'boolean' } } })
if (!o.pretend && !(o.model && o.engine)) { console.error('Give --model and --engine, or --pretend.'); process.exit(1) }

const SIZES = [8_192, 16_384, 32_768, 131_072], KINDS = ['chat', 'talk', 'work', 'bot'] as const
const MESSAGE = 'Which of these should I do first?'
type Tools = { function: { name: string } }[]
interface Caught { what: (typeof KINDS)[number]; size: number; turns: Turn[]; tools: Tools }

/** The first request of one message, for each kind of chat and each window size. */
async function caught(memory: boolean): Promise<Caught[]> {
  const w = await world()
  try {
    const h = w.service.handlers, all: Caught[] = []
    for (let i = 0; i < 60; i++) w.file(`part${i}.ts`, Array.from({ length: 12 }, (_, n) => `export function thing${i}of${n}(value: string): string { return value }`).join('\n'))
    if (memory) for (let i = 0; i < 40; i++) await h['memory.add']({ text: `The user likes thing number ${i} to be done in the short way, and says so often.` })
    await h['bots.add']({ name: 'Ash', line: 'Keeps things short', character: 'You answer briefly and kindly.', modelId: null, effort: null, speed: null, tools: [], memory: 'shared', permission: 'ask-risky', quiet: null, reads: [] })
    const bot = w.service.bots.list().find((b) => b.name === 'Ash')!
    for (const size of SIZES) for (const what of KINDS) {
      Object.assign(w.service.engine.status, { contextTokens: size })
      const s = what === 'bot' ? await h['sessions.create']({ kind: 'chat', modelId: LIGHT, botId: bot.id }) : await w.session(what === 'work' ? 'work' : 'chat', null)
      await h['sessions.update']({ id: s.id, modelId: LIGHT, contextTokens: size })
      const before = w.lightSeen.length
      if (what === 'talk') await w.service.chat.send(s.id, MESSAGE, 'voice', [], undefined, undefined, undefined, false); else await h['chat.send']({ sessionId: s.id, text: MESSAGE })
      await w.until(() => w.lightSeen.length > before)
      await w.idle(s.id)
      const seen = w.lightSeen[before]!
      all.push({ what, size, turns: seen.turns, tools: (seen.extras.tools ?? []) as Tools })
    }
    return all
  } finally { await w.close() }
}

/** The engine, or its stand-in: only its template and its tokenizer are asked. */
async function counter(): Promise<{ template: (turns: object[], tools?: Tools) => Promise<number>; words: (text: string) => Promise<number>; stop: () => void }> {
  const port = await new Promise<number>((ok) => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address() as { port: number }; s.close(() => ok(port)) }) }), key = randomBytes(24).toString('hex')
  const args = ['-m', o.model ?? 'none', '-c', '2048', '-np', '1', '-ngl', '0', '--jinja', '--no-webui', '--no-warmup', '--offline', '--host', '127.0.0.1', '--port', String(port)]
  const [program, list] = o.pretend ? [process.execPath, [join(import.meta.dirname, '../../core/test/fake-engine.mjs'), ...args]] : [join(o.engine!, process.platform === 'win32' ? 'llama-server.exe' : 'llama-server'), args]
  const child = spawn(program, list, { env: { ...process.env, LLAMA_API_KEY: key }, windowsHide: true, stdio: 'ignore' })
  let ended = false
  child.once('exit', () => { ended = true }); child.once('error', () => { ended = true })
  const at = `http://127.0.0.1:${port}`
  for (const end = Date.now() + 300_000; ;) {
    if (ended || Date.now() > end) { child.kill(); throw new Error('The engine did not start with this model.') }
    if (await fetch(`${at}/health`).then((r) => r.ok, () => false)) break
    await new Promise((r) => setTimeout(r, 200))
  }
  const post = async <T>(path: string, body: unknown): Promise<T> => {
    const r = await fetch(`${at}${path}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })
    if (!r.ok) throw new Error(`The engine refused ${path}: ${r.status}`)
    return (await r.json()) as T
  }
  const words = async (content: string, special = false): Promise<number> => (await post<{ tokens: number[] }>('/tokenize', { content, add_special: special, parse_special: special })).tokens.length
  const template = async (messages: object[], tools?: Tools): Promise<number> => words((await post<{ prompt: string }>('/apply-template', { messages, ...(tools?.length ? { tools, parallel_tool_calls: true } : {}) })).prompt, true)
  return { template, words: (text) => words(text), stop: () => { child.kill() } }
}

const full = await caught(true), bare = await caught(false)
const count = await counter()
try {
  const rows: string[] = [], tools: string[] = []
  for (const [i, c] of full.entries()) {
    const system = c.turns.filter((t) => t.role === 'system').map(({ role, content }) => ({ role, content })), rest = c.turns.filter((t) => t.role !== 'system').map(({ role, content }) => ({ role, content }))
    const typed = [{ role: 'user', content: MESSAGE }]
    const frame = await count.template(typed), instructions = (await count.template([...system, ...typed])) - frame
    const request = await count.template([...system, ...rest], c.tools), without = await count.template([...system, ...rest])
    const b = bare[i]!, unremembering = await count.template(b.turns.map(({ role, content }) => ({ role, content })), b.tools)
    const message = await count.words(MESSAGE), along = without - (await count.template([...system, ...typed]))
    rows.push(`| ${c.size / 1024}k | ${c.what} | ${instructions} | ${request - without} (${c.tools.length}) | ${request - unremembering} | ${along} | ${message} | ${request} | ${Math.round((100 * request) / c.size)} % |`)
    const base = await count.template([...system, ...typed])
    for (const t of c.tools) tools.push(`| ${c.size / 1024}k | ${c.what} | ${t.function.name} | ${(await count.template([...system, ...typed], [t])) - base} |`)
  }
  const report = [
    `# What fills a chat before anything is said`,
    '',
    o.pretend ? 'Counted by the stand-in (words, not tokens): these numbers only show that the script works.' : `Counted with the tokenizer and template of ${o.model!.split(/[\\/]/).at(-1)}.`,
    'Made up: 60 files in the folder, 40 memories. A template may add words of its own around the tools, so a tool by itself costs a little more than its share of all.',
    '',
    '| Window | What | Instructions | Tools (number) | Of it, memory | With the message (day, memory) | The message | Whole request | Of the window |',
    '|---|---|---|---|---|---|---|---|---|', ...rows,
    '',
    '## Each tool by itself',
    '', '| Window | What | Tool | Tokens |', '|---|---|---|---|', ...tools, ''
  ].join('\n')
  if (o.out) writeFileSync(o.out, report); else console.log(report)
} finally { count.stop() }
