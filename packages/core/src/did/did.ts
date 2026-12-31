import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import type { AppEvent, Did, DidKind, Schedule, Session, Steered } from '@app/shared'

interface DidOptions {
  db: DatabaseSync
  /** null: gone, or one of which nothing is written down. */
  session: (id: string) => Session | null
  /** The words of a fact, or null when it was forgotten. */
  fact: (id: number) => string | null
  forget: (id: number) => void
  steered: (sessionId?: string) => Steered[]
  steerBack: (id: string) => Promise<unknown>
  schedules: () => Schedule[]
  removeSchedule: (id: string) => void
  undo: (sessionId: string, messageId: string) => Promise<{ left: { path: string; why: string }[] }>
  accountBack: (sessionId: string, callId: string) => Promise<void>
  /** What was written into kept programs. */
  writes: (sessionId?: string) => { write: string; at: string; sessionId: string; name: string; key: string; back: boolean }[]
  writeBack: (write: string) => void
}
/** As it is written down. `ref`: what is needed to take it back. */
interface Row { id: string; at: string; sessionId: string; kind: DidKind; text: string; ref: string; fact?: number; can?: true; done?: true; why?: string }

const line = (t: string, most = 160): string => { const x = t.replace(/\s+/g, ' ').trim(); return x.length > most ? `${x.slice(0, most - 1)}…` : x }

export class DidList {
  #o: DidOptions
  /** Calls that were asked and aren't done yet. */
  #calls = new Map<string, { tool: string; summary: string }>()

  constructor(o: DidOptions) {
    this.#o = o
    o.db.exec('CREATE TABLE IF NOT EXISTS did (id TEXT PRIMARY KEY, session TEXT NOT NULL, at TEXT NOT NULL, value TEXT NOT NULL) STRICT')
    o.db.exec('CREATE INDEX IF NOT EXISTS did_at ON did (at)')
  }
  #put(r: Row): void { this.#o.db.prepare('INSERT INTO did VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').run(r.id, r.sessionId, r.at, JSON.stringify(r)) }
  #get(id: string): Row | null { const r = this.#o.db.prepare('SELECT value FROM did WHERE id = ?').get(id) as { value: string } | undefined; return r ? JSON.parse(r.value) as Row : null }
  #mark(id: string, back = true): void { const r = this.#get(id); if (!r) return; const { done: _, ...rest } = r; this.#put(back ? { ...rest, done: true } : rest) }

  onEvent(e: AppEvent): void {
    const s = e.sessionId
    if (e.type === 'session.deleted') { this.#o.db.prepare('DELETE FROM did WHERE session = ?').run(s); return }
    if (e.type === 'tool.asked') { this.#calls.set(`${s} ${e.callId}`, { tool: e.tool, summary: e.summary }); return }
    // Brought back again, it counts again and can be taken back once more. Where no file could be changed, everything is as it was.
    if (e.type === 'answer.undone' || e.type === 'answer.redone') { if (e.restored.length || (e.type === 'answer.undone' && !e.left.length)) this.#mark(`files ${s} ${e.messageId}`, e.type === 'answer.undone'); return }
    if (e.type === 'tool.back') return this.#mark(`call ${s} ${e.callId}`)
    if (e.type !== 'tool.done' && e.type !== 'answer.changed') return
    const chat = this.#o.session(s)
    if (e.type === 'answer.changed') {
      if (chat && e.files.length) this.#put({ id: `files ${s} ${e.messageId}`, at: e.at, sessionId: s, kind: 'files', ref: e.messageId, can: true, text: `Changed ${e.files.length === 1 ? line(e.files[0]!.path) : `${e.files.length} files`}${chat.folder ? ` in ${path.basename(chat.folder)}` : ''}` })
      return
    }
    const call = this.#calls.get(`${s} ${e.callId}`)
    this.#calls.delete(`${s} ${e.callId}`)
    if (!chat || !e.ok) return
    const row = { id: `call ${s} ${e.callId}`, at: e.at, sessionId: s, ref: e.callId }
    if (e.did) this.#put({ ...row, kind: 'account', text: line(e.did), ...(e.back ? { can: true as const } : { why: 'What was done there can\'t be taken back from here.' }) })
    else if (e.fact !== undefined) this.#put({ ...row, kind: 'memory', text: '', fact: e.fact, can: true })
    else if (call?.tool === 'run_command') this.#put({ ...row, kind: 'command', text: line(call.summary), why: 'A command can\'t be taken back.' })
  }

  #shown(r: Row): Did | null {
    const chat = this.#o.session(r.sessionId)
    if (!chat) return null
    let text = r.text, back: string = r.done ? 'done' : r.can ? 'can' : r.why ?? 'It can\'t be taken back.'
    if (r.fact !== undefined) {
      const words = this.#o.fact(r.fact)
      text = words === null ? 'Remembered something that was forgotten since' : `Remembered: ${line(words)}`
      if (words === null) back = 'done'
    }
    return { id: r.id, at: r.at, sessionId: r.sessionId, title: chat.title, kind: r.kind, text, back }
  }
  #steered(x: Steered): Did | null {
    const chat = this.#o.session(x.sessionId)
    if (!chat) return null
    return { id: `steer ${x.id}`, at: x.at, sessionId: x.sessionId, title: chat.title, kind: x.key === 'bot' ? 'bot' : 'setting', text: x.key === 'bot' ? `Set up the bot ${x.now}` : `${x.name}: ${x.was} is now ${x.now}`, back: x.back ? 'done' : 'can' }
  }
  #scheduled(x: Schedule): Did | null {
    const chat = x.madeIn && this.#o.session(x.madeIn.id)
    return chat ? { id: `schedule ${x.id}`, at: x.createdAt, sessionId: chat.id, title: chat.title, kind: 'schedule', text: `${x.remind ? 'Set a reminder' : 'Set up a job'}: ${line(x.title)}`, back: 'can' } : null
  }

