import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { NEWS_LIMITS, type AppEvent, type DayEvent, type Download, type FollowPush, type NewsItem, type Push, type QuietTime, type Session, type TeamView } from '@app/shared'

interface NewsOptions {
  db: DatabaseSync
  onChange: (items: NewsItem[]) => void
  /** One that is new and told now, not held back and not already on the screen. */
  onNew?: (item: NewsItem) => void
  onQuiet: (quiet: QuietTime) => void
  /** When the appointment that runs now is over. null: none runs. */
  meeting?: () => number | null
  keep: { read: () => QuietTime | null; write: (q: QuietTime) => void }
  /** null: gone, or one of which nothing is written down. */
  session: (id: string) => Session | null
  botName: (id: string) => string | null
  /** The last answer of a chat, in words. */
  answer: (sessionId: string) => string
  schedule: (id: string) => { remind?: true | null; botId?: string | null } | null
  events: () => Promise<DayEvent[]>
  now?: () => Date
}
type Added = Omit<NewsItem, 'id' | 'at' | 'seen' | 'held' | 'gone'>
const DAY = 86_400_000, LONG = 60
const short = (t: string): string => { const x = t.replace(/```[\s\S]*?(```|$)/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>]/g, '').replace(/\s+/g, ' ').trim(); return x.length > NEWS_LIMITS.says ? `${x.slice(0, NEWS_LIMITS.says - 1)}…` : x }
const many = (n: number, one: string, more: string): string => (n === 1 ? one : `${n} ${more}`)

const HERE = 'The download is ready.'

export class News {
  #o: NewsOptions
  #quiet: QuietTime
  /** Something a bot wrote waits for the end of an appointment. */
  #waiting = true
  #after: NodeJS.Timeout | undefined
  #clock: ReturnType<typeof setTimeout> | undefined
  #open = new Map<string, string>()
  /** Answers that are a research, which tells of its own. */
  #research = new Set<string>()

