import { randomUUID } from 'node:crypto'
import { applyEvent, inSight, kindOf, type AppEvent, type Auto, type Effort, type Message, type Pair, type PermissionLevel, type Planning, type Session, type SessionKind, type Wall } from '@app/shared'
import type { EventLog } from './log.ts'

const FRESH = { effort: 'low' as Effort, contextTokens: 32_768, permission: 'ask-risky' as PermissionLevel, web: true }

/** What changes the line of a session in the list. The words of a message or an answer don't. */
const WHOLE: AppEvent['type'][] = ['session.created', 'session.renamed', 'session.settings', 'session.marked', 'tool.asked', 'research.changed']
const LIST: AppEvent['type'][] = [...WHOLE, 'session.deleted', 'session.forked', 'session.rewound', 'session.returned', 'answer.picked', 'message.user', 'answer.started', 'tool.answered', 'answer.done', 'answer.failed', 'answer.stopped', 'notes.started', 'notes.ended', 'research.changed']
export const changesList = (e: AppEvent): boolean => LIST.includes(e.type) && (e.type !== 'tool.asked' || !!e.needsYou)

/** Sessions as they are now, computed from the log. Nothing here is saved on its own. */
export class Sessions {
  #log: EventLog
  #sessions = new Map<string, Session>()
  /** Notes are being written, so there is no answer to look for. */
  #noting = new Set<string>()
  #line = new Set<string>()

