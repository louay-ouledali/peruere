import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { basename, dirname, join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { parseArgs } from 'node:util'
import type { Gpu, InstalledModel, Tuning } from '../../shared/src/index.ts'
import { freePort } from '../../core/src/engine/engine.ts'
import { heatOf, HeatWatch, type Thermometer } from '../../core/src/engine/heat.ts'
import { kindOf } from '../../core/src/engine/kinds.ts'
import { MemoryWatch } from '../../core/src/engine/memory.ts'
import { processTools, type ProcessTools } from '../../core/src/engine/windows.ts'
import { readHardware } from '../../core/src/hardware/index.ts'
import { readGguf } from '../../core/src/store/gguf.ts'
import type { Placed } from '../../core/src/tuning/place.ts'
import { http, serverEvents } from '../../core/src/util/http.ts'
import { freshOf, judgeFirst, SHAPES, type Fresh } from './shapes.ts'

const SECOND = 1_000
const LIMIT = { setup: 30, ready: 300, tokenize: 30, read: 300, write: 180, turn: 60, tool: 60, stop: 10, cool: 180 }
const HOST = '127.0.0.1'
const ENGINES = ['llama.cpp', 'ik_llama.cpp'] as const
type Name = typeof ENGINES[number]
type ToolCall = { name: string; arguments: string }
type Timings = Record<string, number>
type Message = { role: string; content: string; reasoning_content?: string }
interface Answer {
  seconds: number
  status: number
  text: string
  thinking: string
  calls: ToolCall[]
  finish: string | null
  usage: Record<string, number> | null
  timings: Timings | null
  error: string | null
}
interface Reading {
  target: number
  seconds: number
  timings: Timings | null
  evaluated: number | null
  cached: number | null
  tokensPerSecond: number | null
}
interface Sample {
  seconds: number
  freeRamBytes?: number
  reservableBytes?: number | null
  processRamBytes?: number | null
  degreesC?: number | null
}
interface Run {
  round: number
  position: number
  engine: Name
  program: string
  args: string[]
  step: string
  readySeconds?: number
  reads: Reading[]
  writing?: Answer
  firstTurn?: Answer
  followUp?: Answer & { recalled: boolean }
  tools: (ReturnType<typeof judgeFirst> & { name: string; group: string; says: string; cut: boolean; answer: Answer })[]
  samples: Sample[]
  minimumFreeRamBytes: number | null
  maximumProcessRamBytes: number | null
  maximumDegreesC: number | null
  cooldown?: { seconds: number; degreesC: number | null; below55: boolean }
  error?: string
  logTail?: string
}

const { values } = parseArgs({ options: {
  model: { type: 'string' }, usual: { type: 'string' }, other: { type: 'string' }, 'ram-layers': { type: 'string' },
  window: { type: 'string' }, rounds: { type: 'string' }, out: { type: 'string' }, pretend: { type: 'boolean' },
} })
function integer(value: string | undefined, flag: string, minimum: number): number {
  const number = Number(value)
  if (!value || !/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < minimum) {
    throw new Error(`--${flag} needs a whole number of at least ${minimum}.`)
  }
  return number
}

const pretend = values.pretend ?? false
const stopped = new AbortController()
let active: ChildProcess | undefined
let meter: Thermometer | null = null
let probe: { name: string; limit: number; from: string } | null = null
let releaseScreen: (() => void) | undefined
let keyFile: string | undefined
let prefix: string | undefined
let exitCode = 0
let failure: string | null = null
const startedAt = new Date().toISOString()
const runs: Run[] = []
const lock = createServer((socket) => socket.destroy())
const detail = (error: unknown): string => error instanceof Error ? error.message : String(error)
const elapsed = (start: number): number => (performance.now() - start) / SECOND

function kill() {
  active?.kill('SIGKILL')
}
function stop(error: Error) {
  stopped.abort(error)
  kill()
}
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGBREAK', 130]] as const) {
  process.on(signal, () => {
    exitCode = code
    stop(new Error(signal))
  })
}
process.on('exit', () => {
  kill()
  if (keyFile) rmSync(keyFile, { force: true })
})

