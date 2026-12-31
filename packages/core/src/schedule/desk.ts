import type { BesideDesk } from '../app/beside.ts'
import { soon } from './tools.ts'
import { randomUUID } from 'node:crypto'
import { beginsText, type Begins, BRAND, moment, momentText, LIVE_LIMITS, SCHEDULE_LIMITS, whenText, type Effort, type ModelAdvice, type ResearchSize, type Schedule, type ScheduleCard, type ScheduleInput, type Session, type SessionKind, type TaskKind } from '@app/shared'
import { bytes } from '../util/text.ts'
import { named } from '../app/pick.ts'
import { watchName } from '../connect/services.ts'
import type { Schedules } from './schedules.ts'

export interface DeskOptions {
  schedules: Schedules
  session: Session
  /** Every model that could be used, also those elsewhere. */
  models: () => { id: string; name: string }[]
  /** How much a model can think here. */
  efforts: (modelId: string) => Effort[]
  advise: (what: { kind: SessionKind; folder: boolean; work?: TaskKind; hard: boolean }) => Promise<ModelAdvice>
  now?: () => Date
}
/** What begins it, in words. */
export const wakesBy = (b: Begins, all: () => Schedule[] = () => []): string => beginsText(b, b.kind === 'service' ? watchName(b.service, b.what) ?? '' : b.kind === 'after' ? all().find((x) => x.id === b.id)?.title ?? '' : '')
/** What the AI of a run may do about its own schedule. */
export interface OwnDesk { wake(i: { at?: string; in_minutes?: number; why: string }): string; tell(says: string): string; sheet(): string; write(text: string): string }
export interface Asked { id?: string; title: string; task: string; when: ScheduleInput['when']; kind?: SessionKind; /** Left out: by where it runs. */ work?: TaskKind; hard: boolean; model?: string; same?: boolean; missed?: ScheduleInput['missed']; /** Left out: as it was, or what fits. */ effort?: Effort; /** Left out: as it was. */ research?: ResearchSize | null; /** Something else than the clock begins it. Left out: as it was. */ begins?: Begins; also?: Begins[]; quietly?: boolean; rest?: boolean }

