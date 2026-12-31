import { randomUUID } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { AppEvent, AskedCheck, FileChange, FollowPoint } from '@app/shared'
import { SKIPPED, type Place } from '../agent/place.ts'
import { compare, placesOfText, type Place as Spot, type Verdict } from '../follow/compare.ts'
import { DOCUMENT } from '../follow/sources.ts'
import { pointsOf, type Ask, type Found } from '../follow/points.ts'
import { fold } from '../sessions/search.ts'
import { message as words } from '../util/text.ts'

interface AskedOptions {
  db: DatabaseSync
  onChange: (check: AskedCheck) => void
  events: (sessionId: string) => AppEvent[]
  /** What the answer changed so far. */
  changes: (sessionId: string, messageId: string) => Promise<FileChange[]>
  /** The working folder. null: it has none. */
  place: (sessionId: string) => Place | null
  /** The words of a document, such as a Word file, in its parts. It throws what it can't read. `blind`: so many pages are only pictures. */
  read: (full: string, signal: AbortSignal) => Promise<{ places: Spot[]; blind?: number }>
}
/** What is compared with: the places of the work, or why they could not be had. */
export interface Work { places: Spot[]; problem?: string; /** Looked through for what is missing, in the other files of the project. */ also?: (point: Found, signal: AbortSignal) => Promise<Spot[]>; /** Changed files whose words can't be read here, such as a Word file. What isn't found may be in them. */ unread?: string[]; /** Nothing was done, so what isn't there is missing. */ none?: boolean }

const AROUND = 15, LINES = 60, SEARCHED = 2_000, LARGE = 200_000, FILES = 5

/** The changed lines of a file, each with some lines around it. All of it where the two versions were too different to compare. */
export function changedPlaces(name: string, text: string, diff: string | null): Spot[] {
  if (diff === null) return placesOfText(text, `${name}, `)
  const lines = text.replace(/\r\n?/g, '\n').split('\n'), hit: number[] = []
  let at = 0
  for (const l of diff.split('\n')) {
    const head = /^@@ -\S+ \+(\d+)/.exec(l)
    if (head) at = Number(head[1])
    // What stands before the first of them are the names of the files.
    else if (!at || l.startsWith('\\')) continue
    else if (l.startsWith('+')) hit.push(at++)
    else if (l.startsWith('-')) hit.push(at)
    else at++
  }
  const spans: { from: number; to: number; first: number }[] = []
  for (const n of hit) {
    const from = Math.max(1, n - AROUND), to = Math.min(lines.length, n + AROUND), last = spans.at(-1)
    if (last && from <= last.to + 1) last.to = Math.max(last.to, to); else spans.push({ from, to, first: n })
  }
  return spans.flatMap((s) => {
    const out: Spot[] = []
    for (let from = s.from; from <= s.to; from += LINES) out.push({ where: `${name}, line ${Math.max(s.first, from)}`, text: lines.slice(from - 1, Math.min(s.to, from + LINES - 1)).join('\n') })
    return out.filter((p) => p.text.trim())
  })
}

/** Other files of the project that hold the important words of a point, the fullest first. */
export async function elsewhere(place: Place, point: Found, not: ReadonlySet<string>, signal: AbortSignal): Promise<Spot[]> {
  const wanted = [...new Set(fold(`${point.text} ${point.quote}`).split(/[^\p{L}\p{N}_]+/u).filter((w) => w.length > 3))].sort((a, b) => b.length - a.length).slice(0, 4)
  if (!wanted.length) return []
  const found: { name: string; text: string; hits: number }[] = []
  let seen = 0
  const walk = async (folder: string): Promise<void> => {
    let all
    try { all = readdirSync(path.join(place.root, folder), { withFileTypes: true }) } catch { return }
    for (const e of all) {
      signal.throwIfAborted()
      if (seen >= SEARCHED) return
      const name = folder ? `${folder}/${e.name}` : e.name
      if (e.isDirectory()) { if (!SKIPPED.has(e.name)) await walk(name) } else if (e.isFile() && !not.has(name)) {
        // The rest of the app goes on meanwhile.
        if (++seen % 25 === 0) await new Promise((r) => setImmediate(r))
        const text = readText(place, name), lower = text === null ? '' : fold(text), hits = wanted.filter((w) => lower.includes(w)).length
        if (text !== null && hits >= Math.min(2, wanted.length)) found.push({ name, text, hits })
      }
    }
  }
  await walk('')
  return found.sort((a, b) => b.hits - a.hits).slice(0, FILES).flatMap((f) => placesOfText(f.text, `${f.name}, `).filter((p) => wanted.some((w) => fold(p.text).includes(w))))
}
function readText(place: Place, name: string): string | null {
  try {
    const spot = place.look(name)
    if (spot.secret || statSync(spot.full).size > LARGE) return null
    const text = readFileSync(spot.full, 'utf8')
    return text.includes('\0') ? null : text
  } catch { return null }
}