async function bounded<T>(label: string, seconds: number, work: Promise<T>, parent = stopped.signal): Promise<T> {
  const clock = AbortSignal.timeout(seconds * SECOND)
  const signal = AbortSignal.any([parent, clock])
  signal.throwIfAborted()
  let cancel: () => void = () => {}
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      cancel = () => reject(clock.aborted ? new Error(`${label} timed out after ${seconds}s.`) : parent.reason)
      signal.addEventListener('abort', cancel, { once: true })
    })])
  } finally {
    signal.removeEventListener('abort', cancel)
  }
}

function idleCheck() {
  const tasks = execFileSync('tasklist.exe', ['/FO', 'CSV', '/NH'], {
    encoding: 'utf8', windowsHide: true, timeout: LIMIT.setup * SECOND,
  })
  const busy = /^"([^"]*(?:llama-server|genshin|qwen3-asr)[^"]*)"/im.exec(tasks)
  if (busy) throw new Error(`${busy[1]} is already running.`)
}

function keepScreenOn(): () => void {
  const require = createRequire(new URL('../../core/package.json', import.meta.url))
  const kernel = require('koffi').load('kernel32.dll')
  const state = kernel.func('uint32 __stdcall SetThreadExecutionState(uint32 flags)')
  const previous = state(0x80000003)
  if (!previous) throw new Error('Windows could not keep the display awake.')
  return () => { state((previous | 0x80000000) >>> 0) }
}

function sampleMemory(run: Run, tools: ProcessTools, pid: number, start: number, watch: MemoryWatch) {
  const { ram, reservable } = tools.free()
  const processRamBytes = tools.ramOf(pid)
  run.samples.push({ seconds: elapsed(start), freeRamBytes: ram, reservableBytes: Number.isFinite(reservable) ? reservable : null, processRamBytes })
  run.minimumFreeRamBytes = Math.min(run.minimumFreeRamBytes ?? ram, ram)
  if (processRamBytes !== null) run.maximumProcessRamBytes = Math.max(run.maximumProcessRamBytes ?? processRamBytes, processRamBytes)
  if (!pretend && !Number.isFinite(reservable)) throw new Error('Windows stopped reporting reservable memory.')
  const alarm = watch.see({ ram, reservable })
  // Low is usual with a model this large, and the app only warns of it. The lowest value stands in the result.
  if (alarm.stop) throw new Error(`Memory alarm. Free RAM ${ram} bytes, reservable ${reservable} bytes.`)
}

const PASSAGE = 'The survey team followed the river past a stone bridge, then wrote down the height of the water and the color of the reeds. At each bend they compared the new notes with the map. By evening the path widened near a field where several birds had gathered.\n'
const READS = [{ target: 6_000, opening: 'Orchard notes.\n' }, { target: 25_000, opening: 'Quartz observations.\n' }]
const MARKER = 'copper-lantern-742'
const WRITE_PROMPT = 'Write a long 400 token description of a quiet harbor at dawn. Continue adding concrete details until the response limit.'

