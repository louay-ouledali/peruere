import type { AppEvent, Message, ToolCall } from './events.ts'
import type { ChatFile } from './files.ts'
import type { MixPiece } from './mix.ts'

/** The events before this place, and what was said about them later: that the changes of an answer were undone. */
export function upTo(events: AppEvent[], at: number): AppEvent[] {
  const before = events.slice(0, at), answers = new Set(before.flatMap((e) => (e.type === 'answer.started' ? [e.messageId] : [])))
  return [...before, ...events.slice(at).filter((e) => (e.type === 'answer.undone' || e.type === 'answer.redone') && answers.has(e.messageId))]
}
/** The answers whose changes are taken back at the moment. */
export function undoneIn(events: AppEvent[]): Set<string> {
  const out = new Set<string>()
  for (const e of events) if (e.type === 'answer.undone') out.add(e.messageId); else if (e.type === 'answer.redone') out.delete(e.messageId)
  return out
}
/**
 * The events that count for the user, the model and the search. What came after a point the user went back to is left out, unless it was brought back.
 */
export function inSight(events: AppEvent[]): AppEvent[] {
  if (!events.some((e) => e.type === 'session.rewound')) return events
  let out: AppEvent[] = [], gone: AppEvent[] = []
  for (const e of events) {
    if (e.type === 'session.rewound') {
      const at = out.findIndex((x) => x.type === 'message.user' && x.messageId === e.messageId)
      if (at < 0) continue
      const left = new Set(upTo(out, at))
      gone = [...out.filter((x) => !left.has(x)), ...gone]
      out = [...left]
    } else if (e.type === 'session.returned') { out.push(...gone); gone = [] }
    else {
      // From the next message or answer on there is no way back to what was left.
      if (e.type === 'message.user' || e.type === 'answer.started') gone = []
      out.push(e)
    }
  }
  return out
}

/** One event more: the messages of a session as they are after it. The service and the window use the same function, so they always show the same. */
/** What `answer.delta` changes in the answer it belongs to. */
export function applyDelta(m: Message, d: { text?: string; thinking?: string; again?: boolean; held?: 'checking' | 'anew' | undefined; at?: number | undefined; thoughtAt?: number | undefined }): Message {
  // A chat that was just opened may already hold some of a piece that was on its way. Only what reaches beyond it is new.
  const grown = (had: string, piece = '', at: number | undefined): string => (at === undefined ? had + piece : at <= had.length ? had : had + piece.slice(had.length - at))
  return { ...m, text: grown(d.again ? '' : m.text, d.text, d.at), thinking: grown(d.again ? '' : m.thinking, d.thinking, d.thoughtAt), ...(d.held ? { redoing: d.held } : {}) }
}

