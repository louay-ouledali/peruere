import type { StoreCard } from '@app/shared'
import type { ReadLive } from '../app/live.ts'
import type { BesideDesk } from '../app/beside.ts'
import { randomInt } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { AskAnswer, AccountBack, AccountNote, ChatFile, Hit, Decision, EventBody, PermissionLevel, Planning, Push, WebFound } from '@app/shared'
import { notice, onHold, type Said as Words } from '../accounts/asked.ts'
import { cardOf, guard, kindOf, type AccountSide, type Who } from '../accounts/guard.ts'
import { leaks, leakSays } from '../accounts/leak.ts'
import { factsOf, wholeLife } from '../accounts/repo.ts'
import type { AccountStep } from '../accounts/steps.ts'
import { hideSure } from '../mix/keys.ts'
import { ChatRestoreFailed, Halted, type Call } from '../engine/engine.ts'
import type { Undo } from '../parts.ts'
import { message } from '../util/text.ts'
import type { FileDesk } from '../files/desk.ts'
import type { TeamDesk } from '../team/team.ts'
import type { OwnDesk, ScheduleDesk } from '../schedule/desk.ts'
import type { ResearchDesk } from '../research/research.ts'
import type { WebDesk } from '../web/desk.ts'
import type { Crew } from '../mix/tools.ts'
import type { AppDesk } from '../app/desk.ts'
import type { ServiceDesk } from '../connect/connect.ts'
import { SERVICE_TOOL_NAMES } from '../connect/services.ts'
import type { Hub, Plan } from '../github/hub.ts'
import type { WorkDesk } from '../work/desk.ts'
import { Errors, OFFLINE } from './errors.ts'
import { isFile, rule, weigh, writesPlan, type Wish } from './gate.ts'
import type { Verdict } from './command.ts'
import type { Kept } from './kept.ts'
import type { RunDesk } from '../terminal/runs.ts'
import { notesFor } from './notes.ts'
import type { Place } from './place.ts'
import type { Rules } from './rules.ts'
import type { Ran, Shell } from './run.ts'
import { lacksLogin, run, shorten } from './run.ts'
import type { Desk } from '../control/control.ts'
import type { Picture } from '../control/types.ts'
import { COMPUTER } from './rules.ts'
import { Repeats } from './repeats.ts'
import { sum, toolInstructions, toolPurpose, understand, type Doing } from './tools.ts'
import { nextStep } from './recovery.ts'
import { current } from '../web/tools.ts'