  #written(w: ReturnType<DidOptions['writes']>[number]): Did | null {
    const chat = this.#o.session(w.sessionId)
    return chat ? { id: `program ${w.write}`, at: w.at, sessionId: w.sessionId, title: chat.title, kind: 'program', text: line(`Wrote "${w.key}" into ${w.name}`), back: w.back ? 'done' : 'can' } : null
  }

  list(o: { before?: string; most?: number; sessionId?: string } = {}): Did[] {
    const most = Math.min(Math.max(o.most ?? 50, 1), 200), before = o.before ?? '￿'
    const rows = (this.#o.db.prepare(`SELECT value FROM did WHERE at < ?${o.sessionId ? ' AND session = ?' : ''} ORDER BY at DESC LIMIT ?`).all(...(o.sessionId ? [before, o.sessionId, most] : [before, most])) as { value: string }[]).map((r) => this.#shown(JSON.parse(r.value) as Row))
    const others = [...this.#o.writes(o.sessionId).map((w) => this.#written(w)), ...this.#o.steered(o.sessionId).map((x) => this.#steered(x)), ...this.#o.schedules().filter((x) => !o.sessionId || x.madeIn?.id === o.sessionId).map((x) => this.#scheduled(x))].filter((x) => x && x.at < before)
    return [...rows, ...others].filter((x): x is Did => !!x).sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, most)
  }

  async back(id: string): Promise<Did> {
    const [kind, first = '', second = ''] = id.split(' ')
    if (kind === 'steer' || kind === 'schedule') {
      const now = kind === 'steer' ? this.#o.steered().filter((x) => x.id === first).map((x) => this.#steered(x))[0] : this.#o.schedules().filter((x) => x.id === first).map((x) => this.#scheduled(x))[0]
      if (!now) throw new Error('It is not there any more.')
      if (kind === 'steer') await this.#o.steerBack(first); else this.#o.removeSchedule(first)
      return { ...now, back: 'done' }
    }
    if (kind === 'program') {
      // The id of the write may hold spaces of its own.
      const write = id.slice('program '.length), now = this.#o.writes().filter((w) => w.write === write).map((w) => this.#written(w))[0]
      if (!now) throw new Error('It is not there any more.')
      this.#o.writeBack(write)
      return { ...now, back: 'done' }
    }
    const row = this.#get(id), now = row && this.#shown(row)
    if (!row || !now) throw new Error('It is not there any more.')
    if (now.back !== 'can') throw new Error(now.back === 'done' ? 'This was taken back already.' : now.back)
    if (row.kind === 'files') { const r = await this.#o.undo(first, second); if (r.left.length) throw new Error(`Some files stay as they are: ${r.left.map((l) => `${l.path} (${l.why})`).join(', ')}`) }
    else if (row.fact !== undefined) this.#o.forget(row.fact)
    else await this.#o.accountBack(row.sessionId, row.ref)
    // Files say it themselves, by what really happened to them.
    if (row.kind !== 'files') this.#mark(id)
    return { ...now, back: 'done' }
  }
}