export function applyEvent(list: Message[], e: AppEvent): Message[] {
  const answer = (id: string, change: (m: Message) => Message): Message[] => list.map((m) => (m.id === id && m.role === 'assistant' ? change(m) : m))
  const call = (id: string, change: (c: ToolCall) => ToolCall): Message[] => {
    const at = list.findLastIndex((m) => m.steps?.some((s) => s.calls.some((c) => c.id === id)))
    if (at < 0) return list
    const m = list[at]!
    return list.with(at, { ...m, steps: m.steps!.map((s) => (s.calls.some((c) => c.id === id) ? { ...s, calls: s.calls.map((c) => (c.id === id ? change(c) : c)) } : s)) })
  }
  /** What had not finished when the answer ended will not run any more. */
  const ended = ({ redoing: _, ...x }: Message): Message => { const m = x.until && !x.until.end ? { ...x, until: { ...x.until, end: 'ended' as const } } : x; return over(m.mix?.pieces?.some((p) => p.state === 'waiting' || p.state === 'working') ? { ...m, mix: { ...m.mix, pieces: m.mix.pieces.map((p) => (p.state === 'waiting' || p.state === 'working' ? { ...p, state: 'stopped' as const } : p)) } } : m) }
  const over = (m: Message): Message => (m.steps ? { ...m, steps: m.steps.map((s) => ({ ...s, calls: s.calls.map((c) => (c.state === 'waiting' || c.state === 'asking' || c.state === 'running' ? { ...c, state: 'stopped' as const } : c)) })) } : m)

  /** The words of an answer begin anew, except while the earlier ones are held in view. */
  const fresh = (m: Message): { text?: string; thinking?: string } => (m.redoing ? {} : { text: '', thinking: '' })
  switch (e.type) {
    case 'message.user': return list.some((m) => m.id === e.messageId) ? list : [...list, { id: e.messageId, role: 'user', text: e.text, ...(e.files?.length ? { files: e.files } : {}), ...(e.schedule ? { schedule: e.schedule } : {}), ...(e.by ? { by: e.by } : {}), ...(e.until ? { until: { ...e.until, round: 0 } } : {}), thinking: '', state: 'done', at: e.at }]
    case 'answer.started': return list.some((m) => m.id === e.messageId) ? list : [...(e.instead ? list.filter((m) => m.id !== e.instead) : list), { id: e.messageId, role: 'assistant', text: '', thinking: '', state: 'streaming', modelId: e.modelId, effort: e.effort, ...(e.bot ? { bot: e.bot } : {}), ...(e.task ? { task: e.task } : {}), ...wroteThen(list, e.instead), ...versionsOf(list, e), at: e.at }]
    case 'message.added': return answer(e.messageId, (m) => ({ ...m, added: [...(m.added ?? []).filter((a) => a.id !== e.id), { id: e.id, step: m.steps?.length ?? 0, text: e.text }] }))
    case 'answer.step': return answer(e.messageId, (m) => ({ ...m, ...fresh(m), steps: [...(m.steps ?? []), { text: e.text, thinking: e.thinking, calls: e.calls.map((c) => ({ id: c.callId, tool: c.tool, input: parsed(c.input), risk: 'read' as const, summary: '', state: 'waiting' as const, output: '' })), ...(e.by ? { by: e.by } : {}), ...(e.piece ? { piece: e.piece } : {}) }] }))
    case 'answer.mixed': return answer(e.messageId, (m) => ({ ...m, modelId: e.modelId, mix: { ...(m.mix?.pieces ? { pieces: m.mix.pieces } : {}), ...e.mix }, ...fresh(m) }))
    case 'answer.auto': return answer(e.messageId, (m) => ({ ...m, modelId: e.modelId, effort: e.effort, auto: e.note, ...(m.modelId === e.modelId && m.effort === e.effort ? {} : fresh(m)) }))
    case 'piece.changed': return answer(e.messageId, (m) => (m.mix ? { ...m, mix: { ...m.mix, pieces: withPiece(m.mix.pieces ?? [], e.piece) } } : m))
    case 'answer.done': return answer(e.messageId, (m) => ({ ...ended(m), text: e.text, thinking: e.thinking, ...(e.brought ? {} : { stats: e.stats }), ...(e.ended ? { ended: e.ended } : {}), ...(e.web ? { web: e.web } : {}), ...(e.unfound ? { unfound: e.unfound } : {}), ...(e.missing ? { missing: e.missing } : {}), state: 'done' }))
    case 'research.changed': return answer(e.messageId, (m) => ({ ...m, research: e.research, ...(e.research.state === 'working' || e.research.state === 'needs-you' ? { state: 'streaming' as const, error: undefined } : {}) }))
    case 'answer.stopped': return answer(e.messageId, (m) => ({ ...ended(m), text: e.text, thinking: e.thinking, state: 'stopped' }))
    case 'answer.failed': return answer(e.messageId, (m) => ({ ...ended(m), text: e.text, thinking: e.thinking ?? '', error: e.error, ...(e.halt ? { halt: e.halt } : {}), state: 'failed' }))
    case 'answer.heard': return answer(e.messageId, (m) => ({ ...m, heard: e.text }))
    case 'answer.changed': return answer(e.messageId, (m) => ({ ...m, changes: e.files }))
    case 'answer.until': return answer(e.messageId, (m) => ({ ...m, until: e.until }))
    case 'answer.undone': return answer(e.messageId, ({ back: _, ...m }) => ({ ...m, undone: { restored: e.restored, left: e.left } }))
    case 'answer.redone': return answer(e.messageId, ({ undone: _, back: _b, ...m }) => ({ ...m, ...(e.left.length ? { back: { left: e.left } } : {}) }))
    case 'session.notes': return answer(e.messageId, (m) => ({ ...m, notes: [...(m.notes ?? []), { step: e.step, text: e.text, ...(e.asked ? { asked: e.asked } : {}) }] }))
    case 'session.shortened': return list.map((m) => (m.id === e.messageId && m.role === 'user' ? { ...m, shortened: { text: e.text, stats: e.stats } } : m))
    case 'session.rewound': { const at = list.findIndex((m) => m.id === e.messageId && m.role === 'user'); return at < 0 ? list : list.slice(0, at) }
    case 'session.forked': return list.map((m, i) => (i === list.length - 1 ? { ...m, forked: e.from } : m))
    case 'session.begun': return list.some((m) => m.id === e.messageId) ? list : [...list, { id: e.messageId, role: 'assistant', text: e.text, thinking: '', state: 'done', stats: e.stats, continues: e.from, at: e.at }]
    case 'tool.asked': return call(e.callId, (c) => ({ ...c, tool: e.tool, input: e.input, risk: e.risk, summary: e.summary, ...(e.why ? { why: e.why } : {}), ...(e.always ? { always: e.always } : {}), ...(e.account ? { account: e.account } : {}), ...(e.folder ? { folder: e.folder } : {}), state: e.needsYou ? 'asking' : 'running' }))
    case 'tool.answered': return call(e.callId, (c) => ({ ...c, state: e.decision === 'no' ? 'refused' : 'running', ...(e.answers ? { answers: e.answers } : {}) }))
    case 'tool.back': return call(e.callId, (c) => (c.back ? { ...c, back: { ...c.back, done: true } } : c))
    case 'tool.done': return withFiles(call(e.callId, (c) => ({ ...c, output: e.output, ...(e.picture ? { picture: e.picture } : {}), ...(e.store ? { store: e.store } : {}), ...(e.web ? { web: e.web } : {}), ...(e.hits ? { hits: e.hits } : {}), ...(e.session ? { session: e.session } : {}), ...(e.fact ? { fact: e.fact } : {}), ...(e.did ? { did: e.did } : {}), ...(e.back ? { back: e.back } : {}), ...(e.held ? { held: e.held } : {}), state: e.held ? 'stopped' : c.state === 'refused' ? 'refused' : e.ok ? 'done' : 'failed' })), e.callId, e.files)
    default: return list
  }
}

