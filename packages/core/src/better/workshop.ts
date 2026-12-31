import { randomUUID } from 'node:crypto'
import { nextTime, wrongTimes } from '@app/shared'
import type { Better, BetterJob, BetterState, Change, Effort, Look, LookPlan, MeasuredSide, Measurement, Numbers, ProfileValues, Trial } from '@app/shared'
import type { Preferences } from '../settings.ts'
import { message } from '../util/text.ts'
import { alone, compare, run, tell, type Rig, type Size } from './bench.ts'
import { idOf, keyOf, look, ModelFailed, STEPS, type LookOptions } from './look.ts'
import { SYSTEM } from './forms.ts'
import { changed, type Profiles } from './profiles.ts'
import { differences } from './words.ts'

export interface WorkshopOptions {
  preferences: Preferences
  profiles: Profiles
  rig: Rig
  /** Something answers right now. */
  busy: () => boolean
  measuringElsewhere?: () => boolean
  /** The models on this computer. One behind a connection can't be measured or tried. */
  models: () => { id: string; name: string }[]
  engines: () => { id: string; version: string }[]
  /** The version of the engine that was started last. */
  engine: () => string
  /** Why this model can't run with these values, or null. */
  problem: (values: ProfileValues, modelId: string) => Promise<string | null>
  onChange: (s: BetterState) => void
  /** Real numbers for the profile in use. */
  learn: (modelId: string, n: Numbers) => void
  look: LookOptions
  /** One question to the model that looks, in an empty window. */
  ask: (who: { modelId: string; effort: Effort }, system: string, text: string, room: number, signal: AbortSignal) => Promise<string>
  /** Why this model can't look, or null. */
  unable: (modelId: string) => string | null
  /** A planned look waits until this says yes. */
  may?: () => boolean
  /** Whether this is on the computer already, so it needs no download. */
  here: (get: NonNullable<Better['get']>, change?: Change) => boolean
  now?: () => Date
  /** 0 leaves the clock to a test. */
  every?: number
  limits?: { workMs?: number; limitMs?: number }
}
interface Side extends MeasuredSide { values: ProfileValues }
interface Running { job: BetterJob; abort: AbortController; done: Promise<void> }
/** Ended by the user or by something more important. The sentence is for the user. */
class Ended extends Error {}

const KEEP = 30, SAFE = 'Your settings are as they were before.'
const EMPTY: Look = { found: [], lastAt: null, notes: [], plan: null, next: null }
/** What was put away or tried, so it doesn't come again. */
const REMEMBER = 500, SHOWN = 40

/** Measures profiles and tries changes. The settings in use are never touched before the user says yes, so whatever happens on the way, the old ones are still there. */
export class Workshop {
  #o: WorkshopOptions
  #now: Running | null = null
  #trial: Trial | null
  #trialOf: string | null
  #problem: string | null = null
  #problemOf: 'measure' | 'look' | null = null
  #measured: Measurement[]
  #look: Look
  #known: string[]
  #clock: NodeJS.Timeout | null = null