  constructor(o: NewsOptions) {
    this.#o = o
    o.db.exec('CREATE TABLE IF NOT EXISTS news (id TEXT PRIMARY KEY, key TEXT, at TEXT NOT NULL, value TEXT NOT NULL) STRICT')
    o.db.exec('CREATE INDEX IF NOT EXISTS news_key ON news (key)')
    this.#quiet = o.keep.read() ?? { until: null, lets: 'nothing' }
  }
  #now(): Date { return this.#o.now?.() ?? new Date() }
  /** After a start: a quiet time that ran out is ended, one that runs is waited for. */
  begin(): void { this.tick() }
  close(): void { clearTimeout(this.#clock); clearTimeout(this.#after) }

  quiet(): QuietTime { this.tick(); return { ...this.#quiet } }
  tick(): void {
    clearTimeout(this.#clock)
    if (!this.#quiet.until) return this.#afterwards()
    const left = Date.parse(this.#quiet.until) - this.#now().getTime()
    if (left <= 0) return this.#end()
    this.#clock = setTimeout(() => this.tick(), Math.min(left, DAY))
    this.#clock.unref()
  }
  async setQuiet(until: string | null, lets: QuietTime['lets'] = 'nothing'): Promise<QuietTime> {
    if (until === null) { if (this.#quiet.until) this.#end(); return this.quiet() }
    const now = this.#now().getTime()
    let at = Date.parse(until)
    if (until === 'appointment') {
      const end = (e: DayEvent): number => Date.parse(e.until ?? e.at)
      const next = (await this.#o.events()).filter((e) => !e.allDay && end(e) > now && Date.parse(e.at) < new Date(now).setHours(24, 0, 0, 0)).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0]
      if (!next) throw new Error('There is no appointment left today.')
      at = end(next)
    }
    if (!(at > now)) throw new Error('Quiet time has to end later than now.')
    if (at - now > 7 * DAY) throw new Error('A week is the longest quiet time.')
    this.#quiet = { until: new Date(at).toISOString(), lets }
    this.#o.keep.write(this.#quiet)
    this.#o.onQuiet({ ...this.#quiet })
    this.tick()
    return { ...this.#quiet }
  }
  /** Ends it and says once what came. */
  #end(): void {
    clearTimeout(this.#clock)
    this.#quiet = { until: null, lets: this.#quiet.lets }
    this.#o.keep.write(this.#quiet)
    this.#o.onQuiet({ ...this.#quiet })
    this.#came('Quiet time is over')
  }
  /** What waited for an appointment is told when it is over. */
  #afterwards(): void {
    clearTimeout(this.#after)
    if (!this.#waiting) return
    const end = this.#o.meeting?.() ?? null
    if (end === null) { this.#waiting = false; return this.#came('Your appointment is over') }
    this.#after = setTimeout(() => this.tick(), Math.max(1_000, end - this.#now().getTime()))
    this.#after.unref()
  }
  #came(title: string): void {
    const came = this.#all().filter((x) => x.held && !x.seen && !x.gone && !x.told)
    if (!came.length) return
    for (const x of came) { x.told = true; this.#write(x) }
    const of = (kind: NewsItem['kind']): number => came.filter((x) => x.kind === kind).length
    const writers = [...new Set(came.filter((x) => x.kind === 'bot').map((x) => (x.botId && this.#o.botName(x.botId)) || x.title))]
    const parts = [
      ...writers.map((w) => `${w} wrote`),
      ...(of('download') ? [many(of('download'), 'there is news of a download', 'downloads have news')] : []),
      ...(of('asks') ? [many(of('asks'), 'one chat needs your answer', 'chats need your answer')] : []),
      ...(of('done') ? [many(of('done'), 'one answer is ready', 'answers are ready')] : []),
      ...(of('follow') ? [many(of('follow'), 'there is news of something you follow', 'notes about what you follow')] : []),
      ...(of('team') ? ['a teammate asks something'] : []),
      ...(of('failed') ? [many(of('failed'), 'one thing failed', 'things failed')] : []),
    ]
    this.add({ kind: 'quiet', title, says: `${many(came.length, 'One thing came', 'things came')}: ${parts.join(', ')}.`, go: { to: 'chat' } })
  }

  /** true: nobody is told of this one now. */
  holds(kind: NewsItem['kind']): boolean {
    if (kind === 'reminder') return false
    if (this.quiet().until) return !(kind === 'asks' && this.#quiet.lets === 'asks')
    // Bots stay quiet during an appointment by themselves.
    return (kind === 'bot' || kind === 'follow') && (this.#o.meeting?.() ?? null) !== null
  }

  // What is kept

  #all(): (NewsItem & { key?: string; told?: boolean })[] { return (this.#o.db.prepare('SELECT value FROM news ORDER BY at DESC, rowid DESC').all() as { value: string }[]).map((r) => JSON.parse(r.value) as NewsItem & { key?: string; told?: boolean }) }
  #write(x: NewsItem & { key?: string }): void { this.#o.db.prepare('INSERT INTO news VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').run(x.id, x.key ?? null, x.at, JSON.stringify(x)) }
  #out(all: (NewsItem & { key?: string; told?: boolean })[]): NewsItem[] { return all.map(({ key, told, ...x }) => x) }
  #tell(all: (NewsItem & { key?: string })[]): void { if (all.length) this.#o.onChange(this.#out(all)) }
  #has(key: string): boolean { return !!this.#o.db.prepare('SELECT 1 FROM news WHERE key = ?').get(key) }

  /** With a key, the same thing is kept only once. */
  add(item: Added, key?: string): void {
    if (key && this.#has(key)) return
    const now = this.#now(), open = item.go.to === 'chat' && !!item.go.id && [...this.#open.values()].includes(item.go.id)
    const x = { ...item, title: short(item.title).slice(0, 120), says: short(item.says), id: randomUUID(), at: now.toISOString(), seen: open, ...(this.holds(item.kind) ? { held: true as const } : {}), ...(key ? { key } : {}) }
    this.#write(x)
    if (x.held && !this.#quiet.until) { this.#waiting = true; this.#afterwards() }
    this.#o.db.prepare('DELETE FROM news WHERE at < ? OR id IN (SELECT id FROM news ORDER BY at DESC, rowid DESC LIMIT -1 OFFSET ?)').run(new Date(now.getTime() - NEWS_LIMITS.days * DAY).toISOString(), NEWS_LIMITS.kept)
    this.#tell([x])
    if (!x.held && !x.seen) this.#o.onNew?.(this.#out([x])[0]!)
  }
  list(before?: string, most = 50): NewsItem[] {
    const since = new Date(this.#now().getTime() - NEWS_LIMITS.days * DAY).toISOString()
    return this.#out(this.#all().filter((x) => x.at >= since && (!before || x.at < before)).slice(0, Math.min(Math.max(most, 1), NEWS_LIMITS.kept)))
  }
  #change(which: (x: NewsItem & { key?: string }) => boolean, change: Partial<NewsItem>): void {
    const hit = this.#all().filter(which)
    for (const x of hit) { Object.assign(x, change); this.#write(x) }
    this.#tell(hit)
  }
  seen(ids: string[] | 'all'): void { this.#change((x) => !x.seen && (ids === 'all' || ids.includes(x.id)), { seen: true }) }
  remove(ids: string[]): void {
    const hit = this.#all().filter((x) => ids.includes(x.id))
    for (const x of hit) this.#o.db.prepare('DELETE FROM news WHERE id = ?').run(x.id)
    this.#tell(hit.map((x) => ({ ...x, gone: true as const })))
  }
  botGone(botId: string): void { this.remove(this.#all().filter((x) => x.go.to === 'bot' && x.go.id === botId).map((x) => x.id)) }
  open(sessionId: string | null, on: 'window' | 'phone' = 'window'): void {
    if (!sessionId) { this.#open.delete(on); return }
    this.#open.set(on, sessionId)
    this.#change((x) => !x.seen && x.go.id === sessionId && (x.go.to === 'chat' || x.go.to === 'research'), { seen: true })
  }

  // What fills it

  onEvent(e: AppEvent): void {
    if (e.type === 'session.deleted') return this.remove(this.#all().filter((x) => x.go.id === e.sessionId && (x.go.to === 'chat' || x.go.to === 'research')).map((x) => x.id))
    const s = this.#o.session(e.sessionId)
    if (!s) return
    if (e.type === 'research.changed') {
      this.#research.add(e.messageId)
      const { state } = e.research, go = { to: 'research' as const, id: s.id }
      if (state !== 'needs-you') this.#change((x) => !x.gone && !!x.key?.startsWith(`research-asks:${e.messageId}`), { gone: true })
      if (state === 'needs-you') this.add({ kind: 'asks', title: s.title, says: e.research.asks ? 'The research has a question for you.' : 'The plan of the research is ready for a look.', go }, `research-asks:${e.messageId}`)
      else if (state === 'done') this.add({ kind: 'done', title: s.title, says: 'The report is ready.', go }, `research:${e.messageId}`)
      else if (state === 'failed') this.add({ kind: 'failed', title: s.title, says: 'The research stopped with a problem.', go }, `research:${e.messageId}`)
      return
    }
    const go = { to: 'chat' as const, id: s.id }, bot = s.botId ? { botId: s.botId } : {}
    const waits = (x: NewsItem & { key?: string }): boolean => !x.gone && x.kind === 'asks' && x.go.to === 'chat' && x.go.id === s.id
    if (s.state === 'needs-you') {
      if (e.type === 'tool.asked' && e.needsYou && !this.#all().some(waits)) this.add({ kind: 'asks', title: s.title, says: e.summary || 'Waits for your answer.', go, ...bot })
    } else this.#change(waits, { gone: true, seen: true })
    // A job tells through its bot, and a chat on the screen needs no news.
    if ((e.type !== 'answer.done' && e.type !== 'answer.failed') || s.schedule || this.#research.has(e.messageId) || [...this.#open.values()].includes(s.id)) return
    if (e.type === 'answer.failed') this.add({ kind: 'failed', title: s.title, says: e.error, go, ...bot }, `answer:${e.messageId}`)
    else if (!e.brought && e.stats.seconds > LONG) this.add({ kind: 'done', title: s.title, says: e.text || 'The answer is ready.', go, ...bot }, `answer:${e.messageId}`)
  }
  onJob({ id, title, run, says }: Push['schedule.news']): void {
    const s = this.#o.schedule(id), botId = s?.botId, name = (botId && this.#o.botName(botId)) || title, bot = botId ? { botId } : {}
    const go = run.sessionId ? { to: 'chat' as const, id: run.sessionId } : botId ? { to: 'bot' as const, id: botId } : { to: 'chat' as const }
    if (says) return this.add({ kind: s?.remind ? 'reminder' : 'bot', title: s?.remind ? title : name, says, go, ...bot, ...(s?.remind ? { scheduleId: id } : {}) })
    // What it told on the way stands here already, and one that waits is told as a question.
    if (run.state === 'failed') this.add({ kind: 'failed', title: name, says: run.why ? `${title}: ${run.why}` : `${title} did not work.`, go, ...bot }, `run:${id}:${run.at}`)
    else if (run.state === 'done' && !run.told?.length) this.add({ kind: 'bot', title: name, says: (run.sessionId && this.#o.answer(run.sessionId)) || `${title} is done.`, go, ...bot }, `run:${id}:${run.at}`)
  }
  onFollow(n: FollowPush['follow.news']): void { this.add({ kind: 'follow', title: n.title, says: n.says, why: n.why, botId: n.botId, go: { to: 'followed', id: n.ids[0]! } }) }
  onDownload(d: Download): void {
    const key = `download:${d.id}`
    if (d.state === 'running' || d.state === 'waiting') { this.#o.db.prepare('UPDATE news SET key = NULL WHERE key = ?').run(key); return }
    // The program that runs the models comes along by itself. Only when it doesn't arrive is that worth a word.
    if (d.state === 'done' && d.kind === 'engine') return
    if (d.state === 'done') this.add({ kind: 'download', title: d.label, says: HERE, go: { to: 'models' } }, key)
    else if (d.state === 'failed') this.add({ kind: 'download', title: d.label, says: d.error ? `The download stopped: ${d.error}` : 'The download stopped.', go: { to: 'models' } }, key)
  }
  /** A model that answers needs no word any more that it is here. */
  onAnswer(model: string): void { this.#change((x) => x.kind === 'download' && !x.seen && x.title === model && x.says === HERE, { seen: true }) }
  onTeam(v: TeamView): void {
    // One proposal can meet several of the user's chats. It is still one thing to answer.
    const told = new Set<string>()
    for (const c of v.team?.clashes ?? []) for (const p of c.proposals) {
      const key = `team:${p.id}`
      if (p.mine || p.agreed.me || c.settled) this.#change((x) => !x.gone && x.key === key, { gone: true, seen: true })
      else if (!told.has(`${c.person} ${p.text}`)) { told.add(`${c.person} ${p.text}`); this.add({ kind: 'team', title: `${c.person} proposes`, says: p.text, go: { to: 'team' } }, key) }
    }
  }
}