async function runEngine(run: Run, tools: ProcessTools, port: number, argv: string[], cwd: string, shape: ReturnType<NonNullable<typeof SHAPES.slim>>, cases: ReturnType<typeof freshOf>) {
  stopped.signal.throwIfAborted()
  if (active) throw new Error('The previous engine is still running.')
  const kind = kindOf({ engine: run.engine })
  const key = randomBytes(24).toString('hex')
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(?:LLAMA_|FAKE_|NODE_OPTIONS$)/i.test(name)))
  if (pretend || kind.keyInEnvironment) env.LLAMA_API_KEY = key
  else {
    keyFile = `${prefix}-${randomBytes(8).toString('hex')}.key`
    writeFileSync(keyFile, `${key}\n`, { flag: 'wx', mode: 0o600 })
    argv = [...argv, '--api-key-file', keyFile]
  }
  if (!pretend) env.CUDA_VISIBLE_DEVICES = '0'
  const headers = { 'content-type': 'application/json', authorization: `Bearer ${key}` }
  const life = new AbortController()
  const signal = AbortSignal.any([stopped.signal, life.signal])
  const request = (path: string, body: unknown, deadline: AbortSignal) =>
    http(`http://${HOST}:${port}${path}`, { body, headers, signal: deadline })

  async function step<T>(label: string, seconds: number, work: (deadline: AbortSignal) => Promise<T>): Promise<T> {
    run.step = label
    signal.throwIfAborted()
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(seconds * SECOND)])
    try {
      return await work(deadline)
    } catch (error) {
      signal.throwIfAborted()
      if (deadline.aborted) throw new Error(`${label} timed out after ${seconds}s.`)
      throw error
    }
  }

  async function post<T>(path: string, body: unknown, deadline: AbortSignal): Promise<T> {
    const reply = await request(path, body, deadline)
    if (reply.status !== 200) throw new Error(`${path} returned HTTP ${reply.status}: ${(await reply.text(1_000)).slice(0, 400)}`)
    return reply.json<T>()
  }

  async function chat(messages: Message[], max: number, deadline: AbortSignal, extra: object = {}): Promise<Answer> {
    const began = performance.now()
    const reply = await request('/v1/chat/completions', {
      messages, stream: true, temperature: 0, seed: 1, max_tokens: max, cache_prompt: true,
      chat_template_kwargs: { enable_thinking: false }, ...extra,
    }, deadline)
    const result: Answer = { seconds: 0, status: reply.status, text: '', thinking: '', calls: [], finish: null, usage: null, timings: null, error: null }
    if (reply.status !== 200) {
      const raw = await reply.text(4_000)
      try { result.error = (JSON.parse(raw) as { error?: { message?: string } }).error?.message ?? raw }
      catch { result.error = raw }
    } else {
      for await (const event of serverEvents(reply.body)) {
        if (event === '[DONE]') break
        const part = JSON.parse(event) as {
          error?: { message?: string }; timings?: Timings; usage?: Record<string, number>
          choices?: { finish_reason?: string; delta?: { content?: string; reasoning_content?: string; tool_calls?: { index?: number; function?: Partial<ToolCall> }[] } }[]
        }
        if (part.error) result.error = part.error.message ?? 'Engine returned a stream error.'
        result.timings = part.timings ?? result.timings
        result.usage = part.usage ?? result.usage
        const choice = part.choices?.[0]
        if (choice?.finish_reason) result.finish = choice.finish_reason
        result.text += choice?.delta?.content ?? ''
        result.thinking += choice?.delta?.reasoning_content ?? ''
        for (const piece of choice?.delta?.tool_calls ?? []) {
          const call = (result.calls[piece.index ?? 0] ??= { name: '', arguments: '' })
          call.name += piece.function?.name ?? ''
          call.arguments += piece.function?.arguments ?? ''
        }
      }
      if (!result.finish && !result.error) result.error = 'Chat stream ended without a finish reason.'
    }
    result.seconds = elapsed(began)
    return result
  }

  const user = (content: string): Message => ({ role: 'user', content })
  let log = ''
  let ending = false
  let memoryTimer: NodeJS.Timeout | undefined
  let heatTimer: NodeJS.Timeout | undefined
  run.step = 'load'
  const start = performance.now()
  const child = spawn(run.program, argv, { cwd, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  active = child
  const ended = new Promise<void>((done) => {
    child.once('close', (code) => {
      if (!ending) life.abort(new Error(`Engine exited during ${run.step} (code ${code}).`))
      done()
    })
    child.once('error', (error) => life.abort(error))
  })
  const keepLog = (data: Buffer) => { log = (log + data.toString()).slice(-8_000) }
  child.stdout.on('data', keepLog)
  child.stderr.on('data', keepLog)

  try {
    const pid = child.pid
    if (!pid) throw new Error('Engine did not get a process ID.')
    if (process.platform === 'win32' && !tools.tie(pid) && !pretend) {
      throw new Error('Windows could not tie the engine lifetime to the race.')
    }
    const memory = new MemoryWatch()
    const readMemory = () => {
      try { sampleMemory(run, tools, pid, start, memory) }
      catch (error) { stop(new Error(detail(error))) }
    }
    readMemory()
    memoryTimer = setInterval(readMemory, 500)
    if (meter) {
      const thermometer = meter
      const watch = new HeatWatch(thermometer.limit)
      const readHeat = async () => {
        if (ending || signal.aborted) return
        try {
          const degreesC = await bounded('GPU temperature', 3, thermometer.read(), signal)
          if (ending || signal.aborted) return
          run.samples.push({ seconds: elapsed(start), degreesC })
          const alarm = watch.see(degreesC)
          if (degreesC === null || !alarm.watched) throw new Error('GPU temperature is unavailable.')
          run.maximumDegreesC = Math.max(run.maximumDegreesC ?? degreesC, degreesC)
          if (alarm.hot || alarm.stop) throw new Error(`GPU temperature alarm at ${degreesC} C (limit ${thermometer.limit} C).`)
          heatTimer = setTimeout(() => void readHeat(), 3 * SECOND)
        } catch (error) {
          if (!ending && !signal.aborted) stop(new Error(detail(error)))
        }
      }
      void readHeat()
    }

    await step('ready', LIMIT.ready, async (deadline) => {
      for (;;) {
        deadline.throwIfAborted()
        try {
          const ping = await request('/health', undefined, AbortSignal.any([deadline, AbortSignal.timeout(2 * SECOND)]))
          await ping.text(4_000)
          if (ping.status === 200) return
        } catch { deadline.throwIfAborted() }
        await sleep(250, undefined, { signal: deadline })
      }
    })
    run.readySeconds = elapsed(start)
    let previousFirst: number | undefined
    for (const { target, opening } of READS) {
      const { tokens } = await step(`tokenize ${target}`, LIMIT.tokenize, (deadline) =>
        post<{ tokens: number[] }>('/tokenize', { content: opening + PASSAGE.repeat(2_000), add_special: false, parse_special: false }, deadline))
      if (tokens.length < target) throw new Error(`Tokenizer returned only ${tokens.length} tokens for ${target}.`)
      if (tokens[0] === previousFirst) throw new Error('The two cold prompts share a first token.')
      previousFirst = tokens[0]
      await step(`read ${target}`, LIMIT.read, async (deadline) => {
        const began = performance.now()
        const data = await post<{ timings?: Timings; tokens_evaluated?: number; tokens_cached?: number }>(
          '/completion', { prompt: tokens.slice(0, target), n_predict: 0, cache_prompt: false, id_slot: 0 }, deadline)
        const timings = data.timings ?? null
        const evaluated = timings?.prompt_n ?? data.tokens_evaluated ?? null
        const cached = timings?.cache_n ?? (evaluated === target ? 0 : null)
        const seconds = elapsed(began)
        run.reads.push({ target, seconds, timings, evaluated, cached,
          tokensPerSecond: evaluated === target && (cached === null || cached === 0)
            ? timings?.prompt_per_second ?? target / seconds : null })
        if (cached !== null && cached > 0) throw new Error(`The ${target}-token cold read reported ${cached} cached tokens.`)
      })
    }

    run.writing = await step('write 400', LIMIT.write, (deadline) =>
      chat([user(WRITE_PROMPT)], 400, deadline, { cache_prompt: false, ignore_eos: true }))
    if (run.writing.error) throw new Error(run.writing.error)
    const first = user(`Keep this inventory code for my next question: ${MARKER}. Reply only with OK.`)
    run.firstTurn = await step('conversation first turn', LIMIT.turn, (deadline) => chat([first], 32, deadline))
    if (run.firstTurn.error) throw new Error(run.firstTurn.error)
    const assistant: Message = { role: 'assistant', content: run.firstTurn.text }
    if (run.firstTurn.thinking) assistant.reasoning_content = run.firstTurn.thinking
    const answer = await step('conversation follow-up', LIMIT.turn, (deadline) =>
      chat([first, assistant, user('What inventory code did I give you? Return only the code.')], 64, deadline))
    run.followUp = { ...answer, recalled: !answer.error && answer.text.trim() === MARKER }
    if (answer.error) throw new Error(answer.error)

    for (const { group, s } of cases) {
      const answer = await step(`tool ${s.name}`, LIMIT.tool, (deadline) =>
        chat([{ role: 'system', content: shape.system }, user(s.says)], 200, deadline, { tools: shape.tools }))
      const call = answer.calls[0] ?? null
      const judged = answer.error
        ? { tool: false, input: false, why: `fault: ${answer.error.slice(0, 80)}` }
        : judgeFirst(s, shape.read(answer.text, call), call?.name ?? answer.text)
      run.tools.push({ name: s.name, group, says: s.says, ...judged, cut: answer.finish === 'length', answer })
    }
    run.step = 'complete'
  } catch (error) {
    run.error = detail(error)
    throw error
  } finally {
    ending = true
    life.abort()
    clearInterval(memoryTimer)
    clearTimeout(heatTimer)
    kill()
    try {
      await bounded('Engine shutdown', LIMIT.stop, ended, new AbortController().signal)
      active = undefined
    } finally {
      if (run.error) run.logTail = log.replaceAll(key, '[redacted]')
      if (keyFile) {
        rmSync(keyFile, { force: true })
        keyFile = undefined
      }
    }
  }
}

async function cool(run: Run) {
  if (!meter) return
  const thermometer = meter
  const start = performance.now()
  const deadline = AbortSignal.any([stopped.signal, AbortSignal.timeout(LIMIT.cool * SECOND)])
  let degreesC: number | null = null
  try {
    while (!deadline.aborted) {
      degreesC = await bounded('Cooldown temperature', 3, thermometer.read(), deadline).catch(() => null)
      if (degreesC !== null && degreesC < 55) break
      await sleep(2 * SECOND, undefined, { signal: deadline })
    }
  } catch (error) {
    if (!deadline.aborted) throw error
  } finally {
    run.cooldown = { seconds: elapsed(start), degreesC, below55: degreesC !== null && degreesC < 55 }
  }
  stopped.signal.throwIfAborted()
}

const written = (answer?: Answer) => answer?.timings?.predicted_n ?? answer?.usage?.completion_tokens
type Metric = (run: Run) => number | null | undefined
const metrics: [string, Metric][] = [
  ['Ready (s)', (r) => r.readySeconds],
  ...READS.flatMap(({ target }): [string, Metric][] => [
    [`Read ${target} (s)`, (r) => r.reads.find((read) => read.target === target)?.seconds],
    [`Read ${target} (tok/s)`, (r) => r.reads.find((read) => read.target === target)?.tokensPerSecond],
  ]),
  ['Write (s)', (r) => r.writing?.seconds],
  ['Written tokens', (r) => written(r.writing)],
  ['Write (tok/s)', (r) => written(r.writing) === 400 ? r.writing?.timings?.predicted_per_second : null],
  ['First turn (s)', (r) => r.firstTurn?.seconds],
  ['Follow-up (s)', (r) => r.followUp?.seconds],
  ['Follow-up recalled (0/1)', (r) => r.followUp && Number(r.followUp.recalled)],
  ['Follow-up cached tokens', (r) => r.followUp?.timings?.cache_n],
  ['Right tool / 12', (r) => r.tools.length === 12 ? r.tools.filter((t) => t.tool).length : null],
  ['Right tool and input / 12', (r) => r.tools.length === 12 ? r.tools.filter((t) => t.input).length : null],
  ['Tool replies cut / 12', (r) => r.tools.length === 12 ? r.tools.filter((t) => t.cut).length : null],
  ['Tool cases total (s)', (r) => r.tools.length === 12 ? r.tools.reduce((sum, t) => sum + t.answer.seconds, 0) : null],
  ['Lowest free RAM (GiB)', (r) => r.minimumFreeRamBytes === null ? null : r.minimumFreeRamBytes / 2 ** 30],
  ['Peak process working set (GiB)', (r) => r.maximumProcessRamBytes === null ? null : r.maximumProcessRamBytes / 2 ** 30],
  ['Peak GPU (°C)', (r) => r.maximumDegreesC],
  ['Cooldown before next run (s)', (r) => r.cooldown?.seconds],
]
const percent = (usual: number, other: number) => usual === 0 ? (other === 0 ? 0 : null) : 100 * (other - usual) / usual
const mean = (v: number[]) => v.reduce((sum, n) => sum + n, 0) / v.length
const spread = (v: number[]) => Math.max(...v) - Math.min(...v)

/** One comparison per round, plus a spread comparison across paired rounds. */
function report() {
  if (!prefix) return
  const rounds = [...new Set(runs.map((r) => r.round))]
  const compared = metrics.map(([label, read]) => {
    const pairs = rounds.map((round) => {
      const pair = ENGINES.map((engine) => runs.find((r) => r.round === round && r.engine === engine))
      const [usual, other] = pair.map((run) => run ? read(run) ?? null : null)
      return { round, usual, other, percent: usual != null && other != null ? percent(usual, other) : null }
    })
    const paired = pairs.filter((p): p is typeof p & { usual: number; other: number } => p.usual !== null && p.other !== null)
    const usual = paired.map((p) => p.usual), other = paired.map((p) => p.other)
    const wider = paired.length >= 2 ? Math.max(spread(usual), spread(other)) : null
    const difference = paired.length ? mean(other) - mean(usual) : null
    return { label, pairs, difference, spread: wider, smallerThanSpread: difference !== null && wider !== null ? Math.abs(difference) < wider : null }
  })
  const format = (n: number | null | undefined) => n == null ? '—' : Number(n.toFixed(3)).toString()
  const headings = rounds.flatMap((n) => [`R${n} llama.cpp`, `R${n} ik_llama.cpp`, `R${n} Δ %`])
  const table = compared.map(({ label, pairs }) =>
    `| ${label} | ${pairs.flatMap((p) => [p.usual, p.other, p.percent].map(format)).join(' | ')} |`)
  const within = compared.filter((m) => m.smallerThanSpread).map((m) => m.label)
  const checkedSpread = compared.some((m) => m.smallerThanSpread !== null)
  const description = pretend ? 'Fake engine. Values are for exercising the script.' : 'One model load per engine per round.'
  writeFileSync(`${prefix}.json`, JSON.stringify({
    startedAt, finishedAt: new Date().toISOString(), pretend, model: values.model ?? null, window: Number(values.window ?? 32_768),
    roundsRequested: Number(values.rounds ?? 2), ramLayers: values['ram-layers'] === undefined ? null : Number(values['ram-layers']),
    deadlinesSeconds: LIMIT, workload: { reads: READS, passage: PASSAGE, writingPrompt: WRITE_PROMPT }, probe, failure, runs, compared,
  }, null, 2))
  const markdown = [
    '# Engine race', '', description,
    'Percent change is relative to llama.cpp. An em dash marks an unavailable or undefined value.',
    ...(failure ? ['', `Race ended early. See the JSON for the error and any partial measurements.`] : []),
    '',
    ...(rounds.length ? [
      `| Metric | ${headings.join(' | ')} |`,
      `|${' --- |'.repeat(headings.length + 1)}`,
      ...table, '',
    ] : []),
    !checkedSpread ? 'Between-round spread is unavailable without at least two paired values.'
      : within.length ? `The absolute difference of the means is smaller than the wider engine spread for ${within.join(', ')}.`
        : 'No measured difference is smaller than the wider engine spread.',
    '',
  ].join('\n')
  writeFileSync(`${prefix}.md`, markdown)
  console.log(`${prefix}.json\n${prefix}.md`)
}

async function main() {
  const window = integer(values.window ?? '32768', 'window', 25_001)
  const rounds = integer(values.rounds ?? '2', 'rounds', 1)
  const ramLayers = integer(values['ram-layers'] ?? (pretend ? '0' : undefined), 'ram-layers', 0)
  if (!pretend && (!values.model || !values.usual || !values.other)) {
    throw new Error('Give --model <first GGUF> --usual <folder> --other <folder> --ram-layers N, or use --pretend.')
  }
  if (!pretend && process.platform !== 'win32') throw new Error('The real race needs Windows job and memory telemetry.')

  const out = resolve(values.out ?? 'race-results')
  mkdirSync(out, { recursive: true })
  prefix = join(out, `race-${startedAt.replace(/[:.]/g, '-')}-${process.pid}`)
  const fresh = JSON.parse(readFileSync(join(import.meta.dirname, 'fresh.json'), 'utf8')) as Fresh[]
  const groups = [...new Set(fresh.map((s) => s.group))]
  const cases = freshOf(groups.slice(0, 12).map((group) => fresh.find((s) => s.group === group)!))
  if (cases.length !== 12) throw new Error('Expected 12 groups in the fresh quick test.')
  const shape = SHAPES.slim!()
  const tools = await bounded('Windows process tools', LIMIT.setup, processTools())

  let model: InstalledModel | undefined
  let facts: Awaited<ReturnType<typeof readGguf>> | undefined
  let card: Gpu | null = null
  if (!pretend) {
    await bounded('Race lock', LIMIT.setup, new Promise<void>((ok, fail) => {
      lock.once('error', fail)
      lock.listen(18_434, HOST, ok)
    }))
    idleCheck()
    const hardware = await bounded('GPU discovery', LIMIT.setup, readHardware())
    const cards = hardware.gpus.filter((gpu) => gpu.vendor === 'nvidia' && !gpu.shared)
    if (cards.length !== 1) throw new Error('The real race needs one identifiable NVIDIA card for CUDA and temperature monitoring.')
    card = cards[0]!
    meter = await bounded('GPU thermometer', LIMIT.setup, heatOf(card))
    if (!meter) throw new Error('The GPU thermometer is unavailable.')
    probe = { name: card.name, limit: meter.limit, from: meter.from }
    facts = await bounded('GGUF metadata', LIMIT.setup, readGguf(resolve(values.model!)))
    if (facts.role !== 'weights' || !facts.layout) throw new Error('Expected a GGUF weights file with a known layer layout.')
    if (facts.contextMax !== null && window > facts.contextMax) throw new Error(`The requested window exceeds the model limit of ${facts.contextMax}.`)
    if (ramLayers > facts.layout.layers) throw new Error(`--ram-layers exceeds the model’s ${facts.layout.layers} layers.`)
    const files = facts.parts.map((part) => ({ ...part, role: 'weights' as const }))
    model = { id: 'race', specId: null, name: basename(values.model!), files,
      bytes: files.reduce((total, file) => total + file.bytes, 0), facts, downloaded: false, addedAt: startedAt }
    releaseScreen = keepScreenOn()
  }

  const fake = resolve(import.meta.dirname, '../../core/test/fake-engine.mjs')
  const programs = pretend ? [process.execPath, process.execPath] : [values.usual!, values.other!].map((folder) => {
    const program = resolve(folder, 'llama-server.exe')
    if (!statSync(program).isFile()) throw new Error(`Expected an engine executable at ${program}.`)
    return program
  })
  for (let round = 1; round <= rounds; round++) {
    const order = round % 2 ? ENGINES : [...ENGINES].reverse()
    for (const [index, engine] of order.entries()) {
      stopped.signal.throwIfAborted()
      if (!pretend) {
        idleCheck()
        const degrees = await bounded('Preflight GPU temperature', 3, meter!.read())
        if (degrees === null || degrees > meter!.limit) throw new Error('GPU temperature is unavailable or above the app limit.')
        const free = tools.free()
        if (!Number.isFinite(free.reservable)) throw new Error('Windows memory telemetry is unavailable.')
      }
      const port = await bounded('Local port', LIMIT.setup, freePort())
      const program = programs[ENGINES.indexOf(engine)]!
      const experts = (facts?.expertCount ?? 0) > 0
      const gpuLayers = Math.max(0, (facts?.layout?.layers ?? 0) - (experts ? 0 : ramLayers))
      const tuning: Tuning = { contextTokens: window, gpuLayers, expertsInRam: ramLayers, ramLimitBytes: null,
        kvPrecision: 'q8', drafts: false, batchTokens: 512, threads: 'auto', backend: 'cuda', engine }
      const placed: Placed = {
        placement: ramLayers ? 'split' : 'card', gpuLayers, expertLayersInRam: experts ? ramLayers : 0, card, cardRoom: 0, ramRoom: 0,
        memory: { modelOnCard: 0, contextOnCard: 0, workOnCard: 0, modelInRam: 0, contextInRam: 0, onDisk: 0 },
      }
      const args = pretend ? [fake, '--port', String(port)] : kindOf({ engine }).args({
        model: model!, tuning, placed, backend: 'cuda', experts, drafts: false, port, fixedBytes: facts?.kvFixedBytes ?? 0,
      })
      const run: Run = { round, position: index + 1, engine, program, args, step: 'setup', reads: [], tools: [], samples: [],
        minimumFreeRamBytes: null, maximumProcessRamBytes: null, maximumDegreesC: null }
      runs.push(run)
      console.log(`Round ${round}, ${engine}`)
      await runEngine(run, tools, port, args, dirname(pretend ? fake : program), shape, cases)
      if (round !== rounds || index !== order.length - 1) await cool(run)
    }
  }
}

try {
  await main()
} catch (error) {
  failure = detail(error)
  console.error(failure)
  process.exitCode = exitCode || 1
} finally {
  kill()
  lock.close()
  ;(meter as Thermometer | null)?.close()
  releaseScreen?.()
  report()
  // The job object remains responsible for the engine if Windows did not confirm shutdown.
  if (active) process.exit(process.exitCode ?? 1)
}