/** Several things were asked for, not one, so it is worth looking whether each is there. It goes by the shape alone and may be wrong: the points themselves are found later. */
export function several(order: string): boolean {
  const text = order.replace(/```[\s\S]*?(?:```|$)/g, ' ')
  if (text.split('\n').filter((l) => /^\s*(?:[-*•]|\d{1,2}[.)])\s+\S/.test(l)).length >= 2) return true
  return text.split(/(?<=[.!?])\s+|[\n,;]+|\s(?:and|und|et|y|e|и)\s/i).filter((s) => /\p{L}{2,}\P{L}+\p{L}{2,}/u.test(s)).length >= 3
}

export class Asked {
  #o: AskedOptions
  #running = new Map<string, AbortController>()
  #tasks = new Set<Promise<void>>()

  constructor(o: AskedOptions) {
    this.#o = o
    o.db.exec('CREATE TABLE IF NOT EXISTS asked (id TEXT PRIMARY KEY, session TEXT NOT NULL, message TEXT NOT NULL, value TEXT NOT NULL) STRICT')
    // Whatever was still being looked at when the app closed has stopped.
    for (const c of this.#read('')) if (c.looking && c.itself) this.#drop(c); else if (c.looking) { delete c.looking; this.#save({ ...c, problem: 'The app was closed before it was done.' }, false) }
  }
  #read(where: string, ...values: string[]): AskedCheck[] { return (this.#o.db.prepare(`SELECT value FROM asked ${where} ORDER BY rowid`).all(...values) as { value: string }[]).map((r) => JSON.parse(r.value) as AskedCheck) }
  #save(c: AskedCheck, tell = true): void {
    this.#o.db.prepare('INSERT INTO asked VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').run(c.id, c.sessionId, c.messageId ?? '', JSON.stringify(c))
    if (tell) this.#o.onChange(c)
  }
  /** Nobody asked for it and it has nothing to say, so nothing stays of it. */
  #drop(c: AskedCheck): void { this.#o.db.prepare('DELETE FROM asked WHERE id = ?').run(c.id); this.#o.onChange({ ...c, gone: true }) }
  /** One that nothing works on any more, because its end could not be written down, is not shown as looking for ever. */
  list(sessionId: string): AskedCheck[] { return this.#read('WHERE session = ?', sessionId).map(({ looking, ...c }) => (!looking ? c : this.#running.has(c.id) ? { ...c, looking } : { ...c, problem: 'It could not be written down. Free some room and check again.' })) }
  forget(sessionId: string): void {
    for (const c of this.list(sessionId)) this.#running.get(c.id)?.abort()
    this.#o.db.prepare('DELETE FROM asked WHERE session = ?').run(sessionId)
  }
  stop(id: string): void { this.#running.get(id)?.abort() }
  /** The user goes on in this chat, so what the app looks at there by itself is of no use any more. */
  leave(sessionId: string): void { for (const c of this.list(sessionId)) if (c.itself && c.looking) this.stop(c.id) }
  async idle(): Promise<void> { while (this.#tasks.size) await Promise.all([...this.#tasks]) }
  close(): void { for (const c of this.#running.values()) c.abort() }

  #new(sessionId: string, messageId: string | undefined, itself = false): AskedCheck {
    this.#o.db.prepare('DELETE FROM asked WHERE session = ? AND message = ?').run(sessionId, messageId ?? '')
    return { id: randomUUID(), sessionId, ...(messageId ? { messageId } : {}), points: [], looking: true, ...(itself ? { itself } : {}), at: new Date().toISOString() }
  }

  /** What the user asked for in the order an answer belongs to: the message itself and what they added while it worked. */
  order(sessionId: string, messageId?: string): string {
    const events = this.#o.events(sessionId)
    const end = messageId ? events.findIndex((e) => e.type === 'answer.started' && e.messageId === messageId) : -1
    const asked = (end < 0 ? events : events.slice(0, end)).findLast((e) => e.type === 'message.user')
    const added = events.flatMap((e) => (e.type === 'message.added' && e.messageId === messageId ? [e.text] : []))
    return [asked?.type === 'message.user' ? asked.text : '', ...added].join('\n').trim()
  }
  /** Everything the user wrote in this chat. */
  said(sessionId: string): string { return this.#o.events(sessionId).flatMap((e) => (e.type === 'message.user' && e.from !== 'schedule' && e.from !== 'chat' ? [e.text] : [])).join('\n\n') }

  /** The lines an answer changed, and the rest of the project for what isn't among them. */
  async changed(sessionId: string, messageId: string): Promise<Work> {
    const place = this.#o.place(sessionId)
    if (!place) return { places: [], problem: 'This chat has no working folder.' }
    const changes = await this.#o.changes(sessionId, messageId), names = new Set(changes.map((c) => c.path))
    const unread: string[] = [], places: Spot[] = []
    for (const c of changes) {
      if (c.kind === 'deleted') continue
      // Of a document nobody can say which lines changed, so all of it is looked through.
      if (DOCUMENT.test(c.path)) {
        const got = await this.#document(place, c.path)
        if (got) places.push(...got.places)
        if (!got || got.blind) unread.push(c.path)
        continue
      }
      const text = readText(place, c.path)
      if (text === null) unread.push(c.path); else if (text) places.push(...changedPlaces(c.path, text, c.diff))
    }
    return { places, ...(unread.length ? { unread } : {}), also: (p, signal) => elsewhere(place, p, names, signal), none: !changes.length }
  }

  async #document(place: Place, name: string): Promise<{ places: Spot[]; blind?: number } | null> {
    try {
      const spot = place.look(name)
      if (spot.secret) return null
      const got = await this.#o.read(spot.full, AbortSignal.timeout(60_000))
      return { ...got, places: got.places.map((p) => ({ where: `${name}, ${p.where}`, text: p.text })) }
    } catch { return null }
  }

  /** Holds the work against the text, one point after the other. `before` keeps the points of an earlier round. */
  async judge(check: AskedCheck, text: string, work: Work, ask: Ask, signal: AbortSignal, before?: Found[]): Promise<AskedCheck> {
    try {
      const found = before ?? await pointsOf(text, ask, signal, { unread: () => { check.unread = true } })
      check.points = found.map((p): FollowPoint => ({ id: randomUUID(), text: p.text, quote: p.quote, source: null, state: 'open', at: check.at }))
      if (work.problem) check.problem = work.problem
      else if (!found.length) check.problem = check.unread ? 'The model gave no clear answer, so what was asked could not be checked.' : 'Nothing to check was found in what was asked.'
      else if (check.unread && !check.itself) check.problem = 'Not all of what was asked could be read, so a point may be missing here.'
      this.#save(check)
      for (const p of work.problem ? [] : check.points) {
        let v: Verdict = work.places.length ? await compare(p, work.places, ask, signal) : { state: 'unsure', why: 'There were no words to look through.' }
        if (v.state !== 'there' && work.also) {
          const more = await work.also(p, signal), other = more.length ? await compare(p, more, ask, signal) : null
          if (other?.state === 'there') v = other
        }
        if (v.state !== 'there' && work.none) v = { state: 'missing' }
        if (v.state !== 'there' && !v.where && work.unread) v = { state: 'unsure', where: work.unread.length > 1 ? `${work.unread[0]} and ${work.unread.length - 1} more` : work.unread[0]! }
        Object.assign(p, { state: v.state, ...(v.where ? { where: v.where } : {}), ...(v.found ? { found: v.found } : {}), at: new Date().toISOString() })
        this.#save(check)
      }
    } catch (e) {
      check.problem = signal.aborted ? 'It was stopped before it was done.' : `It could not be checked: ${words(e)}`
    }
    delete check.looking
    // Stopped, not to be checked, or only one thing that is there: then a line about it says nothing.
    if (check.itself && (check.problem || ((check.points.length < 2 || check.unread) && check.points.every((p) => p.state !== 'missing')))) this.#drop(check)
    else this.#save(check)
    return check
  }

  /** Asked for by the user, or by the app `itself`. It answers at once and goes on behind. */
  check(sessionId: string, messageId: string | undefined, text: string, work: () => Promise<Work>, ask: Ask, itself = false): AskedCheck {
    if (!text.trim()) throw new Error('There is nothing to check against. Write what was asked.')
    for (const c of this.list(sessionId)) if (c.looking && (c.messageId ?? '') === (messageId ?? '')) return c
    const check = this.#new(sessionId, messageId, itself), control = new AbortController()
    this.#running.set(check.id, control)
    this.#save(check)
    const out = structuredClone(check)
    const task: Promise<void> = work().catch((e: unknown): Work => ({ places: [], problem: words(e) })).then((w) => this.judge(check, text, w, ask, control.signal)).then(() => {}, (e: unknown) => console.error('asked:', words(e)))
      .finally(() => { this.#running.delete(check.id); this.#tasks.delete(task) })
    this.#tasks.add(task)
    return out
  }

  /** At the end of a round that goes on until everything is there. The points are found once for the same order. */
  async round(sessionId: string, messageId: string, ask: Ask, signal: AbortSignal, had?: { text: string; points: Found[]; unread?: true }): Promise<{ check: AskedCheck; had: { text: string; points: Found[]; unread?: true } }> {
    const text = this.order(sessionId, messageId), same = had?.text === text && !had.unread ? had.points : undefined
    const check = await this.judge(this.#new(sessionId, messageId), text, await this.changed(sessionId, messageId), ask, signal, same)
    signal.throwIfAborted()
    return { check, had: { text, points: check.points.map((p) => ({ text: p.text, quote: p.quote })), ...(check.unread ? { unread: true as const } : {}) } }
  }
}
