import { randomUUID } from 'node:crypto'
import { NIGHT_LIMITS, type AppEvent, type Night, type NightJob, type ScheduleRun } from '@app/shared'
import { message } from '../util/text.ts'

type Job = Omit<NightJob, 'says'> & { messageId?: string }
export type KeptNight = Omit<Night, 'jobs'> & { jobs: Job[] }
export interface NightOptions {
  read: () => KeptNight | null
  write: (n: KeptNight) => void
  onChange: (n: Night) => void
  /** Begins the job in a chat of its own. */
  begin: (job: NightJob) => Promise<{ sessionId: string; messageId: string }>
  /** How its answer stands. null when it is gone. */
  look: (sessionId: string, messageId: string) => (Pick<ScheduleRun, 'state' | 'why'> & { says: string }) | null
  busyIn: (folder: string) => boolean
  stop: (sessionId: string) => void
  /** Lets the graphics card cool down. `stop` ends it early. */
  breathe: (stop: () => boolean) => Promise<void>
  now?: () => Date
  every?: number
}
const CLOSED = 'The app was closed while it worked.'
const FIRST: KeptNight = { on: false, quiet: true, jobs: [] }

/** One job after the other. It goes on only while the user has started it, and never by itself after the app was closed. */
export class NightWork {
  #o: NightOptions
  #n: KeptNight
  #busy = false
  #again = false
  #closed = false
  /** The user stopped all of it while a job was just being begun. */
  #halt = false
  #clock: NodeJS.Timeout | null = null
  constructor(o: NightOptions) { this.#o = o; this.#n = structuredClone(o.read() ?? FIRST) }
  /** Only after everything else is ready. */
  begin(): void {
    if (this.#n.on) { this.#n.on = false; this.#n.ended = this.#now() }
    const open = this.#n.jobs.filter((j) => j.state === 'works' || j.state === 'needs-you')
    this.#settle()
    // The user didn't stop it, so it says what did.
    for (const j of open) if (j.state === 'stopped' && !j.why) j.why = CLOSED
    this.#save()
  }
  close(): void { this.#closed = true; if (this.#clock) clearInterval(this.#clock); this.#clock = null }
  get(): Night { return { ...structuredClone(this.#n), jobs: this.#n.jobs.map(({ messageId, ...j }) => { const says = j.sessionId && messageId && j.state !== 'works' ? this.#o.look(j.sessionId, messageId)?.says : ''; return { ...j, ...(says ? { says } : {}) } }) } }
  /** The chats of the jobs, so their answers know that the card should stay cool. */
  isQuiet(sessionId: string): boolean { return this.#n.on && this.#n.quiet && this.#n.jobs.some((j) => j.sessionId === sessionId && j.state === 'works') }

  add(i: Pick<NightJob, 'text' | 'kind' | 'folder' | 'modelId'>): Night {
    if (this.#n.jobs.length >= NIGHT_LIMITS.jobs) throw new Error(`${NIGHT_LIMITS.jobs} jobs are the most. Take one off the list first.`)
    this.#n.jobs.push({ id: randomUUID(), text: i.text.trim(), kind: i.kind, folder: i.folder, ...(i.modelId ? { modelId: i.modelId } : {}), state: 'waits' })
    return this.#told()
  }
  change(id: string, c: { text?: string; to?: number }): Night {
    const j = this.#open(id), all = this.#n.jobs
    if (c.text !== undefined) j.text = c.text.trim()
    if (c.to !== undefined) { all.splice(all.indexOf(j), 1); all.splice(Math.min(c.to, all.length), 0, j) }
    return this.#told()
  }
  remove(id: string): Night {
    const j = this.#one(id)
    if (j.state === 'works' || j.state === 'needs-you') throw new Error('This job has begun. Stop it in its chat first.')
    this.#n.jobs = this.#n.jobs.filter((x) => x !== j)
    return this.#told()
  }
  start(quiet: boolean, until?: string): Night {
    if (!this.#n.jobs.some((j) => j.state === 'waits')) throw new Error('There is no job that waits.')
    if (until && !(Date.parse(until) > this.#at())) throw new Error('This time is over already.')
    const { jobs } = this.#n
    this.#n = { on: true, quiet, ...(until ? { until } : {}), began: this.#now(), jobs }
    if (!this.#clock) { this.#clock = setInterval(() => this.#soon(), this.#o.every ?? 15_000); this.#clock.unref() }
    this.#soon()
    return this.#told()
  }
  stop(now = false): Night {
    this.#end()
    if (now) this.#halt = true
    if (now) for (const j of this.#n.jobs) if (j.state === 'works' && j.sessionId) this.#o.stop(j.sessionId)
    return this.#told()
  }

  onEvent(e: AppEvent): void {
    if (!['tool.asked', 'tool.answered', 'answer.done', 'answer.failed', 'answer.stopped', 'session.deleted'].includes(e.type) || !this.#n.jobs.some((j) => j.sessionId === e.sessionId)) return
    this.#soon()
  }
  /** Not inside the event itself: the chat has to be through with it first. */
  #soon(): void { setImmediate(() => void this.#go().catch((e: unknown) => console.error('night:', message(e)))) }
  #settle(): boolean {
    let changed = false
    for (const j of this.#n.jobs) {
      if (j.state !== 'works' && j.state !== 'needs-you') continue
      // It is just being begun.
      if (!j.sessionId || !j.messageId) { if (this.#busy) continue; Object.assign(j, { state: 'stopped', why: 'The app was closed while it began.' }); changed = true; continue }
      const s = this.#o.look(j.sessionId, j.messageId), state: Job['state'] = !s ? 'stopped' : s.state === 'running' ? 'works' : s.state === 'needs-you' || s.state === 'done' || s.state === 'failed' ? s.state : 'stopped'
      if (state === j.state) continue
      j.state = state; changed = true
      if (s?.why) j.why = s.why; else if (!s) j.why = 'Its chat was deleted.'; else delete j.why
      if (state !== 'works' && state !== 'needs-you') j.ended = this.#now()
    }
    return changed
  }
  async #go(): Promise<void> {
    if (this.#closed) return
    if (this.#busy) { this.#again = true; return }
    this.#busy = true
    try {
      do {
        this.#again = false
        if (this.#settle()) this.#told()
        if (!this.#n.on) break
        if (this.#n.until && Date.parse(this.#n.until) <= this.#at()) { this.#end(); this.#told(); break }
        if (this.#n.jobs.some((j) => j.state === 'works')) break
        const waits = this.#n.jobs.filter((j) => j.state === 'waits'), asks = this.#n.jobs.filter((j) => j.state === 'needs-you'), next = waits.find((j) => !j.folder || !this.#o.busyIn(j.folder))
        if (!waits.length && !asks.length) { this.#end(); this.#told(); break }
        if (!next) {
          let changed = false
          for (const j of waits) { const why = asks.some((a) => a.folder === j.folder) ? 'Another job in this folder waits for your yes.' : 'Something else is working in this folder.'; if (j.why !== why) { j.why = why; changed = true } }
          if (changed) this.#told()
          break
        }
        if (this.#n.quiet && this.#n.jobs.some((j) => j.sessionId)) {
          await this.#o.breathe(() => !this.#n.on || this.#closed)
          // The user may have changed the list during the break.
          if (!this.#n.on || this.#closed || next.state !== 'waits' || !this.#n.jobs.includes(next)) { this.#again = true; continue }
        }
        // Written down before it begins, so a job that brings the app down doesn't come again.
        Object.assign(next, { state: 'works', began: this.#now() }); delete next.why
        this.#halt = false; this.#told()
        try { Object.assign(next, await this.#o.begin(next)); if (this.#halt && next.sessionId) this.#o.stop(next.sessionId) } catch (e) { Object.assign(next, this.#closed ? { state: 'stopped', why: CLOSED, ended: this.#now() } : { state: 'failed', why: message(e), ended: this.#now() }) }
        this.#told()
        this.#again = true
      } while (this.#again && !this.#closed)
    } finally { this.#busy = false }
  }
  #end(): void { this.#n.on = false; this.#n.ended = this.#now(); if (this.#clock) clearInterval(this.#clock); this.#clock = null; for (const j of this.#n.jobs) if (j.state === 'waits') delete j.why }
  #one(id: string): Job { const j = this.#n.jobs.find((x) => x.id === id); if (!j) throw new Error('This job is no longer on the list.'); return j }
  #open(id: string): Job { const j = this.#one(id); if (j.state !== 'waits') throw new Error('This job has begun already.'); return j }
  #save(): void { this.#o.write(this.#n) }
  #told(): Night { this.#save(); const n = this.get(); if (!this.#closed) this.#o.onChange(n); return n }
  #at(): number { return (this.#o.now?.() ?? new Date()).getTime() }
  #now(): string { return new Date(this.#at()).toISOString() }
}