  constructor(o: WorkshopOptions) {
    this.#o = o
    this.#measured = o.preferences.keep<Measurement[]>('measured') ?? []
    this.#look = { ...EMPTY, ...o.preferences.keep<Look>('look') }
    this.#known = o.preferences.keep<string[]>('known') ?? []
    const kept = o.preferences.keep<{ trial: Trial; profileId: string }>('trial')
    this.#trial = kept?.trial ?? null
    this.#trialOf = kept?.profileId ?? null
    if (this.#trial?.state === 'running') this.#set({ ...this.#trial, state: 'failed', why: `The app or the computer stopped in the middle of the trial. ${SAFE}` })
  }

  state(): BetterState { return structuredClone({ job: this.#now?.job ?? null, trial: this.#trial, problem: this.#problem, ...(this.#problemOf ? { problemOf: this.#problemOf } : {}), measured: this.#measured, look: { ...this.#look, found: this.#look.found.map((b) => { const { get, bytes, ...rest } = b; return get && !this.#o.here(get, b.change) ? b : rest }) } }) }
  /** The engine belongs to a measurement right now. */
  get measuring(): boolean { return !!this.#now && this.#now.job.kind !== 'look' }
  /** Only after everything else is ready. */
  start(): void { const every = this.#o.every ?? 30_000; if (every) { this.#clock = setInterval(() => void this.tick(), every); this.#clock.unref() } }
  async close(): Promise<void> { if (this.#clock) clearInterval(this.#clock); await this.stop('The app was closed.') }
  #tell(): void { this.#o.onChange(this.state()) }
  #set(t: Trial | null): void { this.#trial = t; this.#o.preferences.keep('trial', t && { trial: t, profileId: this.#trialOf }) }

  /** Ends what runs, and waits until it is over. */
  async stop(why = 'You stopped it.'): Promise<BetterState> {
    const now = this.#now
    if (now) { now.abort.abort(new Ended(why)); await now.done }
    return this.state()
  }
  /** Somebody wants to use a model now. That goes first. */
  async giveWay(why = 'A message came in, and it goes first.'): Promise<void> { if (this.measuring) await this.stop(why) }

  #name(id: string): string { return this.#o.models().find((m) => m.id === id)?.name ?? 'A model that is gone' }
  #side(modelId: string, profileId: string | null, values: ProfileValues, profile: string): Side {
    if (modelId.startsWith('@')) throw new Error('This model runs outside the app, so its settings can\'t be measured here.')
    if (!this.#o.models().some((m) => m.id === modelId)) throw new Error('This model is not on your computer. Download it first.')
    return { profileId, profile, modelId, model: this.#name(modelId), engine: '', values }
  }
  checkFree(): void {
    if (this.#now) throw new Error(this.#now.job.kind === 'look' ? 'The app is looking for something better right now. Wait until it is done, or stop it.' : 'A measurement is running already. Wait for it to finish or stop it.')
    if (this.#o.measuringElsewhere?.()) throw new Error('A measurement is running already. Wait for it to finish.')
    if (this.#o.busy()) throw new Error('Wait for the current answer to finish first.')
  }
  /** One thing at a time, in the background. */
  begin(kind: BetterJob['kind'], of: number, work: (signal: AbortSignal, step: (text: string) => void) => Promise<void>, failed: (why: string) => void, cleanup?: () => Promise<void>, raceModelId?: string): BetterState {
    this.checkFree()
    const abort = new AbortController(), job: BetterJob = { ...(raceModelId ? { raceModelId } : {}), kind, step: 'Getting ready', done: 0, of, startedAt: new Date().toISOString() }
    let first = true
    const step = (text: string): void => { job.step = text; if (!first) job.done = Math.min(job.done + 1, of); first = false; this.#tell() }
    const now: Running = { job, abort, done: Promise.resolve() }
    this.#now = now
    this.#problem = this.#problemOf = null
    now.done = (async () => {
      try { await work(abort.signal, step) } catch (e) { failed(abort.signal.aborted ? message(abort.signal.reason) : message(e)) }
      // The model was loaded for the measurement, maybe with other settings. Nobody should go on with it by accident.
      if (cleanup) await cleanup().catch((e) => failed(message(e)))
      else if (kind !== 'look') await this.#o.rig.unload().catch(() => {})
      this.#now = null
      this.#tell()
    })()
    this.#tell()
    return this.state()
  }

  /** A measurement whose caller waits for both the answer and cleanup. */
  async withMeasurement<T>(of: number, work: (rig: Rig, signal: AbortSignal, step: (text: string) => void, limits: WorkshopOptions['limits']) => Promise<T>, cleanup: (rig: Rig) => Promise<void>, raceModelId?: string): Promise<T> {
    let result!: T
    let failure: string | undefined
    this.begin('measure', of, async (signal, step) => {
      result = await work(this.#o.rig, signal, step, this.#o.limits)
      signal.throwIfAborted()
    }, (why) => { failure ??= why }, () => cleanup(this.#o.rig), raceModelId)
    const { done, abort } = this.#now!
    await done
    if (failure !== undefined) throw new Error(failure)
    abort.signal.throwIfAborted()
    return result
  }

  async #measure(a: Side, b: Side | null, signal: AbortSignal, step: (text: string) => void): Promise<Measurement> {
    const runs: Numbers[] = [], order = b ? [a, b, a] : [a]
    let size: Size | null = null
    // Two profiles have names. Only a trial has a before and a change.
    const called = (side: Side): string => (b?.profileId ? side.profile : side === a ? 'as it is now' : 'with the change')
    for (const [i, side] of order.entries()) {
      step(b ? `Run ${i + 1} of 3: ${called(side)}` : 'Measuring')
      try {
        const r = await run(this.#o.rig, side, size, signal, this.#o.limits)
        side.engine = this.#o.engine()
        size = r.size
        runs.push(r.numbers)
      } catch (e) {
        if (signal.aborted) throw e
        // It matters which of the two failed.
        throw new Error(b?.profileId ? `${side.profile}: ${message(e)}` : b ? `${side === b ? 'It failed with the change' : 'It failed with the settings as they are, before anything was changed'}: ${message(e)}` : message(e), { cause: e })
      }
    }
    const compared = b ? compare(runs as [Numbers, Numbers, Numbers]) : undefined, shown = ({ values: _, ...s }: Side): MeasuredSide => s
    const m: Measurement = { id: randomUUID(), at: new Date().toISOString(), a: shown(a), ...(b ? { b: shown(b) } : {}), runs, ...(compared ? { compared } : {}), summary: compared ? tell(compared, runs[0]!.tasks) : alone(runs[0]!) }
    this.#measured = [m, ...this.#measured].slice(0, KEEP)
    this.#o.preferences.keep('measured', this.#measured)
    return m
  }

  /** By hand: one profile, or two against each other. */
  async measure({ modelId, profileId, against }: { modelId: string; profileId?: string; against?: string }): Promise<BetterState> {
    const { profiles } = this.#o, one = profileId ?? profiles.inUse
    if (against === one) throw new Error('Choose two different profiles.')
    const side = (id: string): Side => this.#side(modelId, id, profiles.values(id), profiles.name(id))
    const a = side(one), b = against ? side(against) : null
    for (const s of [a, b]) { const p = s && await this.#o.problem(s.values, s.modelId); if (p) throw new Error(b ? `${s.profile}: ${p}` : p) }
    const before = JSON.stringify(a.values)
    return this.begin('measure', b ? 3 : 1, async (signal, step) => {
      const m = await this.#measure(a, b, signal, step)
      if (one === profiles.inUse && JSON.stringify(profiles.values()) === before) this.#o.learn(modelId, m.runs.at(-1)!)
    }, (why) => { this.#problem = why; this.#problemOf = 'measure' })
  }

  /** The change goes into a copy, and the copy is measured against the profile in use. */
  async try(change: Change): Promise<BetterState> {
    this.checkFree()
    if (this.#trial?.state === 'ready') throw new Error('Say yes or no to the last trial first.')
    const { profiles } = this.#o, values = profiles.values(), next = changed(values, change), here = this.#o.models(), id = profiles.inUse
    if (change.kind === 'engine' && !this.#o.engines().some((e) => e.id === change.engineId)) throw new Error('This engine is not on your computer. Download it first.')
    const lines = differences(values, next, profiles.naming())
    if (!lines.length) throw new Error('That is how it is set already.')
    const there = (m: string | null): string | null => here.find((x) => x.id === m)?.id ?? null, main = there(values.mainModelId) ?? here[0]?.id ?? null
    const was = change.kind === 'setting' ? change.modelId : change.kind === 'model' && change.as === 'small' ? there(values.smallModelId) : main
    const becomes = change.kind === 'engine' ? main : change.modelId
    if (!becomes) throw new Error('There is no model on your computer to try it with.')
    const copy = this.#side(becomes, null, next, 'Trial')
    // Without a model in this place there is nothing to compare with, so the new one is measured alone.
    const a = was && (was !== becomes || change.kind !== 'model') ? this.#side(was, id, values, profiles.name()) : copy, b = a === copy ? null : copy
    const problem = await this.#o.problem(next, becomes)
    if (problem) throw new Error(problem)
    this.checkFree()
    const trial: Trial = { id: randomUUID(), change: structuredClone(change), what: lines.map((l) => `${l.what}: ${l.b}. Before: ${l.a}.`).join(' '), startedAt: new Date().toISOString(), state: 'running' }
    this.#trialOf = id
    // On the disk before anything is loaded, so the next start knows of it, whatever happens.
    this.#set(trial)
    return this.begin('trial', b ? 3 : 1, async (signal, step) => { const measurement = await this.#measure(a, b, signal, step); this.#set({ ...trial, state: 'ready', measurement }) }, (why) => this.#set({ ...trial, state: 'failed', why: `${why} ${SAFE}` }))
  }
  async keep(): Promise<BetterState> {
    const t = this.#trial, { profiles } = this.#o
    if (t?.state !== 'ready') throw new Error('There is no finished trial.')
    this.checkFree()
    if (profiles.inUse !== this.#trialOf) throw new Error('Another profile is in use now than the one this was tried with. Go back to that one first.')
    const c = t.change
    if (c.kind === 'engine' ? !this.#o.engines().some((e) => e.id === c.engineId) : !this.#o.models().some((m) => m.id === c.modelId)) throw new Error('What was tried is no longer on your computer.')
    await profiles.take(c, t.what)
    const m = t.measurement!, side = m.b ?? m.a
    this.#o.learn(side.modelId, m.runs[m.b ? 1 : 0]!)
    this.#know(idOf(keyOf(c)))
    this.#look.found = this.#look.found.map((b) => (b.change && keyOf(b.change) === keyOf(c) ? { ...b, taken: true as const } : b))
    this.#save()
    this.#set(null)
    this.#tell()
    return this.state()
  }
  drop(): BetterState {
    if (this.#trial?.state === 'running') throw new Error('The trial is still running. Stop it first.')
    // Measured and turned down. One that failed for another reason may come again.
    if (this.#trial?.state === 'ready') this.#away(idOf(keyOf(this.#trial.change)))
    this.#set(null)
    this.#tell()
    return this.state()
  }

  #save(): void { this.#o.preferences.keep('look', this.#look) }
  #know(id: string): void { if (!this.#known.includes(id)) this.#known = [...this.#known, id].slice(-REMEMBER); this.#o.preferences.keep('known', this.#known) }
  #away(id: string): void { this.#know(id); this.#look.found = this.#look.found.filter((b) => b.id !== id); this.#save() }
  dropFound(id: string): BetterState {
    if (!this.#look.found.some((b) => b.id === id)) throw new Error('This suggestion is no longer there.')
    this.#away(id)
    this.#tell()
    return this.state()
  }
  plan(plan: LookPlan | null): BetterState {
    const now = this.#at()
    if (plan) { const wrong = wrongTimes(plan.when, now) ?? this.#o.unable(plan.modelId); if (wrong) throw new Error(wrong) }
    this.#look = { ...this.#look, plan, next: plan && (nextTime(plan.when, now)?.toISOString() ?? null) }
    this.#save()
    this.#tell()
    return this.state()
  }
  #at(): Date { return this.#o.now?.() ?? new Date() }
  /** Looks at the clock. When the app was closed at that time, or something else goes on, it begins as soon as it can. */
  async tick(): Promise<void> {
    const { plan, next } = this.#look, now = this.#at()
    if (!plan || !next || next > now.toISOString() || this.#now || this.#o.busy() || this.#o.may?.() === false) return
    // The next time is written down first, so a look that brings the app down doesn't come again at each start.
    this.#look = { ...this.#look, next: nextTime(plan.when, now)?.toISOString() ?? null }
    this.#save()
    try { this.look(plan) } catch (e) { this.#problem = message(e); this.#problemOf = 'look'; this.#tell() }
  }

  /** Looks for something better. What it finds are suggestions: nothing is fetched or changed. */
  look({ modelId, effort }: { modelId: string; effort: Effort }, byUser = false): BetterState {
    const problem = this.#o.unable(modelId)
    if (problem) throw new Error(problem)
    return this.begin('look', STEPS, async (signal, step) => {
      const { found, notes } = await look(this.#o.look, async (form) => {
        const say = async (text: string): Promise<string> => { try { return await this.#o.ask({ modelId, effort }, SYSTEM, text, form.room, signal) } catch (e) { signal.throwIfAborted(); throw new ModelFailed(message(e), { cause: e }) } }
        return form.read(await say(form.text)) ?? form.read(await say(`${form.text}\n\n${form.again}`))
      }, new Set(this.#known), signal, step, byUser)
      const ids = new Set(found.map((b) => b.id)), engine = found.some((b) => b.kind === 'engine')
      // Of several newer engines only the newest is of use.
      const never = this.#o.look.noEngineNews?.() ?? false
      const old = this.#look.found.filter((b) => !ids.has(b.id) && !this.#known.includes(b.id) && !((engine || never) && b.kind === 'engine'))
      this.#look = { ...this.#look, found: [...found, ...old].slice(0, SHOWN), notes, lastAt: this.#at().toISOString() }
      this.#save()
    }, (why) => { this.#problem = why; this.#problemOf = 'look' })
  }
}