/** What the user wrote during an answer still counts when it is given again. */
const wroteThen = (list: Message[], instead?: string): Pick<Message, 'added'> => { const all = instead && list.find((m) => m.id === instead)?.added; return all ? { added: all.map((a) => ({ ...a, step: 0 })) } : {} }
/** One that failed without a word is no version anybody wants back. */
function versionsOf(list: Message[], e: Extract<AppEvent, { type: 'answer.started' }>): Pick<Message, 'versions'> {
  const old = e.instead && list.find((m) => m.id === e.instead)
  if (!old) return {}
  const now = old.versions?.ids[old.versions.at] ?? old.id, own = e.was ?? e.messageId, before = (old.versions?.ids ?? [old.id]).filter((id) => id !== now || !!old.text.trim()), ids = before.includes(own) ? before : [...before, own]
  return ids.length > 1 ? { versions: { ids, at: ids.indexOf(own) } } : {}
}
const withPiece = (all: MixPiece[], p: MixPiece): MixPiece[] => { const at = all.findIndex((x) => x.id === p.id); return at < 0 ? [...all, p] : all.with(at, p) }
/** A file belongs to the answer whose call made it. */
function withFiles(list: Message[], callId: string, files: ChatFile[] | undefined): Message[] {
  return files?.length ? list.map((m) => (m.steps?.some((s) => s.calls.some((c) => c.id === callId)) ? { ...m, files: [...(m.files ?? []), ...files] } : m)) : list
}

/** Words for people. There is nothing to run after a change of them. Some files with this ending are read by programs, so they don't count. */
const onlyWords = (path: unknown): boolean => typeof path === 'string' && /\.(?:md|markdown|txt)$/i.test(path) && !/(?:^|[\\/])(?:[^\\/]*requirements[^\\/]*|constraints|cmakelists|robots)\.txt$/i.test(path)
/** What the steps show about the end of a job, whatever the model says about it. */
export interface Checked { /** The last command, when it did not work. */ failed: string | null; /** Files were changed after the last command, so nobody knows whether they are right. */ open: boolean }
export function checked(m: Message): Checked {
  let failed: string | null = null, open = false
  for (const c of m.steps?.flatMap((s) => s.calls) ?? []) {
    if (c.tool === 'run_command' && c.risk !== 'read' && (c.state === 'done' || c.state === 'failed')) { failed = c.state === 'failed' ? (c.input as { command?: string }).command ?? c.summary : null; open = false }
    else if ((c.tool === 'edit_file' || c.tool === 'write_file') && c.state === 'done' && !onlyWords((c.input as { path?: unknown } | null)?.path)) open = true
  }
  return { failed, open }
}
function parsed(input: string): unknown { try { return JSON.parse(input) } catch { return input } }