/** The schedules, as one chat gets to use them. */
export class ScheduleDesk {
  #o: DeskOptions
  constructor(options: DeskOptions) { this.#o = options }
  now(): Date { return this.#o.now?.() ?? new Date() }

  find(id: string): Schedule {
    const all = this.#o.schedules.list(), found = all.filter((s) => s.id.startsWith(id.trim().toLowerCase()))
    if (found.length !== 1 || id.trim().length < 4) throw new Error(all.length ? `There is no such job with the id ${id}. There are:\n${this.list()}` : 'Nothing is done by itself yet.')
    return found[0]!
  }

  /** The folder a command of this schedule would run in: the one it has, else the one of this chat. */
  folder(id?: string): string | null { const old = id ? this.find(id) : null; return old?.folder ?? this.#o.session.folder ?? null }

  /** Works out everything the model left open. */
  async card(a: Asked): Promise<ScheduleCard> {
    const { session } = this.#o, old = a.id ? this.find(a.id) : null, kind = a.kind ?? (a.research ? 'chat' : old?.kind ?? session.kind)
    const folder = kind === 'chat' ? null : old?.folder ?? session.folder
    const advice = await this.#o.advise({ kind, folder: !!folder, ...(a.work ? { work: a.work } : {}), hard: a.hard }), wish = a.model ? named(this.#o.models(), a.model) : null
    const known = [advice.best, ...advice.others].find((p) => p?.modelId === wish?.id)
    const pick = wish ? { modelId: wish.id, name: wish.name, effort: known?.effort ?? advice.best?.effort ?? 'low', why: 'The model you asked for.' } : advice.best
    if (!pick) throw new Error(`There is no model that could do this.${advice.lighter ? ` ${advice.lighter.name} is in the store, ${bytes(advice.lighter.bytes)}. Tell the user.` : ''}`)
    const able = this.#o.efforts(pick.modelId), effort = a.effort ?? (old?.modelId === pick.modelId && able.includes(old.effort) ? old.effort : pick.effort)
    if (a.effort && !able.includes(a.effort)) throw new Error(`${pick.name} doesn't have this step of thinking. It has: ${able.join(', ')}.`)
    // A card shows times, and this one has none.
    const theirs = (b: Begins): boolean => !['page', 'program', 'event', 'back', 'check', 'service'].includes(b.kind)
    if ((old?.begins && theirs(old.begins)) || (a.also && old?.also?.some(theirs))) throw new Error('The user chose what starts this job. They change it themselves, under Bots.')
    const same = kind === session.kind
    const schedule: ScheduleInput = {
      title: a.title, task: a.task, when: a.when, kind, folder, modelId: pick.modelId, effort, permission: old?.permission ?? (same ? session.permission : 'ask-risky'),
      web: old?.web ?? session.web, into: a.same === undefined ? old?.into ?? 'new' : a.same ? 'same' : 'new', missed: a.missed ?? old?.missed ?? (a.when.kind === 'minutes' ? 'skip' : 'run'),
      // Whoever sets it up does it, and one that is there stays with whom it has.
      ...(old ? (old.botId ? { botId: old.botId } : {}) : session.botId ? { botId: session.botId } : {}),
      ...(a.begins ?? old?.begins ? { begins: a.begins ?? old!.begins! } : {}),
      ...((a.also ?? old?.also)?.length ? { also: a.also ?? old!.also! } : old?.also ? { also: null } : {}),
      ...(a.quietly ?? old?.quietly ? { quietly: true as const } : { quietly: null }), ...(a.rest ?? old?.rest ? { rest: true as const } : { rest: null }),
      research: a.research !== undefined ? a.research : kind === 'chat' ? old?.research ?? null : null,
      // The user chose what may leave this computer, so a task from this chat keeps to it.
      ...(old ? { pair: pick.modelId === old.modelId ? old.pair ?? null : null } : session.pair && pick.modelId === session.modelId ? { pair: session.pair } : {}),
    }
    const next = this.#o.schedules.check(schedule)
    return { id: old?.id ?? randomUUID(), old: !!old, schedule, next: next?.toISOString() ?? null, why: pick.why, lighter: wish ? null : advice.lighter }
  }

  /** The user agreed. `instead` is what they made of it first. */
  set(card: ScheduleCard, instead?: ScheduleInput): string {
    const { schedules, session } = this.#o, schedule = instead ?? card.schedule, s = card.old ? schedules.change(card.id, { ...schedule, research: schedule.research ?? null }) : schedules.add(schedule, { id: card.id, madeIn: { id: session.id, title: session.title } })
    return `${card.old ? 'Changed' : 'Set up'}: ${this.#line(s)}${instead ? '\nThe user changed something before they agreed, so tell them these times and this model, not yours.' : ''}\nIt runs while ${BRAND.name} is open on this computer.${card.lighter && schedule.modelId === card.schedule.modelId ? `\nA lighter model that would do for this is in the store: ${card.lighter.name}, ${card.lighter.why} Say so in one sentence.` : ''}`
  }
  /** What the user is told at that time, without a model. */
  remind(text: string, when: ScheduleInput['when'], beside?: BesideDesk, now = this.now()): string {
    const { schedules, session } = this.#o, title = text.length > 70 ? `${text.slice(0, 69).trimEnd()}…` : text
    const s = schedules.add({ title, task: text, when, remind: true, kind: 'chat', folder: null, modelId: session.modelId ?? 'none', effort: 'off', permission: 'read-only', web: false, into: 'new', missed: 'run', ...(session.botId ? { botId: session.botId } : {}) }, { madeIn: { id: session.id, title: session.title } })
    const left = s.next ? Date.parse(s.next) - now.getTime() : 0
    const countdown = s.when.kind === 'once' && left > 0 && left <= LIVE_LIMITS.countdown && beside?.open()
    if (countdown && beside) beside.pinLive(text, { kind: 'countdown', scheduleId: s.id, from: now.toISOString(), until: s.next! })
    return `Set: "${text}", ${whenText(s.when, now)}, next ${momentText(new Date(s.next!), now)} (id ${s.id.slice(0, 6)}). The user sees these words at that time while ${BRAND.name} is open on this computer, or as soon as it is open again. They find it under Bots.${countdown ? ' A countdown stands beside the chat. To stop it, take it away there.' : ''}`
  }
  /** A timer that still counts was taken away from beside the chat. Whether there was one to stop. */
  stop(id: string): boolean {
    const { schedules } = this.#o, s = schedules.has(id) ? schedules.get(id) : null
    if (!s?.remind || !s.next) return false
    schedules.remove(id)
    return true
  }
  /** For the AI of a run of this schedule, about that schedule alone. null: there is none any more. */
  run(id: string): OwnDesk | null {
    const { schedules } = this.#o
    return !schedules.has(id) ? null : {
      sheet: () => schedules.get(id).sheet ?? 'The sheet is empty.',
      write: (text) => (schedules.sheet(id, text).sheet ? 'Written. The next run reads it first.' : 'The sheet is empty now.'),
      tell: (says) => {
        const words = says.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()
        if (!words || words.length > SCHEDULE_LIMITS.says) throw new Error(`Say it in 1 to ${SCHEDULE_LIMITS.says} letters.`)
        return schedules.tell(id, words) ?? 'The user was told.'
      },
      wake: (i) => {
        // "in an hour" where a time was asked for.
        const far = i.at === undefined ? null : soon(i.at), at = far ? undefined : i.at, in_minutes = far ?? i.in_minutes, why = i.why
        if ((at === undefined) === (in_minutes === undefined)) throw new Error('Say when: either at or in_minutes, one of the two.')
        const now = this.now(), m = at === undefined ? null : /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)/.exec(at.trim())
        if (at !== undefined && (!m || Number.isNaN(moment(m[1]!, m[2]!).getTime()))) throw new Error('Write the time like 2026-12-29T17:30.')
        const when = m ? moment(m[1]!, m[2]!) : new Date(now.getTime() + in_minutes! * 60_000), words = why.replace(/\s+/g, ' ').trim()
        schedules.wake(id, when, words)
        return `You will wake ${momentText(when, now)}, and read why: ${words}`
      },
    }
  }
  list(): string { const all = this.#o.schedules.list(); return all.length ? all.map((s) => `- ${this.#line(s)}`).join('\n') : 'Nothing is done by itself yet.' }
  async act(what: 'pause' | 'resume' | 'remove' | 'run', s: Schedule): Promise<string> {
    const { schedules } = this.#o
    if (what === 'remove') { schedules.remove(s.id); return `Removed "${s.title}". The chats of its runs are still there.` }
    if (what === 'run') { await schedules.run(s.id); return `"${s.title}" is running now, in a chat of its own.` }
    // Turning one on again is saying yes to its command.
    if (what === 'resume' && [s.begins, ...s.also ?? []].some((b) => b?.kind === 'check')) throw new Error('This one runs a command, so only the user turns it on again, under Bots.')
    return `${what === 'pause' ? 'Paused' : 'On again'}: ${this.#line(schedules.change(s.id, { on: what === 'resume' }))}`
  }

  #line(s: Schedule): string {
    const now = this.now(), last = s.runs[0]
    const also = (s.also ?? []).map((b) => ` Also: ${wakesBy(b, () => this.#o.schedules.list())}.`).join('')
    return `"${s.title}" (id ${s.id.slice(0, 6)}): ${s.begins ? wakesBy(s.begins, () => this.#o.schedules.list()) : whenText(s.when, now)}.${also} ${s.begins ? (s.on ? 'Turned on' : 'Turned off') : s.next ? `Next ${momentText(new Date(s.next), now)}` : s.on ? 'No time left' : 'Turned off'}.${s.remind ? ' A reminder, no model runs.' : ''} Model: ${this.#o.models().find((m) => m.id === s.modelId)?.name ?? 'gone'}. Thinking: ${s.effort}. ${s.wake ? `It set itself to wake ${momentText(new Date(s.wake.at), now)}: ${s.wake.why}. ` : ''}${s.missed === 'run' ? 'A missed run is made up as soon as the computer is back, unless the next one is due by then' : 'A missed run is left out'}.${s.research ? ` Each run is a ${s.research} research with a report.` : ''}${last ? ` Last run ${momentText(new Date(last.at), now)}: ${last.state === 'needs-you' ? 'waits for the user' : last.state}${last.why ? `, ${last.why}` : ''}.` : ''}${s.problem ? ` ${s.problem}` : ''}`
  }
}
