import path from 'node:path'
import { dayOf, LOOK_KINDS, LOOKBACK_LIMITS, type AppEvent, type ChatFile, type DayEvent, type Drawn, type LookFact, type LookGroup, type LookKind, type Followed, type Lookback, type NoteLine, type Session } from '@app/shared'
import { local } from '../project/history.ts'
import { standing } from '../sessions/context.ts'
import { message } from '../util/text.ts'

interface LookbackAccess {
  /** Without those that are not kept. */
  sessions: () => Session[]
  events: (sessionId: string) => AppEvent[]
  notes: () => NoteLine[]
  pictures: () => Drawn[]
  dates: (from: number, to: number) => Promise<DayEvent[]>
  followed: () => Followed[]
  runs: (from: string, to: string) => { title: string; at: string; state: string; sessionId?: string; told?: string }[]
  model: (id: string) => string
}
const DAY = 86_400_000, FOLDERS = 20, COMMITS = 200
const oneLine = (t: string, most = 160): string => t.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, most)
/** The first moment of a day on the clock of the user. */
function startOf(day: string): Date {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day), at = m && new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  if (!at || dayOf(at) !== day) throw new Error('Write the days like 2026-12-29.')
  return at
}

export async function facts(a: LookbackAccess, from: string, to: string): Promise<Lookback> {
  const start = startOf(from), end = startOf(to)
  end.setDate(end.getDate() + 1)
  if (end <= start) throw new Error('The second day is before the first one.')
  if (end.getTime() - start.getTime() > LOOKBACK_LIMITS.days * DAY) throw new Error(`${LOOKBACK_LIMITS.days} days are the most.`)
  const since = start.getTime(), until = end.getTime()
  const within = (iso: string | null | undefined): iso is string => { const t = Date.parse(iso ?? ''); return t >= since && t < until }
  const found = new Map<LookKind, LookFact[]>(), problems: string[] = []
  const add = (kind: LookKind, f: LookFact): void => { const all = found.get(kind); if (all) all.push(f); else found.set(kind, [f]) }
  const n: Lookback['numbers'] = { chats: 0, messages: 0, seconds: 0, files: 0, commits: 0, notes: 0, research: 0, pictures: 0, dates: 0, finished: 0, runs: 0, tokens: 0 }
  const used = new Map<string, { tokens: number; seconds: number; at: string }>(), files = new Map<string, LookFact>(), folders = new Map<string, string>()

  for (const s of a.sessions()) {
    if (s.unkept) continue
    if (s.kind === 'work' && s.folder && !folders.has(s.folder) && folders.size < FOLDERS) folders.set(s.folder, s.id)
    // What ended before, or began after, has nothing in it.
    if (Date.parse(s.updatedAt) < since || Date.parse(s.createdAt) >= until) continue
    let messages = 0, seconds = 0, tokens = 0, first = '', last = '', at = ''
    const who = new Map<string, string>(), inside = s.folder ? { folder: s.folder } : {}
    const made = (f: ChatFile, when: string): void => {
      if (f.from !== 'ai') return
      if (f.kind === 'picture') { add('pictures', { at: when, title: f.name, sessionId: s.id, fileId: f.id }); n.pictures++ } else files.set(`${s.id} ${f.name}`, { at: when, title: f.name, text: `Made in “${s.title}”`, sessionId: s.id, ...inside })
    }
    for (const e of standing(a.events(s.id))) {
      if (e.type === 'answer.started') who.set(e.messageId, e.modelId)
      if (!within(e.at)) continue
      if (e.type === 'message.user') { messages++; first ||= oneLine(e.text); at = e.at }
      else if (e.type === 'answer.done') {
        messages++; last = oneLine(e.text) || last; at = e.at
        if (e.brought) continue
        const t = e.stats.readTokens + e.stats.writtenTokens, id = who.get(e.messageId) ?? ''
        seconds += e.stats.seconds; tokens += t
        if (id) { const m = used.get(id) ?? { tokens: 0, seconds: 0, at: e.at }; used.set(id, { tokens: m.tokens + t, seconds: m.seconds + e.stats.seconds, at: e.at }) }
      } else if (e.type === 'tool.done') for (const f of e.files ?? []) made(f, e.at)
      else if (e.type === 'answer.changed') for (const f of e.files) { const full = s.folder ? path.join(s.folder, f.path) : f.path; files.set(full, { at: e.at, title: path.basename(f.path), text: `Changed in “${s.title}”`, sessionId: s.id, path: full, ...inside }) }
      else if (e.type === 'research.changed' && e.research.state === 'done') {
        const list = found.get('research') ?? [], one = { at: e.at, title: oneLine(e.research.task), sessionId: s.id }, had = list.findIndex((x) => x.sessionId === s.id && x.title === one.title)
        if (had < 0) { add('research', one); n.research++ } else list[had] = one
      }
    }
    if (!messages) continue
    n.chats++; n.messages += messages; n.seconds += seconds; n.tokens += tokens
    add('chats', { at, title: s.title, ...(first ? { text: first } : {}), ...(last ? { answer: last } : {}), sessionId: s.id, ...inside, numbers: { messages, seconds: Math.round(seconds), tokens } })
  }
  for (const f of files.values()) { add('files', f); n.files++ }

  await Promise.all([...folders].map(async ([folder, sessionId]) => {
    try {
      const out = String(await local(folder, ['log', '--no-show-signature', '--no-color', '--encoding=UTF-8', `--since=${start.toISOString()}`, `--until=${new Date(until - 1).toISOString()}`, `--max-count=${COMMITS}`, '--format=%H%x00%aI%x00%ae%x00%s', '--', '.']))
      const own = String(await local(folder, ['config', 'user.email']).catch(() => '')).trim().toLowerCase()
      let others = 0
      for (const line of out.split('\n').filter(Boolean)) {
        const [sha = '', when = '', who = '', title = ''] = line.split('\0')
        // What somebody else did is not what the user did.
        if (own && who.trim().toLowerCase() !== own) { others++; continue }
        // Two chats may stand in two folders of one project.
        if (found.get('commits')?.some((x) => x.text?.startsWith(sha.slice(0, 8)))) continue
        add('commits', { at: new Date(when).toISOString(), title: oneLine(title), text: sha.slice(0, 8), path: folder, folder, sessionId }); n.commits++
      }
      if (others) problems.push(`${others === 1 ? 'One change' : `${others} changes`} in ${path.basename(folder)} by others ${others === 1 ? 'is' : 'are'} not counted.`)
    } catch { /* not a folder with a history, or gone */ }
  }))

  for (const x of a.notes()) if (within(x.changed)) { add('notes', { at: x.changed, title: x.title || 'A note without a title', noteId: x.id }); n.notes++ }
  // A picture of a chat is counted there already.
  const seen = new Set((found.get('pictures') ?? []).map((x) => x.title))
  for (const d of a.pictures()) if (within(d.at) && !seen.has(d.file.name)) { add('pictures', { at: d.at, title: d.file.name, text: oneLine(d.wish.text), fileId: d.file.id }); n.pictures++ }
  try {
    for (const e of await a.dates(since, until)) if (Date.parse(e.at) < until && Date.parse(e.until ?? e.at) >= since) { add('dates', { at: e.at, title: e.title, text: e.from }); n.dates++ }
  } catch (e) { problems.push(`The calendars could not be read: ${message(e)}`) }
  for (const f of a.followed()) {
    const did = f.points.filter((p) => (p.state === 'done' || p.state === 'there') && within(p.at)).map((p) => oneLine(p.text)), done = did.length, points = did.length ? { points: did } : {}
    if (f.state === 'done' && within(f.updatedAt)) { n.finished++; add('followed', { at: f.updatedAt, title: f.title, text: 'Finished', ...points, numbers: { points: done } }) }
    else if (done) add('followed', { at: f.updatedAt, title: f.title, text: 'Worked on', ...points, numbers: { points: done } })
  }
  for (const r of a.runs(start.toISOString(), end.toISOString())) if (within(r.at)) { add('jobs', { at: r.at, title: r.title, text: r.told ? oneLine(r.told) : r.state === 'done' ? 'Done' : 'Failed', ...(r.sessionId ? { sessionId: r.sessionId } : {}) }); n.runs++ }
  for (const [id, m] of used) add('models', { at: m.at, title: a.model(id), numbers: { tokens: m.tokens, seconds: Math.round(m.seconds) } })
  n.seconds = Math.round(n.seconds)
  const days: Lookback['days'] = {}
  for (const d = new Date(start); d < end; d.setDate(d.getDate() + 1)) days[dayOf(d)] = {}
  for (const [kind, all] of found) if (kind !== 'models') for (const f of all) { const by = days[dayOf(new Date(f.at))]; if (by) by[kind] = (by[kind] ?? 0) + 1 }

  const groups = LOOK_KINDS.flatMap((kind): LookGroup[] => {
    const all = found.get(kind)
    if (!all) return []
    // Models by how much, everything else in the order of time.
    all.sort((x, y) => (kind === 'models' ? (y.numbers!.tokens ?? 0) - (x.numbers!.tokens ?? 0) : x.at < y.at ? -1 : x.at > y.at ? 1 : 0))
    return [{ kind, entries: all.slice(0, LOOKBACK_LIMITS.entries), more: Math.max(0, all.length - LOOKBACK_LIMITS.entries) }]
  })
  return { from, to, numbers: n, days, groups, problems }
}
