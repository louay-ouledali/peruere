import type { DatabaseSync } from 'node:sqlite'
import { EFFORTS } from '@app/shared'
import type { ConnectedModel, Effort, Group, GroupMember, GroupWay, Where } from '@app/shared'
import type { Answer, Extras, Turn } from '../engine/engine.ts'
import type { Limits } from './limits.ts'
import { perAnswer } from './prices.ts'
import type { Target } from './connector.ts'
import { broken, Refused, sentWith, type OnDelta } from './wire.ts'

/** What is written down about a group. */
interface SavedGroup { id: string; name: string; way: GroupWay; waits: boolean; members: string[] }
interface GroupsOptions {
  db: DatabaseSync
  limits: Limits
  /** A model of a connection, or null when it is gone. */
  model: (modelId: string) => ConnectedModel | null
  nameOf: (connectionId: string) => string
  company: (connectionId: string) => boolean
  /** How many tokens this is for that model, roughly. */
  count: (modelId: string, turns: Turn[], extras: Extras) => number
  /** Asks this one model, without waiting when it is busy. */
  ask: (t: Target, turns: Turn[], effort: Effort, onDelta: OnDelta, signal: AbortSignal, extras: Extras) => Promise<Answer>
  silence?: number
  /** A model on this computer needs its memory for itself. */
  makeRoom: (modelId: string) => Promise<void>
  onChange: () => void
}

const HEAD = '@group/'
export const isGroup = (modelId: string): boolean => modelId.startsWith(HEAD)
/** When a server doesn't say how much its model can hold. */
export const UNKNOWN_WINDOW = 32_768
/** Room for the answer itself, at least. */
const ANSWER = 1_024
/** Below this there is no room to work in. */
const LEAST_WINDOW = 12_000
/** A limit per minute is worth waiting for. Longer only when the user wants it. */
const SHORT = 120_000
/** A company that says nothing for so long has forgotten the question. Models in the user's own house may need longer to read. */
const SILENCE = 5 * 60_000
/** Which model a piece of work is with. More than this many at once has nobody. */
const MARKS = 500

/** Several models behind one name: whoever still can answers the next step. */
export class Groups {
  #o: GroupsOptions
  #all = new Map<string, SavedGroup>()
  /** Which model answers the steps of one message. */
  #marks = new Map<string, string>()
  /** Whose turn it was, to go round fairly. */
  #turns = new Map<string, number>()
  #turn = 0
  #waiting = new Map<string, Set<{ until: number }>>()

