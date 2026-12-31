/** Made-up measurements, trials and suggestions, to look at the pages of "Improve". Nothing is measured and nobody is asked. */
import type { BetterState, Measurement, Numbers } from '@app/shared'
import type { Service } from '../../core/src/service.ts'

const ago = (hours: number): string => new Date(Date.now() - hours * 3.6e6).toISOString(), side = (profile: string, engine = 'b13689'): Measurement['a'] => ({ profileId: null, profile, modelId: 'm1', model: 'Small', engine })
const run = (more: Partial<Numbers> = {}): Numbers => ({ firstWordMs: 1_054, read: 5_281, write: 108.5, lowestRam: 15.7e9, hottest: 68, right: 7, tasks: 8, wrong: ['Reading code'], ...more })
const two = (id: string, hours: number, a: string, b: string, summary: string, engine?: string): Measurement => ({ id, at: ago(hours), a: side(a), b: side(b, engine), runs: [run(), run({ firstWordMs: 1_310, read: 4_120, write: 121, wrong: ['Reading code', 'Counting days'], right: 6 }), run()], summary, compared: [
  { kind: 'firstWordMs', before: 1_042, after: 1_310, noise: 72, verdict: 'worse' }, { kind: 'read', before: 5_341, after: 4_120, noise: 267, verdict: 'worse' }, { kind: 'write', before: 107.5, after: 121, noise: 5.4, verdict: 'better' }, { kind: 'lowestRam', before: 15.9e9, after: 16.1e9, noise: 5e8, verdict: 'same' }, { kind: 'hottest', before: null, after: 71, noise: 5, verdict: 'unknown' }, { kind: 'right', before: 7, after: 6, noise: 0, verdict: 'worse' }] })
const SUM = 'Writes 13% faster: 121 tokens per second instead of 107.5. Reads 23% slower: 4,120 tokens per second instead of 5,341. It solved 6 of 8 small tasks instead of 7.'
const measured: Measurement[] = [two('m-2', 2, 'My settings', 'Long documents on the train', SUM), { id: 'm-1', at: ago(50), a: side('My settings'), runs: [run()], summary: 'Reads 5281 and writes 108.5 tokens per second. The first word came after 1.1 seconds. It solved 7 of 8 small tasks.' }]
const trial = { id: 't', change: { kind: 'engine' as const, engineId: 'e' }, what: 'Engine: llama.cpp b13760. Before: llama.cpp b13689.', startedAt: ago(0.1) }
const found: BetterState['look']['found'] = [
  { id: 'f-engine', kind: 'engine', title: 'Engine b13760', what: 'llama.cpp b13760 instead of b13689. Yours stays here until you delete it.', why: 'Its notes name 3 changes for the way your models run.', brings: 'Maybe more speed or less memory. Only measuring shows it.', risk: 'A new version can also be slower or have new faults. That is why it is measured against yours first.', licence: 'MIT', foundAt: ago(3), bytes: 412e6, get: { engineId: 'new' }, change: { kind: 'engine', engineId: 'new' },
    sources: [{ title: 'llama.cpp b13760', url: 'https://github.com/ggml-org/llama.cpp/releases/tag/b13760', date: '2026-12-24', quote: 'CUDA: faster reading of long texts with experts that stay in RAM …' }, { title: 'llama.cpp b13741', url: 'https://github.com/ggml-org/llama.cpp/releases/tag/b13741', date: '2026-12-22', quote: 'server : keep less memory for unused slots' }] },
  { id: 'f-setting', kind: 'setting', title: 'Reading batch: 4,096 tokens', what: 'How much of a long text the model reads at once. Now it is: 2,048 tokens.', why: 'It depends on the computer, so only measuring here tells which is better.', brings: 'Long texts may be read faster.', risk: 'It needs more memory on the card.', licence: null, sources: [], foundAt: ago(3), change: { kind: 'setting', modelId: 'm1', tuning: { batchTokens: 4_096 } } },
  { id: 'f-idea', kind: 'idea', title: 'Smaller experts for graphics cards with 12 GB', what: 'The experts of a model are packed more tightly, so more of them fit on the card.', why: 'Your model keeps most of its experts in RAM, which is slower.', brings: 'Nobody has measured it here.', risk: 'The app can’t try this by itself. No licence is named, so nobody knows whether it may be used.', licence: null, foundAt: ago(3), sources: [{ title: 'Packing mixture of experts models for small cards, a long title that needs two lines on a phone', url: 'https://blog.example/experts', date: null, quote: 'Packing the experts tightly doubles the speed on small cards.' }] },
]
const plain: BetterState = { job: null, trial: null, problem: null, measured, look: { found, lastAt: ago(3), notes: ['No search of the whole web is connected, so only open collections such as Wikipedia were asked. New ideas may be missing.'], plan: { when: { kind: 'weeks', every: 1, start: '2026-12-26', times: ['08:00'], weekdays: [6] }, modelId: 'm1', effort: 'low' }, next: new Date(Date.now() + 5 * 864e5).toISOString() } }
const STATES: Record<string, BetterState> = {
  empty: { ...plain, measured: [], look: { found: [], lastAt: null, notes: [], plan: null, next: null } }, plain,
  running: { ...plain, trial: { ...trial, state: 'running' }, job: { kind: 'trial', step: 'Run 2 of 3: with the change', done: 1, of: 3, startedAt: ago(0.1) } },
  measuring: { ...plain, job: { kind: 'measure', step: 'Run 2 of 3: Long documents on the train', done: 1, of: 3, startedAt: ago(0.1) } },
  looking: { ...plain, job: { kind: 'look', step: 'Reading the notes of new engines', done: 1, of: 4, startedAt: ago(0.1) } },
  ready: { ...plain, trial: { ...trial, state: 'ready', measurement: measured[0]! } },
  failed: { ...plain, problem: 'A message came in, and it goes first.', problemOf: 'measure', trial: { ...trial, state: 'failed', why: 'It failed with the change: The engine stopped while loading. Your settings are as they were before.' } },
}
/** Profiles are real, the rest is one of the states above. */
export async function improve(s: Service, name: string): Promise<void> {
  const h = s.handlers, state = STATES[name]!
  if (name !== 'empty' && s.profiles.view().all.length === 1) {
    const mine = s.profiles.inUse, other = await h['profiles.copy']({ name: 'Long documents on the train' })
    await h['profiles.copy']({ name: 'Quiet evenings' })
    await h['profiles.use']({ id: other.id }); await h['settings.set']({ patience: 'patient', unloadAfterMinutes: 30, tuning: { m1: { batchTokens: 4_096, kvPrecision: 'q8' } } }); await h['profiles.use']({ id: mine })
  }
  const list = (): ReturnType<typeof s.profiles.view> => { const v = s.profiles.view(); return name === 'empty' ? v : { ...v, all: v.all.map((p) => (p.name === 'Quiet evenings' ? { ...p, missing: ['Medium 12B', 'llama.cpp b13500'] } : p)), back: { what: 'Reading batch, Small: 2,048 tokens. Before: 1,024 tokens.', at: ago(26) } } }
  h['profiles.list'] = async () => list(); h['better.get'] = async () => state
  s.push('profiles', list()); s.push('better', state)
}