export interface HandsOptions {
  /** It waits for the user from now on. */
  onAsk?: () => void
  sessionId: string
  messageId: string
  /** Writes into the log, as long as the session exists. */
  write: (body: EventBody) => void
  /** null in a session that has no folder. */
  place: Place | null
  /** Where the commands of this chat start. Without it always in the top folder. */
  kept?: Kept
  /** Commands the user can answer, and servers. */
  runs?: RunDesk
  /** The tools this session has. */
  names?: string[]
  desk?: Desk
  files?: FileDesk
  /** Knows what teammates work on. Missing when this project has no team. */
  team?: TeamDesk
  /** The tasks that run at set times. */
  schedules?: ScheduleDesk
  own?: OwnDesk
  research?: ResearchDesk
  web?: WebDesk
  github?: Hub
  services?: ServiceDesk
  /** The light half of a pair, for the strong one. */
  crew?: Crew
  /** The app itself. */
  app?: AppDesk
  /** The list of tasks. */
  work?: WorkDesk
  beside?: BesideDesk
  readLive?: ReadLive
  /** The message of the user that is being answered. */
  asked?: string
  screenSeen?: (day?: string) => string
  /** Something was left out of what this model read, so it can't write it down again. A sentence when this input holds such a gap. */
  gap?: (input: string) => string | null
  /** Who decides about steps in the user's accounts. `by` is the member of a group that made the call, `others`: another model may take over here. */
  accounts?: { side: AccountSide; who: (by?: string) => Who; words: () => Words; others: boolean }
  /** After a command: what is new on this computer, for the model. */
  after?: (command: string, output: string, kind: Shell['kind']) => Promise<string>
  /** For a command that installs something: what the user is asked, or why it can't be done. */
  installing?: (command: string, kind: Shell['kind']) => Promise<{ why: string } | { no: string } | null>
  /** Why a command must not run at all: the user turned one of its programs off, or it runs a script straight from the web. */
  off?: (command: string, kind: Shell['kind']) => string | null
  /** Keeps a picture and gives back its id. */
  keep?: (p: Picture) => string
  shell: Shell
  rules: Rules
  undo: Undo | null
  signal: AbortSignal
  /** Asked again for every call, so a change by the user counts at once. */
  level: () => PermissionLevel
  /** Plan mode, asked again for every call too. `wrote`: this is the plan now. */
  planning?: { now: () => Planning | null; wrote: (path: string) => void }
  /** Skills the user turned on, read in place of a file. */
  skills?: (root: string, name: string, input: string) => ReturnType<typeof understand> | null
  /** Checks changed files with the tools of the project. */
  errors?: Errors
  /** The plan that is being carried out. Only the app ticks its tasks. */
  plan?: string
  /** Runs a check of a plan, see `Doing.strict`. */
  strict?: boolean
  max: number
  /** The map of the project, for under a list of its files. */
  overview?(): string
  seen: Map<string, string>
  say: (d: Push['tool.output']) => void
  help: Doing['help']
}
/** `instead`: the user changed what they agreed to. */
interface Said { decision: Decision; note?: string; instead?: unknown; /** The command as the user changed it. */ command?: string; /** The model that shall do it. */ hand?: string }
export type Answered = Omit<Said, 'decision' | 'note'>
/** Nothing on this computer is touched. */
const FREE: Verdict = { risk: 'read', runs: false, why: null, keys: [] }
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789'
/** Nine letters and digits: the one form every chat template takes. */
export const callId = (): string => Array.from({ length: 9 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')

/** Carries out what the model asks for: looks at it, asks the user if needed, saves the files, runs it, and writes each part into the log first. */
export class Hands {
  #o: HandsOptions
  /** How often each failure came back in this answer. */
  #failures = new Map<string, number>()
  /** How often each command ended with an error. */
  #broken = new Map<string, number>()
  #repeats = new Repeats()
  /** Notes of parts of the project that this answer has heard. */
  #told = new Set<string>()
  #waiting = new Map<string, { answer: (a: Said) => void; always: boolean; other?: string }>()
  /** Kinds of steps this model has looked at once more in this answer. */
  #looked = new Set<string>()
  /** Commands with code the app can't read through that wanted a sign-in. The next time the user is asked whether they may have it. */
  #locked = new Set<string>()
  /** A step was held back, so the model shall think before it goes on. Asking takes it back. */
  #held = false
  get held(): boolean { const h = this.#held; this.#held = false; return h }
  /** The user wants this model to do the step. */
  hand: string | null = null
  constructor(options: HandsOptions) { this.#o = options }

  /** The same command failed twice, or the same call brought the same three times: this model gets no further alone. */
  get trouble(): 'tests' | 'same' | null { return Math.max(0, ...this.#broken.values()) >= 2 ? 'tests' : this.#repeats.most >= 3 || Math.max(0, ...this.#failures.values()) >= 3 ? 'same' : null }
  /** The model fails the same way or makes the same call again and again, so more tries will not help. */
  get stuck(): boolean { return this.#repeats.stuck || Math.max(0, ...this.#failures.values()) >= 5 }

  /** What a command means, and that one of these programs is turned off. */
  #weigh(wish: Parameters<typeof weigh>[0], place: Place, kind: Shell['kind']): Verdict {
    const v = weigh(wish, place, kind), off = wish.command !== undefined && !v.never ? this.#o.off?.(wish.command, kind) ?? null : null
    return off ? { ...v, never: off } : v
  }
  /** It waits for the user. */
  get asks(): boolean { return this.#waiting.size > 0 }
  /** The user's answer. */
  answer(id: string, decision: Decision, note?: string, more: Answered = {}): void {
    const w = this.#waiting.get(id)
    if (!w) throw new Error('This question was already answered.')
    if (decision === 'always' && !w.always) throw new Error('This has to be asked every time.')
    if (more.hand && more.hand !== w.other) throw new Error('This model can\'t take over here.')
    this.#waiting.delete(id)
    w.answer({ decision, note, ...more })
  }

  /** `share` is how many calls came together: they share the room for output. */
  async use(asked: Call, share: number, by?: string): Promise<void> {
    // From here on it has the name of today, also in the log.
    const call: Call = { ...asked, ...current(asked.tool, asked.input, this.#o.names) }
    const { write, sessionId, messageId, place, shell, rules, undo, signal, kept } = this.#o
    const end: { of?: { folder: string; note: string } } = {}
    let back: AccountBack | undefined, plan: Plan | undefined
    let cards: StoreCard[] | undefined
    /** The pictures are there, only the model for the words is not: the call failed, and what it made is still the user's. */
    let restoreError: ChatRestoreFailed | Halted | undefined
    let did = '', picture: string | undefined, made: ChatFile[] | undefined, found: WebFound | undefined, began: { id: string; title: string } | undefined, fact: number | undefined, hits: Hit[] | undefined
    const done = (ok: boolean, output: string, blocked = false): void => {
      if (!ok) {
        // Times and addresses differ from run to run. The rest of the message tells whether it is the same failure.
        const key = `${call.tool} ${call.input} ${output.replace(/[\d.]+/g, '#')}`
        const times = (this.#failures.get(key) ?? 0) + 1
        this.#failures.set(key, times)
        if (times > 1 && !blocked) output += `\n[The same failure, now ${times} times. Your last change did not reach the cause. Before you change anything else, go through the failing case in words: take its real values, follow the code line by line, and find the first value that is wrong.]`
        if (!output.includes('\nNext: ')) output += `\n${nextStep(blocked, call.tool, this.#o.asked, this.#o.names?.map((name) => toolPurpose(name)))}`
      }
      write({ type: 'tool.done', callId: call.id, ok, output, ...(picture ? { picture } : {}), ...((ok || restoreError) && made?.length ? { files: made } : {}), ...(ok && found ? { web: found } : {}), ...(ok && cards?.length ? { store: cards } : {}), ...(ok && hits?.length ? { hits } : {}), ...(ok && began ? { session: began } : {}), ...(ok && fact ? { fact } : {}), ...(end.of && kept?.noted ? { folder: end.of.folder } : {}), ...(ok && did ? { did } : {}), ...(ok && back ? { back } : {}) })
    }
    /** Not done, and no mistake either. */
    const hold = (output: string): void => { this.#held = true; write({ type: 'tool.done', callId: call.id, ok: false, held: true, output: `${output}\nNext: review the reason above and take only the permitted next step it describes.` }) }
    const max = Math.max(1_500, Math.floor(this.#o.max / share))

    const { desk } = this.#o
    let known, verdict: Verdict, spot, wish: Wish, line, no, agreed: unknown, instead: unknown, mustAsk = false, changed = '', below: string | undefined
    try {
      const gap = this.#o.gap?.(call.input)
      if (gap) {
        write({ type: 'tool.asked', callId: call.id, messageId, tool: call.tool, input: call.input.slice(0, 2_000), risk: 'read', summary: 'A call that did not work' })
        return done(false, gap, true)
      }
      const instructions = toolInstructions(call.tool, call.input, this.#o.names ?? [], this.#o.services?.words()[call.tool])
      if (instructions) {
        write({ type: 'tool.asked', callId: call.id, messageId, tool: call.tool, input: call.input, risk: 'read', summary: 'Get the fields for this tool' })
        return done(true, instructions)
      }
      known = (place && this.#o.names?.includes(call.tool) !== false ? this.#o.skills?.(place.root, call.tool, call.input) : null) ?? understand(call.tool, call.input, this.#o.names)
      if (known.tool.judge) {
        if (!desk) throw new Error('This chat doesn\'t use pages and programs.')
        await desk.control.take(desk)
        const j = await known.tool.judge(known.input, { desk, always: rules.of(COMPUTER), app: this.#o.app })
        verdict = j.verdict; line = j.line; no = j.no
        wish = { tool: call.tool }
        spot = null
      } else if (known.tool.settle) {
        const s = await known.tool.settle(known.input, { schedules: this.#o.schedules, research: this.#o.research, app: this.#o.app, services: this.#o.services })
        verdict = s.why === undefined ? FREE : { risk: 'risky' as const, runs: false, why: s.why, keys: null }
        spot = null; wish = { tool: call.tool }; line = s.line; agreed = s.show; mustAsk = !!s.always
      } else if (known.tool.plan) {
        plan = await known.tool.plan(known.input, { place, signal, web: this.#o.web, github: this.#o.github, services: this.#o.services })
        verdict = plan.verdict; line = plan.line; no = plan.no; spot = null; wish = { tool: call.tool }
      } else if (known.tool.free) {
        verdict = FREE; spot = null; wish = { tool: call.tool }
        line = known.tool.line(known.input, (p) => p)
      } else {
        if (!place) throw new Error('This chat has no folder, so there are no files to work with.')
        wish = { tool: call.tool, ...known.tool.wish(known.input) }
        if (wish.command !== undefined) wish.from = kept?.now(place) ?? place.root
        verdict = this.#weigh(wish, place, shell.kind)
        spot = wish.path === undefined ? null : place.look(wish.path)
        if (this.#o.plan && verdict.risk !== 'read' && isFile(wish, place, this.#o.plan)) no = 'This file is the plan that is being carried out, and only the app and the user change it. So this was not done. Do your task, and write in your report what should change in the plan.'
        line = known.tool.line(known.input, (p) => place.look(p).shown)
        if (wish.from !== undefined && wish.from !== place.root) { below = place.look(wish.from).shown; line += ` (in ${below})` }
        if (wish.command !== undefined && this.#locked.has(`${wish.from}\n${wish.command}`) && !verdict.account && !verdict.never) {
          const at = 'GitHub', step: AccountStep = { deed: 'change', wants: 'change', at, what: 'Runs code of this project with your sign-in at GitHub. The app can\'t see what it does there.', did: 'Ran code of this project with your sign-in at GitHub.', names: [], unsure: true }
          verdict = { ...verdict, account: [step], rest: { ...verdict } }
          this.#looked.add(kindOf(step))
        }
      }
    } catch (e) {
      write({ type: 'tool.asked', callId: call.id, messageId, tool: call.tool, input: call.input.slice(0, 2_000), risk: 'read', summary: 'A call that didn\'t work' })
      return done(false, message(e))
    }
    const { tool } = known
    let { input } = known
    const control = tool.judge && desk
    const saves = !control && (!tool.free || plan?.writes) && place && verdict.risk !== 'read' && (!spot || spot.inside)
    // In plan mode nothing but the plan changes, whatever this session may do otherwise.
    const planning = this.#o.planning?.now() ?? null, ours = !!planning && !!place && !control && !tool.free && writesPlan(wish, place, planning)
    const level = planning ? 'read-only' as const : this.#o.level()
    const home = control || !place ? COMPUTER : place.root
    // The same words in another folder are another call.
    const what = wish.from !== undefined && wish.from !== place!.root ? `${call.tool} in ${wish.from}` : call.tool
    const already = no ? null : this.#repeats.before(what, call.input)
    const { accounts } = this.#o, steps = !no && !already && accounts ? verdict.account : undefined
    let ruling = no || already || verdict.never ? 'go' as const : rule(level, steps ? verdict.rest! : verdict, control ? desk.granted(rules.of(home)) : rules.of(home), ours)
    if (mustAsk && !no && !already) ruling = 'ask'
    // "Always" would mean nothing at a level that asks every time.
    let always = verdict.keys?.length && level !== 'ask-always' ? verdict.keys : undefined, card, gone: string[] = []
    if (steps && ruling !== 'refuse') {
      const who = accounts!.who(by), words = accounts!.words(), facts = place ? factsOf(place.root) : [], notes: AccountNote[] = [...(plan?.notes ?? [])]
      for (const s of steps) for (const n of notice(s, words, facts)) if (!notes.some((x) => x.text === n.text)) notes.push(n)
      if (place && steps.some((s) => s.wants === 'publish') && wholeLife(place.root)) notes.push({ text: `This would put ${path.basename(place.root) || place.root} online, a folder that holds everything of yours and not one project.` })
      if (place && level !== 'read-only') {
        const leak = await leaks(steps, place, wish.command ?? (plan?.commits ? 'commit' : ''))
        gone = leak.found
        if (!leak.whole) notes.push({ text: 'The app could not look through everything for keys and passwords.' })
      }
      const allowed = steps.every((s) => accounts!.side.allowed(who, s)), kinds = steps.map(kindOf), alone = ruling === 'go' && level !== 'ask-always' && !steps.some((s) => s.final || s.unsure || s.asks)
      const g = gone.length ? 'go' : guard({ level, class: who.class, steps, notes, allowed, looked: kinds.every((k) => this.#looked.has(k)) })
      if (g === 'look') {
        for (const k of kinds) this.#looked.add(k)
        write({ type: 'tool.asked', callId: call.id, messageId, tool: call.tool, input, risk: verdict.risk, summary: line })
        return hold(onHold(notes))
      }
      if (g === 'refuse' || g === 'ask') ruling = g
      if (ruling === 'ask') { card = cardOf(plan?.files ? steps.map((s, n) => (n ? s : { ...s, files: plan!.files! })) : steps, notes, who, accounts!.others ? accounts!.side.other(who) : null); if (plan?.words) card.words = plan.words; always = alone ? kinds : undefined }
    }
    // Something new on this computer is asked about every time, and the installer says what it is, not the model.
    let asks: string | null = null
    if (wish.command !== undefined && !no && !already && !verdict.never && ruling !== 'refuse') {
      const f = await this.#o.installing?.(wish.command, shell.kind)
      if (f && 'no' in f) no = f.no
      else if (f) { asks = f.why; ruling = 'ask'; always = undefined }
    }
    // Judged already. From here on it counts as what it does, so nobody takes it for a change.
    if (plan?.reads) verdict = { ...verdict, risk: 'read' }
    const reason = asks ? asks : steps ? (ruling === 'ask' ? verdict.rest!.why : null) : verdict.why
    const why = reason && spot && !spot.inside && verdict.risk !== 'read' && call.tool !== 'read_file' ? `${reason} Undo can't bring it back.` : reason
    // What the question is about comes to the front first, so the user sees it when they are asked.
    if (control && tool.before && !no && ruling === 'ask') try { await tool.before(input, { desk, always: rules.of(COMPUTER) }) } catch { /* it can be answered without */ }
    write({ type: 'tool.asked', callId: call.id, messageId, tool: call.tool, input: agreed ?? input, risk: verdict.risk, summary: line, ...(why ? { why } : {}), ...(below ? { folder: below } : {}), ...(ruling === 'ask' ? { needsYou: true, ...(always ? { always } : {}), ...(card ? { account: card } : {}) } : {}) })

    if (no) return done(false, no, true)
    if (verdict.never) return done(false, verdict.never, true)
    if (gone.length) return done(false, leakSays(gone), true)
    if (already) return done(already.ok, already.output)
    if (ruling === 'refuse') {
      write({ type: 'tool.answered', callId: call.id, decision: 'no', by: 'rule' })
      if (planning) return done(false, `Plan mode is on, so this was not done. ${place ? `You may look at everything here, and write only the plan: ${planning.path ?? 'one new file, plans/<short-name>.md'}.` : 'You may only look, and write the plan as a file for the user.'} Put into the plan what has to be done. The user starts it.`, true)
      return done(false, control ? 'This chat may only look, so this was not done. Tell the user what they could do instead.' : 'This chat may only read, so this was not done. Tell the user what you would change instead.', true)
    }
    // A change that gets in a teammate's way waits, and the user isn't asked about it first.
    const { team } = this.#o
    const shared = !!team && !!place && !control && !tool.free && verdict.risk !== 'read' && (!spot || spot.inside)
    const held = (): string | null => (shared ? team.check(call.tool, spot ? path.relative(place.root, spot.full).replaceAll('\\', '/') : undefined) : null)
    const wait = held()
    if (wait) return done(false, wait)
    if (ruling === 'ask') {
      const a = await this.#ask(call.id, !!always, card?.other?.modelId)
      if (!a) return done(false, 'Stopped before it ran.', true)
      if (a.hand) {
        write({ type: 'tool.answered', callId: call.id, decision: 'no', by: 'user', note: `${card!.other!.name} does it instead` })
        this.hand = a.hand
        return hold('(From the app: this was not done yet. The user wants you to do this step. Look whether it is what they asked for and whether every detail is right, then make the call.)')
      }
      if (a.decision === 'always') { if (steps) { const who = accounts!.who(by); for (const s of steps) accounts!.side.allow(who, s) } else rules.add(home, always!) }
      instead = a.instead
      if (control) await desk.control.forgive()
      write({ type: 'tool.answered', callId: call.id, decision: a.decision, by: 'user', ...(a.note ? { note: a.note } : {}), ...(mustAsk && Array.isArray(a.instead) ? { answers: a.instead as AskAnswer[] } : {}) })
      if (a.decision === 'no' && steps) return done(false, `The user didn't want this step${a.note ? `, and wrote: ${a.note}` : ''}. It was not done. Don't try it in another way. Go on with the rest of what they asked for.`, true)
      if (a.decision !== 'no' && steps && a.command !== undefined && wish.command !== undefined && a.command.trim() !== wish.command) {
        // The user wrote it, so nobody asks again. What never happens still never happens.
        const command = a.command.trim()
        wish = { ...wish, command }
        verdict = this.#weigh(wish, place!, shell.kind)
        if (verdict.never) return done(false, verdict.never, true)
        input = { ...input as object, command } as never
        changed = `[The user changed the command, and this one ran: ${command}]\n`
      }
      // Files may have come in while the question was open.
      if (steps && place && verdict.account) { const { found } = await leaks(verdict.account, place, wish.command ?? (plan?.commits ? 'commit' : '')); if (found.length) return done(false, leakSays(found), true) }
      if (a.decision === 'no') {
        const said = `The user said no${a.note ? `, and wrote: ${a.note}` : ''}. This was not done. Don't try to get the same result in another way. Go on without it, or ask what they want instead.`
        return done(false, said + this.#repeats.ran(what, call.input, false, said, false), true)
      }
    }

    // The question may have been open for an hour.
    const now = ruling === 'ask' ? held() : null
    if (now) return done(false, now)

    // Whoever agrees to a site, a program or its unknown buttons agrees for the whole session, and the question says so. What is asked every time has no keys.
    if (control && ruling === 'ask' && always) desk.allow(always)
    else if (control && verdict.keys) desk.allow(verdict.keys.filter((k) => /^(site|program|start):/.test(k)))

    // The files are saved first. If that isn't possible, nothing is changed.
    const only = spot ? [spot.shown] : undefined
    let before: string | null = null
    if (saves && undo) {
      try {
        const s = await undo.snapshot(place.root, only)
        const skipped = only && s.skipped.find((x) => x.path === only[0])
        if (skipped) return done(false, `The app can't save this file first, so it didn't change it: ${skipped.why}`)
        before = s.id
      } catch (e) { return done(false, `The app couldn't save the files first, so nothing was changed: ${message(e)}`) }
      write({ type: 'tool.saved', callId: call.id, before })
    }
    let ok = true, output: string, set = ''
    const since = Date.now(), { errors } = this.#o
    /** A file of the project that is written now. What the project has for such files runs after it. */
    const writes = errors && place && spot?.inside && !planning && (call.tool === 'write_file' || call.tool === 'edit_file') ? spot.full : null
    // The same look at it as at a command of the model. It never runs where the user would be asked.
    const look = (command: string, from: string): Verdict => this.#weigh({ tool: 'run_command', command, from }, place!, shell.kind)
    const may = (command: string, from: string): boolean => { const v = look(command, from); return !v.never && !v.account && rule(level, v, rules.of(place!.root)) === 'go' }
    const start = (command: string, from: string, seconds: number, stop: AbortSignal): Promise<Ran> => run(command, from, { seconds, signal: stop, shell, env: OFFLINE, ...(look(command, from).runs ? { signedOut: true } : {}) })
    try {
      if (signal.aborted) return done(false, 'Stopped before it ran.', true)
      // While a question is open, a folder can become a link to somewhere else. So everything is looked at once more, right before it happens.
      if (control) {
        // Only what was asked before counts as agreed. A button that got another name meanwhile is another button.
        const now = await tool.judge!(input, { desk, always: rules.of(COMPUTER), app: this.#o.app })
        if (now.no || now.line !== line || (now.verdict.risk === 'risky' && now.verdict.why !== verdict.why)) return done(false, now.no ?? 'It changed since it was looked at, so nothing was done. Look again first.', !!now.no)
        desk.control.say(line)
      } else if (tool.plan) {
        const now = await tool.plan(input, { place, signal, web: this.#o.web, github: this.#o.github, services: this.#o.services })
        if (now.no || now.line !== line || now.verdict.why !== verdict.why || said(now) !== said(plan!)) return done(false, now.no ?? 'It changed since it was looked at, so nothing was done. Make the call again.', !!now.no)
      } else if (!tool.free) {
        if (wish.from !== undefined && kept && kept.now(place!) !== wish.from) return done(false, 'The folder in which commands start changed since this was looked at, so nothing was done. Make the call again.')
        const again = this.#weigh(wish, place!, shell.kind)
        if (again.risk !== (verdict.rest ?? verdict).risk && again.risk !== verdict.risk || again.why !== verdict.why || (spot && place!.look(wish.path!).full !== spot.full)) return done(false, 'Something about this place changed since it was looked at, so nothing was done. Look again first.')
      }
      const was = writes && existsSync(writes) ? readFileSync(writes) : null
      output = await tool.run(input, { place: place!, ...(this.#o.asked ? { asked: this.#o.asked } : {}), ...(wish.from !== undefined ? { from: wish.from, ended: (said: string | null) => { end.of = kept?.ended(place!, wish.from!, said, wish.command!) } } : {}), desk, files: this.#o.files, storeCards: (shown) => { cards = shown }, team, schedules: this.#o.schedules, ...(this.#o.own ? { own: this.#o.own } : {}), research: this.#o.research, web: this.#o.web, github: this.#o.github, services: this.#o.services, agreedTo: ruling === 'ask', back: (b) => { back = b }, signedOut: verdict.runs && !verdict.account, ...(this.#o.strict ? { strict: true } : {}), crew: this.#o.crew, app: this.#o.app, ...(this.#o.beside ? { beside: this.#o.beside } : {}), ...(this.#o.readLive ? { readLive: this.#o.readLive } : {}), ...(this.#o.screenSeen ? { screenSeen: this.#o.screenSeen } : {}), ...(this.#o.work ? { work: this.#o.work } : {}), ...(this.#o.runs ? { runs: this.#o.runs } : {}), callId: call.id, agreed, instead, always: rules.of(COMPUTER), picture: (p) => { picture = this.#o.keep?.(p) }, shell, signal, max, ...(this.#o.overview ? { overview: this.#o.overview } : {}), seen: this.#o.seen, say: (text) => this.#o.say({ sessionId, callId: call.id, text }), help: this.#o.help })
      // Before the files are saved again, so one step back takes both.
      if (writes && !signal.aborted) {
        const { seen } = this.#o, t = await errors!.tidy.after(place!, writes, was, may, (command, from, seconds) => start(command, from, seconds, signal)).catch(() => null)
        // Whoever knew the file knows it still: what changed is told.
        if (t) { set = t.said; if (t.text !== undefined && t.wrote !== undefined && seen.get(writes) === sum(t.wrote)) seen.set(writes, sum(t.text)) }
      }
      if (ours && planning && planning.path === null) this.#o.planning!.wrote(path.relative(place!.root, spot!.full).replaceAll('\\', '/'))
      made = this.#o.files?.given()
      found = this.#o.web?.given()
      began = this.#o.app?.given()
      hits = this.#o.app?.hits()
      fact = this.#o.app?.noted()
      if (verdict.account && certain(verdict.account, wish.command)) did = verdict.account.map((s) => s.did).join(' ')
    } catch (e) {
      ok = false; output = message(e)
      if (e instanceof ChatRestoreFailed || e instanceof Halted) { restoreError = e; made = this.#o.files?.given() }
      if (call.tool === 'run_command' && !signal.aborted) { const c = String((input as { command?: unknown }).command); this.#broken.set(c, (this.#broken.get(c) ?? 0) + 1) }
    }
    finally {
      if (before !== null && undo && place) {
        const after = await undo.snapshot(place.root, only).catch((e: unknown) => { console.error('undo:', message(e)); return null })
        if (after) write({ type: 'tool.saved', callId: call.id, before, after: after.id })
      }
    }
    if (call.tool === 'run_command') {
      // Whatever a program prints, no key of the user goes to a model.
      output = changed + hideSure(output)
      if (!ok && verdict.runs && !verdict.account && wish.command !== undefined && lacksLogin(output)) {
        this.#locked.add(`${wish.from}\n${wish.command}`)
        output += '\n[This command runs code the app can\'t read through, so it ran without the sign-ins of the user, and it wanted one. If the user asked for what it does, make exactly the same call again: the app then asks them whether it may have the sign-in. Don\'t look for a way around it.]'
      }
      if (end.of) output += end.of.note
      if (this.#o.after && !signal.aborted) output += await this.#o.after(wish.command ?? '', output, shell.kind).catch(() => '')
    }
    if (call.tool === 'github' || call.tool === 'servers' || SERVICE_TOOL_NAMES.includes(call.tool)) output = hideSure(output)
    this.#o.web?.heard(call.tool, call.input, ok ? output : '', verdict.risk)
    const written = input as { new_text?: unknown; text?: unknown; more?: { new_text?: unknown }[] }
    const news = shared && ok ? team.news([written.new_text, written.text, ...(Array.isArray(written.more) ? written.more.map((c) => c.new_text) : [])].filter((t) => typeof t === 'string').join('\n')) : ''
    // A picture says in words only that it is there, so equal words mean nothing.
    const short = shorten(output, max + 500), again = picture ? '' : this.#repeats.ran(what, call.input, ok, short, verdict.risk !== 'read' || !!known.tool.settle)
    let faults = set
    if (writes && ok && !signal.aborted) faults += await errors!.after(place!, writes, may, start, signal).catch(() => '')
    if (ok && spot?.inside && !planning && (call.tool === 'write_file' || call.tool === 'edit_file') && FOR_PAGES.test(spot.full) && !signal.aborted) {
      this.#pages = true
      if (this.#o.desk) faults += await this.#o.desk.changed(since, rules.of(COMPUTER)).catch(() => '')
      const server = !this.#served && this.#o.desk && this.#o.names?.includes('open') && !this.#o.desk.hasOwn ? this.#o.runs?.shows?.()[0] : undefined
      if (server) { this.#served = true; faults += `\n[${server.name} says it is at ${server.address}. When the change is complete, open that address. You then see the result and get the errors the page reports.]` }
    }
    // Once in each answer, so it is still there after notes took the place of older steps. A small window has less room for it.
    if (ok && place && spot?.inside && (call.tool === 'read_file' || call.tool === 'write_file' || call.tool === 'edit_file')) faults += notesFor(place, spot.shown, this.#told, Math.min(4_000, Math.floor(max / 3)))
    done(ok, short + again + news + hideSure(faults + (errors?.late() ?? '')))
    if (restoreError) throw restoreError
  }

  /** Files of a page were changed since the last time this was asked. */
  #pages = false
  #served = false
  /** Before an answer ends: what the open page of the user's own project reports, and how it looks. null when no file of a page was changed. */
  async lastLook(sees: boolean): Promise<{ text: string; picture?: Picture } | null> {
    if (!this.#pages || !this.#o.desk || this.#o.signal.aborted) return null
    this.#pages = false
    return this.#o.desk.finally(sees, this.#o.rules.of(COMPUTER)).catch(() => null)
  }

  #ask(id: string, always: boolean, other?: string): Promise<Said | null> {
    const { signal } = this.#o
    return new Promise((resolve) => {
      if (signal.aborted) return resolve(null)
      const stop = (): void => { this.#waiting.delete(id); resolve(null) }
      signal.addEventListener('abort', stop, { once: true })
      this.#waiting.set(id, { always, ...(other ? { other } : {}), answer: (a) => { signal.removeEventListener('abort', stop); resolve(a) } })
      this.#o.onAsk?.()
    })
  }
}
/** Files that a page is made of. */
const FOR_PAGES = /\.(html?|css|scss|sass|less|m?jsx?|cjs|m?tsx?|vue|svelte|astro|svg|json|php|erb|hbs|ejs)$/i
/** What the user agreed to: the same steps with the same files. */
const said = (p: Plan): string => JSON.stringify([p.verdict.account?.map((s) => s.what), p.files])
/** Whether the app may say that it was done. After `;` or `||` a command ends well although one part failed. */
function certain(steps: AccountStep[], command?: string): boolean {
  return !steps.some((s) => s.unsure) && (command === undefined || !/[;|\n]|(?<!&)&(?!&)/.test(command.replace(/"[^"]*"|'[^']*'/g, '')))
}