  constructor(options: GroupsOptions) {
    this.#o = options
    options.db.exec('CREATE TABLE IF NOT EXISTS model_groups (id TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT')
    for (const { value } of options.db.prepare('SELECT value FROM model_groups ORDER BY rowid').all() as { value: string }[]) { const g = JSON.parse(value) as SavedGroup; this.#all.set(g.id, g) }
  }

  list(): Group[] {
    return [...this.#all.values()].map((g) => {
      const until = [...(this.#waiting.get(g.id) ?? [])].map((w) => w.until)
      return { id: g.id, modelId: HEAD + g.id, name: g.name, way: g.way, waits: g.waits, members: g.members.map((id) => this.#member(id)), waiting: until.length ? new Date(Math.min(...until)).toISOString() : null }
    })
  }
  #member(modelId: string): GroupMember {
    const m = this.#o.model(modelId), at = modelId.indexOf('/'), connectionId = modelId.slice(1, at)
    const now = m ? this.#o.limits.now(modelId) : { state: 'gone' as const, why: 'The provider no longer offers it.', until: null }
    return { modelId, label: m?.label ?? modelId.slice(at + 1), connectionId, connection: this.#o.nameOf(connectionId), where: m?.where ?? 'cloud', contextMax: m?.contextMax ?? null, ...now, ...this.#o.limits.rooms(modelId), today: this.#o.limits.answers(modelId) }
  }
  has(modelId: string): boolean { return this.#models(this.#all.get(modelId.slice(HEAD.length))).length > 0 }
  #get(modelId: string): SavedGroup { const g = this.#all.get(modelId.slice(HEAD.length)); if (!g) throw new Error('This group no longer exists. Choose another model.'); return g }
  #models(g: SavedGroup | undefined): ConnectedModel[] { return g?.members.map((id) => this.#o.model(id)).filter((m) => m !== null) ?? [] }
  members(modelId: string): ConnectedModel[] { return this.#models(this.#get(modelId)) }

  /** The group as one model: the farthest place, the largest window, the highest price. */
  model(modelId: string): ConnectedModel {
    const g = this.#get(modelId), all = this.#models(g), efforts = EFFORTS
    if (!all.length) throw new Error('No model of this group is there any more. Put one in under Cloud models.')
    const prices = all.map((m) => m.price), dear = prices.includes(null) ? null : prices.reduce((a, b) => (perAnswer(b!) > perAnswer(a!) ? b : a))
    return {
      id: modelId, connectionId: 'group', name: g.id, label: g.name, where: (['cloud', 'network', 'here'] as Where[]).find((w) => all.some((m) => m.where === w))!, contextMax: Math.max(...all.map(windowOf)),
      efforts: efforts.filter((e) => all.some((m) => m.efforts.includes(e))), tools: all.some((m) => m.tools), sees: all.some((m) => m.sees), price: dear, priceFrom: dear ? 'list' : null, bytes: null, shown: true, group: all.length,
    }
  }
  models(): ConnectedModel[] { return [...this.#all.keys()].filter((id) => this.has(HEAD + id)).map((id) => this.model(HEAD + id)) }
  /** One of them uses the memory of this computer, so the group takes turns with the app's own engine. */
  here(modelId: string): boolean { return this.members(modelId).some((m) => m.where === 'here') }
  holds(modelId: string, contexts: number[]): { contextTokens: number; members: number }[] { const all = this.members(modelId); return contexts.map((contextTokens) => ({ contextTokens, members: all.filter((m) => windowOf(m) >= contextTokens).length })) }

  save({ id, ...wanted }: { id?: string; name: string; way: GroupWay; waits: boolean; members: string[] }): void {
    if (id !== undefined && !this.#all.has(id)) throw new Error('This group no longer exists.')
    const name = wanted.name.trim(), members = [...new Set(wanted.members)]
    if (!name) throw new Error('Give the group a name.')
    if ([...this.#all.values()].some((g) => g.id !== id && g.name.toLowerCase() === name.toLowerCase())) throw new Error('There is a group with this name already.')
    if (!members.length) throw new Error('Put at least one model into the group.')
    const before = id === undefined ? [] : this.#all.get(id)!.members
    for (const m of members) if (isGroup(m)) throw new Error('A group can\'t be in a group.'); else if (!before.includes(m) && !this.#o.model(m)) throw new Error('One of these models is no longer connected.')
    // The name is in the id, so that an old session still shows it when the group is gone.
    const own = id ?? `${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 24) || 'group'}-${crypto.randomUUID().slice(0, 4)}`
    this.#write({ id: own, name, way: wanted.way, waits: wanted.waits, members })
  }
  #write(g: SavedGroup): void {
    this.#all.set(g.id, g)
    this.#o.db.prepare('INSERT INTO model_groups VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').run(g.id, JSON.stringify(g))
  }
  remove(id: string): void {
    if (!this.#all.delete(id)) throw new Error('This group no longer exists.')
    this.#o.db.prepare('DELETE FROM model_groups WHERE id = ?').run(id)
  }
  wake(id: string, modelId: string): void {
    const g = this.#get(HEAD + id)
    if (!g.members.includes(modelId)) throw new Error('This model is not in the group.')
    this.#o.limits.wake(modelId)
  }
  /** A connection is gone, and its models with it. */
  without(connectionId: string): void {
    for (const g of this.#all.values()) { const left = g.members.filter((m) => !m.startsWith(`@${connectionId}/`)); if (left.length !== g.members.length) this.#write({ ...g, members: left }) }
  }

  // Asking

  async chat(t: Target, turns: Turn[], effort: Effort, onDelta: OnDelta, signal: AbortSignal, extras: Extras): Promise<Answer> {
    const g = this.#get(t.modelId), need = new Map<string, { tokens: number; extras: Extras }>(), places: string[] = []
    const pictures = turns.some((x) => x.pictures?.length), limits = this.#o.limits
    const fits = (m: ConnectedModel, n: number): boolean => n + ANSWER <= windowOf(m) && !limits.tooSmall(m.id, n + ANSWER / 2)
    /** What this one gets. Where all the tools don't fit, those that are seldom needed stay out. */
    const given = (m: ConnectedModel): { tokens: number; extras: Extras } => {
      let g = need.get(m.id)
      if (g) return g
      g = { tokens: this.#o.count(m.id, turns, extras), extras }
      if (extras.tools && extras.spare && !fits(m, g.tokens)) { const less = { ...extras, tools: extras.tools.filter((x) => !extras.spare!.has(x.function.name)) }; g = { tokens: this.#o.count(m.id, turns, less), extras: less } }
      need.set(m.id, g)
      return g
    }
    const tokens = (m: ConnectedModel): number => given(m).tokens
    const able = (m: ConnectedModel): boolean => (!extras.tools || m.tools) && (!pictures || m.sees) && fits(m, tokens(m))
    /** Said no to exactly this request, so asking it again is of no use. */
    const no = new Set<string>()
    let tried = new Set<string>(), again = new Set<string>(), waited = 0, first: unknown, empty: Answer | null = null
    for (;;) {
      signal.throwIfAborted()
      const all = this.#models(this.#all.get(g.id) ?? g).filter((m) => able(m) && !no.has(m.id)), m = this.#next(g, t.sessionId, turns, all.filter((x) => !tried.has(x.id) && limits.now(x.id, tokens(x)).state === 'ready'))
      if (!m) {
        const back = all.map((x) => ({ x, until: limits.now(x.id, tokens(x)).until })).filter((r) => r.until !== null).map((r) => ({ x: r.x, at: Date.parse(r.until!) })).sort((a, b) => a.at - b.at)[0]
        if (empty && !back) return empty
        const wait = back ? Math.max(0, back.at - Date.now()) + 250 : 0
        if (!back || waited + wait > SHORT) {
          // Someone with a smaller window is still free. The chat can shorten the conversation and go on with them.
          const holds = Math.max(0, ...this.#models(g).filter((x) => !no.has(x.id) && !tried.has(x.id) && (!extras.tools || x.tools) && (!pictures || x.sees) && !able(x) && limits.now(x.id).state === 'ready').map((x) => limits.atOnce(x.id, windowOf(x))))
          if (holds >= LEAST_WINDOW) throw Object.assign(this.#nobody(g, back ?? null, first, { turns: Math.max(0, ...this.#models(g).map(tokens)), pictures, tools: !!extras.tools }), { holds })
        }
        if (back && (g.waits || waited + wait <= SHORT)) { await this.#wait(g.id, wait, signal); waited += wait; tried = new Set(); again = new Set(); continue }
        throw this.#nobody(g, back ?? null, first, { turns: Math.max(0, ...this.#models(g).map(tokens)), pictures, tools: !!extras.tools })
      }
      const quiet = new AbortController()
      const watches = m.where === 'cloud' || this.#o.company(m.connectionId)
      const still = (): NodeJS.Timeout | undefined => watches ? setTimeout(() => quiet.abort(), this.#o.silence ?? SILENCE) : undefined
      let said = false, waiting = false, clock: NodeJS.Timeout | undefined
      const drop = (): void => {
        if (waiting) onDelta({ before: undefined })
        if (said) onDelta({ again: true })
      }
      try {
        if (m.where === 'here') await this.#o.makeRoom(m.id)
        clock = still()
        const a = await this.#o.ask({ ...t, modelId: m.id, contextTokens: Math.min(t.contextTokens, windowOf(m)) }, turns, effort, (d) => {
          waiting = d.before !== undefined
          if (!waiting) { said = true; clearTimeout(clock); clock = still() }
          onDelta(d)
        }, AbortSignal.any([signal, quiet.signal]), given(m).extras)
        const by = `${m.label} at ${this.#o.nameOf(m.connectionId)}`, sentTo = [...new Set([...places, ...(a.stats.sentTo ?? [])])]
        const whole: Answer = { ...a, stats: { ...a.stats, by: [by], ...(sentTo.length ? { sentTo } : {}) } }
        if (a.text.trim() || a.calls.length || a.cut) return whole
        // Small free models sometimes say nothing at all. Another one may.
        places.push(...(a.stats.sentTo ?? []))
        empty ??= whole
        no.add(m.id)
        drop()
      } catch (thrown) {
        places.push(...sentWith(thrown))
        const e = quiet.signal.aborted && !signal.aborted ? broken(new Refused(`${this.#o.nameOf(m.connectionId)} said nothing for several minutes.`, 0)) : thrown
        if (e !== thrown) limits.failed(m.id, e as Refused)
        if (signal.aborted || (e instanceof Refused && e.declined)) throw e
        drop()
        first ??= e
        if (e instanceof Refused && e.rest?.kind === 'large') need.delete(m.id)
        // It takes less at once than was asked for. Now that this is known, a shorter answer may fit.
        if (e instanceof Refused && e.rest?.kind === 'large' && e.rest.most && !again.has(m.id) && !limits.tooSmall(m.id, tokens(m) + ANSWER / 2)) { again.add(m.id); continue }
        if (e instanceof Refused && e.rest && e.rest.kind !== 'large') tried.add(m.id); else no.add(m.id)
      } finally { clearTimeout(clock) }
    }
  }
  /** Whose turn it is, out of those that can. */
  #next(g: SavedGroup, sessionId: string, turns: Turn[], ready: ConnectedModel[]): ConnectedModel | null {
    if (!ready.length) return null
    if (g.way === 'order') return ready[0]!
    // The steps of one message stay with one model: it knows what it was doing, and a provider that remembers the beginning reads it faster and cheaper.
    const mark = `${g.id} ${sessionId} ${turns.findLast((x) => x.role === 'user')?.content.slice(0, 200) ?? ''}`, same = ready.find((m) => m.id === this.#marks.get(mark))
    const m = same ?? ready.reduce((a, b) => ((this.#turns.get(b.id) ?? 0) < (this.#turns.get(a.id) ?? 0) ? b : a))
    if (!same) {
      this.#turns.set(m.id, ++this.#turn)
      this.#marks.delete(mark)
      this.#marks.set(mark, m.id)
      if (this.#marks.size > MARKS) this.#marks.delete(this.#marks.keys().next().value!)
    }
    return m
  }
  async #wait(id: string, ms: number, signal: AbortSignal): Promise<void> {
    const mine = { until: Date.now() + ms }, all = this.#waiting.get(id) ?? new Set()
    this.#waiting.set(id, all.add(mine))
    this.#o.onChange()
    try {
      // A computer that slept in between goes on right after it wakes up, so it looks at the clock now and then.
      while (Date.now() < mine.until) await new Promise<void>((done, stop) => {
        const over = (): void => { clearTimeout(clock); stop(signal.reason as Error) }
        const clock = setTimeout(() => { signal.removeEventListener('abort', over); done() }, Math.min(30_000, Math.max(1, mine.until - Date.now())))
        if (signal.aborted) over(); else signal.addEventListener('abort', over, { once: true })
      })
    } finally { all.delete(mine); this.#o.onChange() }
  }
  /** Why nobody of the group can answer, and what helps. */
  #nobody(g: SavedGroup, back: { x: ConnectedModel; at: number } | null, first: unknown, need: { turns: number; pictures: boolean; tools: boolean }): Refused {
    const all = this.#models(g)
    if (back) return Object.assign(new Refused(`All models of ${g.name} are at their limit right now. The first one can go on ${when(back.at)}: ${back.x.label} at ${this.#o.nameOf(back.x.connectionId)}.`, 429))
    if (first instanceof Refused) return Object.assign(new Refused(`No model of ${g.name} could answer. ${first.message}`, first.status, first.limit), first.unsent ? { unsent: true as const } : {})
    if (first) return new Refused(`No model of ${g.name} could answer. ${first instanceof Error ? first.message : ''}`.trim(), 0)
    if (!all.length) return new Refused(`No model of ${g.name} is there any more. Put one in under Cloud models.`, 404)
    const stuck = all.map((m) => this.#o.limits.now(m.id)).find((n) => n.state === 'stuck')
    if (need.pictures && !all.some((m) => m.sees)) return new Refused(`No model of ${g.name} can look at pictures.`, 400)
    if (need.tools && !all.some((m) => m.tools)) return new Refused(`No model of ${g.name} can use tools.`, 400)
    if (stuck) return new Refused(`No model of ${g.name} can answer now. ${stuck.why}`, 401)
    return new Refused(`This conversation has grown to about ${Math.ceil(need.turns / 1_000)}K tokens, and no model of ${g.name} takes that much at once. Shorten the conversation, or put a model with a larger window into the group.`, 413)
  }
}
const windowOf = (m: ConnectedModel): number => m.contextMax ?? UNKNOWN_WINDOW
/** "at 09:00", "tomorrow at 09:00", "on 1 January at 09:00". */
export function when(at: number, now = Date.now()): string {
  const d = new Date(at), clock = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }), days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86_400_000)
  return at - now < 90_000 ? `in ${Math.max(1, Math.round((at - now) / 1_000))} seconds` : days <= 0 ? `at ${clock}` : days === 1 ? `tomorrow at ${clock}` : `on ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })} at ${clock}`
}