  constructor(log: EventLog) {
    this.#log = log
    for (const event of log.outline(LIST, WHOLE)) this.#apply(event)
    log.onAppend((event) => this.#apply(event), true)
    this.#recover()
  }

  /** The newest first. Chats that aren't kept are only in it with `whole`, for the window and for whoever asks whether something is still working. */
  /** Marks those whose prompt comes after another one. True when that changed something. */
  line(ids: string[]): boolean {
    this.#line = new Set(ids)
    let changed = false
    for (const s of this.#sessions.values()) if (this.#waiting(s)) changed = true
    return changed
  }
  companyWait(id: string, before?: number): boolean {
    const s = this.#sessions.get(id)
    if (!s || s.before === before) return false
    if (before === undefined) delete s.before
    else s.before = before
    this.#waiting(s)
    return true
  }
  #waiting(s: Session): boolean {
    const waits = s.before !== undefined || this.#line.has(s.id)
    if (!!s.waits === waits) return false
    if (waits) s.waits = true
    else delete s.waits
    return true
  }
  list(whole = false): Session[] {
    return [...this.#sessions.values()].filter((s) => whole || !s.unkept).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }
  has(id: string): boolean { return this.#sessions.has(id) }
  get(id: string): Session {
    const session = this.#sessions.get(id)
    if (!session) throw new Error('This chat no longer exists.')
    return session
  }
  create(input: { kind: SessionKind; folder?: string; modelId?: string | null; schedule?: { id: string; title: string }; botId?: string; unkept?: true }): Session {
    const id = randomUUID()
    if (input.unkept) { if (input.kind !== 'chat' || input.folder) throw new Error('Only a chat without a folder can go unkept, because changes to files stay.'); this.#log.keepOut(id) }
    this.#log.append(id, { type: 'session.created', title: input.kind === 'work' ? 'New work' : 'New chat', kind: input.kind, folder: input.folder ?? null, modelId: input.modelId ?? null, ...(input.schedule ? { schedule: input.schedule } : {}), ...(input.botId ? { botId: input.botId } : {}), ...(input.unkept ? { unkept: true } : {}) })
    return this.get(id)
  }
  update(id: string, change: { /** Who gives the title, when it isn't the user. */ titleBy?: 'words' | 'model'; kind?: 'work'; botId?: string | null; title?: string; modelId?: string; effort?: Effort; contextTokens?: number; permission?: PermissionLevel; folder?: string | null; web?: boolean; services?: string[]; auto?: Auto; planning?: Planning | null; pair?: Pair | null; wall?: Wall | null }): Session {
    this.get(id)
    const { title, titleBy, ...settings } = change
    if (title !== undefined && title.trim()) this.#log.append(id, { type: 'session.renamed', title: title.trim().slice(0, 120), ...(titleBy ? { by: titleBy } : {}) })
    if (Object.values(settings).some((v) => v !== undefined)) this.#log.append(id, { type: 'session.settings', ...settings })
    return this.get(id)
  }
  mark(id: string, change: { pinned?: boolean; archived?: boolean; labels?: string[]; collection?: string | null }): Session {
    const s = this.get(id), labels = change.labels && [...new Map(change.labels.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).map((l) => [l.toLowerCase(), l])).values()]
    if (change.archived && s.state !== 'idle') throw new Error('This chat is still working. Wait until it is finished, or stop it.')
    this.#log.append(id, { type: 'session.marked', ...change, ...(labels ? { labels } : {}), ...(change.archived ? { pinned: false } : {}) })
    return this.get(id)
  }
  /** Events with old times are written down without telling anybody. This tells it here. */
  learn(events: AppEvent[]): void { for (const e of events) this.#apply(e) }
  delete(id: string): void {
    this.get(id)
    this.#log.append(id, { type: 'session.deleted' })
    this.#log.erase(id)
  }

  messages(id: string): Message[] {
    this.get(id)
    return toMessages(this.#log.ofSession(id), (messageId) => this.#log.partial(messageId))
  }

  /** An answer that was being written when the app died: keep the words we have and say what happened. */
  #recover(): void {
    for (const session of [...this.#sessions.values()]) {
      if (session.state === 'idle') continue
      // Notes that were not finished are not there. The session is as it was before.
      if (this.#noting.has(session.id)) { this.#log.append(session.id, { type: 'notes.ended', how: 'stopped' }); continue }
      const open = this.messages(session.id).findLast((m) => m.role === 'assistant' && m.state === 'streaming')
      if (!open) { session.state = 'idle'; continue }
      // A research is on the disk step by step, so it can go on.
      if (open.research) { const { doing: _, ...research } = open.research; this.#log.appendAll([[session.id, { type: 'research.changed', messageId: open.id, research: { ...research, state: 'paused' } }], [session.id, { type: 'answer.stopped', messageId: open.id, text: '', thinking: '' }]]); continue }
      for (const c of open.steps?.flatMap((s) => s.calls) ?? []) {
        if (c.state === 'asking' || c.state === 'running') this.#log.append(session.id, { type: 'tool.done', callId: c.id, ok: false, output: c.state === 'asking' ? 'The app closed before this was answered, so it did not run.' : 'The app closed while this ran. Check what it did before going on.' })
      }
      if (open.text || open.thinking || open.steps) this.#log.append(session.id, { type: 'answer.stopped', messageId: open.id, text: open.text, thinking: open.thinking })
      else this.#log.append(session.id, { type: 'answer.failed', messageId: open.id, text: '', error: 'The app closed before this answer started. Send the message again.' })
      this.#log.clearPartial(open.id)
    }
  }

  #apply(e: AppEvent): void {
    if (e.type === 'session.created') {
      this.#sessions.set(e.sessionId, { id: e.sessionId, title: e.title, kind: kindOf(e.kind), folder: e.folder, modelId: e.modelId, ...FRESH, ...(e.schedule ? { schedule: e.schedule } : {}), ...(e.botId ? { botId: e.botId } : {}), ...(e.brought ? { brought: e.brought } : {}), ...(e.unkept ? { unkept: true } : {}), createdAt: e.at, updatedAt: e.at, state: 'idle' })
      return
    }
    const s = this.#sessions.get(e.sessionId)
    if (!s) return
    switch (e.type) {
      case 'session.renamed': s.title = e.title; break
      case 'session.marked':
        if (e.pinned) s.pinned = true; else if (e.pinned === false) delete s.pinned
        if (e.archived) s.archived = true; else if (e.archived === false) delete s.archived
        if (e.collection) s.collection = e.collection; else if (e.collection === null) delete s.collection
        if (e.labels?.length) s.labels = e.labels; else if (e.labels) delete s.labels
        break
      case 'session.deleted': this.#sessions.delete(e.sessionId); this.#noting.delete(e.sessionId); break
      case 'session.settings':
        if (e.kind) s.kind = e.kind
        if (e.botId) s.botId = e.botId; else if (e.botId === null) delete s.botId
        if (e.modelId !== undefined) s.modelId = e.modelId
        if (e.effort !== undefined) s.effort = e.effort
        if (e.contextTokens !== undefined) s.contextTokens = e.contextTokens
        if (e.permission !== undefined) s.permission = e.permission
        if (e.folder !== undefined) s.folder = e.folder
        if (e.web !== undefined) s.web = e.web
        if (e.services) s.services = e.services
        if (e.auto) s.auto = e.auto
        if (e.planning) s.planning = e.planning; else if (e.planning === null) delete s.planning
        if (e.pair) s.pair = e.pair; else if (e.pair === null) delete s.pair
        if (e.wall) s.wall = e.wall; else if (e.wall === null) delete s.wall
        break
      // The messages copied before this one bring their old times.
      case 'message.user': case 'session.forked': case 'answer.picked': s.updatedAt = e.at; delete s.back; delete s.archived; break
      case 'session.rewound': s.back = true; break
      case 'session.returned': delete s.back; break
      case 'answer.started': s.state = 'answering'; s.updatedAt = e.at; delete s.back; break
      case 'tool.asked': if (e.needsYou) s.state = 'needs-you'; break
      case 'tool.answered': s.state = 'answering'; break
      // A paused one is ended by `answer.stopped`, a finished one by `answer.done`.
      case 'research.changed': if (e.research.state === 'working') s.state = 'answering'; else if (e.research.state === 'needs-you') s.state = 'needs-you'; break
      case 'notes.started': s.state = 'answering'; this.#noting.add(e.sessionId); break
      case 'notes.ended': s.state = 'idle'; this.#noting.delete(e.sessionId); break
      case 'answer.done': case 'answer.failed': case 'answer.stopped': s.state = 'idle'; s.updatedAt = e.at; break
    }
  }
}

function toMessages(events: AppEvent[], partial: (messageId: string) => { text: string; thinking: string } | null): Message[] {
  let out: Message[] = []
  for (const e of inSight(events)) out = applyEvent(out, e)
  return out.map((m) => (m.state === 'streaming' ? { ...m, ...(partial(m.id) ?? {}) } : m))
}
