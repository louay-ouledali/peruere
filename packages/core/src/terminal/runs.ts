import { spawn } from 'node:child_process'
import type { Running } from '@app/shared'
import { clean, endTree, launch, noteFile, readNote, shorten, signedOut, surroundings, type Ran, type Shell } from '../agent/run.ts'
import { SIGN } from '../engine/linux.ts'
import { processTools } from '../engine/windows.ts'
import { Plain } from './plain.ts'

/** Today's way for every command, should the terminal make trouble: with false nothing can ask the user and no server goes on. */
export const IN_TERMINAL = true
const COLUMNS = 120, ROWS = 30, SHOWN = 16_000, KEEP = 60_000
/** This long without a new word, and with words in front of the cursor, it counts as waiting for the user. */
const QUIET_MS = 1_500
/** What a server says at its start is waited for this long, or until it has been quiet for a moment. */
const START_MS = 12_000, CALM_MS = 2_500
/** One that never gets quiet, because it notes every request or a clock, is only listened to for this long after its first word. */
const TALKS_MS = 5_000
const MOST = 5

export interface Begin { id: string; command: string; /** Where it runs, as it was judged. */ from: string; /** The same for the user. */ folder: string; shell: Shell; signal: AbortSignal; signedOut?: boolean; seconds: number }
/** What the tools of one chat may do here. They see nothing of other chats. */
export interface RunDesk {
  ask(b: Begin): Promise<Ran & { answered: boolean; /** What it was waiting for at the end. */ question: string | null }>
  stay(b: Begin): Promise<{ name: string; output: string; ended: boolean; code: number | null }>
  /** What came since the last time. */
  read(name?: string): string
  stop(name?: string): Promise<string>
  /** Servers that run and said at which address of this computer they are. */
  shows?(): { name: string; address: string }[]
}
interface One { info: Running; answer?: (text: string) => void; end: () => void; ended: Promise<void>; /** Draws what it shows, only when somebody is told. */ paint?: () => string; /** Of a server: what the AI has not read yet. */ fresh: string }

/** Commands of the AI that the user can see and answer, and its servers. They are apart from the terminals of the user, and the AI can't reach those. */
export class Runs {
  #all = new Map<string, One>()
  #hears = new Set<(r: Running) => void>()
  #timers = new Map<string, NodeJS.Timeout>()
  /** Dropped before they were gone, such as the server of a deleted chat. */
  #going = new Set<Promise<void>>()
  #closed = false
  #starting = new Map<string, Promise<{ id: string; output: string; ended: boolean; text: string }>>()

  onChange(listener: (r: Running) => void): void { this.#hears.add(listener) }
  list(sessionId: string): Running[] { return [...this.#all.values()].filter((o) => o.info.sessionId === sessionId).map((o) => ({ ...o.info })) }
  answer(sessionId: string, id: string, text: string): void {
    const one = this.#one(sessionId, id)
    if (!one.answer || one.info.state === 'ended') throw new Error('This command takes no answer any more.')
    // One line is one answer. A break in the middle would answer the next question too.
    one.answer(text.replace(/[\r\n]+/g, ' '))
  }
  stop(sessionId: string, id: string): void {
    const one = this.#one(sessionId, id)
    if (one.info.state === 'ended') this.#drop(id); else one.end()
  }
  /** The user starts something that goes on. The AI can read what it says from the beginning, as if it had started it. */
  async start(sessionId: string, b: Begin): Promise<{ id: string; output: string; ended: boolean; text: string }> {
    const same = [...this.#all.values()].find((o) => o.info.sessionId === sessionId && o.info.kind === 'stays' && o.info.state !== 'ended' && o.info.command === b.command)
    if (same) return { id: same.info.id, output: '', ended: false, text: same.info.text }
    // Two clicks at the same moment are one start.
    const key = `${sessionId} ${b.command}`, there = this.#starting.get(key)
    if (there) return there
    const begun = this.#stay(sessionId, b).then((r) => { const one = this.#all.get(b.id); if (one) one.fresh = r.output + one.fresh; return { id: b.id, output: r.output, ended: r.ended, text: one?.info.text ?? r.output } }).finally(() => this.#starting.delete(key))
    this.#starting.set(key, begun)
    return begun
  }
  /** The chat was deleted. */
  forget(sessionId: string): void { for (const [id, o] of this.#all) if (o.info.sessionId === sessionId) { o.end(); this.#drop(id) } }
  /** Waits until the programs are gone, so nothing holds a folder afterwards. */
  async closeAll(): Promise<void> {
    this.#closed = true
    const all = [...this.#all.values()]
    for (const o of all) o.end()
    await Promise.race([Promise.all([...all.map((o) => o.ended), ...this.#going]), new Promise((ok) => { setTimeout(ok, 4_000).unref() })])
    for (const t of this.#timers.values()) clearTimeout(t)
  }
  desk(sessionId: string): RunDesk {
    return { ask: (b) => this.#ask(sessionId, b), stay: (b) => this.#stay(sessionId, b), read: (name) => this.#read(sessionId, name), stop: (name) => this.#end(sessionId, name),
      shows: () => this.list(sessionId).flatMap((r) => { const at = r.kind === 'stays' && r.state !== 'ended' ? /\bhttps?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?(?:\/[\w./-]*)?/.exec(r.text) : null; return at ? [{ name: r.name, address: at[0] }] : [] }) }
  }

  #one(sessionId: string, id: string): One { const o = this.#all.get(id); if (o?.info.sessionId !== sessionId) throw new Error('This command is no longer there.'); return o }
  #drop(id: string): void { const o = this.#all.get(id); if (!o) return; this.#all.delete(id); if (o.info.state !== 'ended') { this.#going.add(o.ended); void o.ended.then(() => this.#going.delete(o.ended)) } o.info.state = 'ended'; o.info.gone = true; this.#tell(o, true) }
  /** The window hears at most seven times in a second. */
  #tell(o: One, now = false): void {
    const { id } = o.info, say = (): void => { clearTimeout(this.#timers.get(id)); this.#timers.delete(id); if (o.paint) o.info.text = o.paint(); for (const h of this.#hears) h({ ...o.info }) }
    if (now) say(); else if (!this.#timers.has(id)) this.#timers.set(id, setTimeout(say, 150))
  }
  #check(signal: AbortSignal): void { signal.throwIfAborted(); if (this.#closed) throw new Error('The app is closing.') }

  /** A command that asks the user something. It gets a real terminal, and the user answers beside the chat. */
  async #ask(sessionId: string, b: Begin): ReturnType<RunDesk['ask']> {
    const [{ spawn: open }, tools] = await Promise.all([import('node-pty').catch((e: unknown) => { throw new Error('The terminal does not work on this system. Use options such as --yes instead.', { cause: e }) }), processTools()])
    this.#check(b.signal)
    const note = noteFile(), [program, args] = launch(b.shell, b.command, note, true), env = b.signedOut ? signedOut(surroundings()) : surroundings()
    // Here somebody can answer.
    if (!b.signedOut) { delete env.GIT_TERMINAL_PROMPT; delete env.GH_PROMPT_DISABLED }
    const pty = open(program, args, { name: 'dumb', cwd: b.from, env: env as Record<string, string>, cols: COLUMNS, rows: ROWS }), screen = new Plain(COLUMNS, ROWS)
    let group: { end(): Promise<void> } | null = null, how: Ran['ended'] = 'itself', last = Date.now(), answered = false, question: string | null = null
    const info: Running = { id: b.id, sessionId, command: b.command, folder: b.folder, kind: 'asks', name: '', state: 'runs', code: null, text: '' }
    const end = (): void => { void group?.end(); try { pty.kill() } catch { /* already ended */ } }
    let over: () => void = () => {}
    const one: One = { info, fresh: '', paint: () => screen.text().slice(-SHOWN), end: () => { how = 'user'; end() }, ended: new Promise((ok) => { over = ok }), answer: (text) => { answered = true; last = Date.now(); info.state = 'runs'; pty.write(`${text}\r`); this.#tell(one) } }
    this.#all.set(b.id, one)
    this.#tell(one, true)
    pty.onData((data) => { screen.write(data); last = Date.now(); info.state = 'runs'; this.#tell(one) })
    // Its number is only known a moment after the start. What it starts before it is in the group would not end with it, so this can't wait long.
    const join = setInterval(() => { if (pty.pid) { group = tools.group(pty.pid, env[SIGN]); clearInterval(join) } }, 10)
    const look = setInterval(() => {
      const asks = Date.now() - last >= QUIET_MS && screen.asks()
      if (asks && info.state === 'runs') { info.state = 'waits'; this.#tell(one, true) }
    }, 250)
    const limit = setTimeout(() => { how = 'time'; question = screen.asks(); end() }, b.seconds * 1_000), stop = one.end
    b.signal.addEventListener('abort', stop, { once: true })
    try {
      const code = await new Promise<number | null>((ok) => { pty.onExit(({ exitCode }) => ok(exitCode)) })
      // The last words can come after the end.
      await new Promise((ok) => { setTimeout(ok, 150) })
      return { output: screen.text(), code: how === 'itself' ? code : null, ended: how, folder: readNote(note), answered, question }
    } finally {
      clearInterval(join); clearInterval(look); clearTimeout(limit); b.signal.removeEventListener('abort', stop)
      await (group as { end(): Promise<void> } | null)?.end(); readNote(note); over(); this.#drop(b.id)
    }
  }

  /** A server. It goes on after the call, until the AI or the user stops it, the chat is deleted or the app closes. */
  async #stay(sessionId: string, b: Begin): ReturnType<RunDesk['stay']> {
    const mine = [...this.#all.values()].filter((o) => o.info.sessionId === sessionId && o.info.kind === 'stays')
    if (mine.filter((o) => o.info.state !== 'ended').length >= MOST) throw new Error(`There are already ${MOST} servers running in this chat. Stop one first.`)
    const tools = await processTools()
    this.#check(b.signal)
    let n = 1
    while (mine.some((o) => o.info.name === `server-${n}`)) n++
    const [program, args] = launch(b.shell, b.command), env = b.signedOut ? signedOut(surroundings()) : surroundings(), child = spawn(program, args, { cwd: b.from, env, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'] })
    const group = child.pid ? tools.group(child.pid, env[SIGN]) : null, info: Running = { id: b.id, sessionId, command: b.command, folder: b.folder, kind: 'stays', name: `server-${n}`, state: 'runs', code: null, text: '' }
    let over: () => void = () => {}, last = Date.now(), first = 0, failed: Error | null = null
    const one: One = { info, fresh: '', end: () => { void endTree(child, group) }, ended: new Promise((ok) => { over = ok }) }
    const take = (data: string): void => { last = Date.now(); first ||= last; one.fresh = (one.fresh + data).slice(-KEEP); info.text = clean(info.text + data).slice(-SHOWN); this.#tell(one) }
    for (const s of [child.stdout, child.stderr]) { s.setEncoding('utf8'); s.on('data', take); s.on('error', () => {}) }
    const finish = (code: number | null): void => { over(); if (info.state === 'ended') return; info.state = 'ended'; info.code = code; if (this.#all.has(b.id)) this.#tell(one, true) }
    child.once('error', (e) => { failed = new Error(`The command could not start: ${e.message}`); finish(null) })
    child.once('exit', (code) => { setTimeout(() => { void endTree(child, group).then(() => finish(code)) }, 150) })
    this.#all.set(b.id, one)
    this.#tell(one, true)
    const from = Date.now(), stop = one.end
    b.signal.addEventListener('abort', stop, { once: true })
    while (info.state !== 'ended' && Date.now() - from < START_MS && !(one.fresh.trim() && (Date.now() - last >= CALM_MS || Date.now() - first >= TALKS_MS))) await new Promise((ok) => { setTimeout(ok, 100) })
    b.signal.removeEventListener('abort', stop)
    if (failed || b.signal.aborted) { one.end(); this.#drop(b.id); if (failed) throw failed as Error }
    const ended = (info.state as Running['state']) === 'ended'
    // Its words go to the chat with the call, so nothing is left to look at.
    if (ended) this.#drop(b.id)
    return { name: info.name, output: this.#news(one), ended, code: info.code }
  }
  #news(o: One): string { const t = clean(o.fresh).trimEnd(); o.fresh = ''; return t }
  #named(sessionId: string, name?: string): One {
    const all = [...this.#all.values()].filter((o) => o.info.sessionId === sessionId && o.info.kind === 'stays'), one = name ? all.find((o) => o.info.name === name) : all.length === 1 ? all[0] : undefined
    if (!one) throw new Error(all.length ? `Say which one: ${all.map((o) => `${o.info.name} (${shorten(o.info.command, 80)})`).join(', ')}.` : 'No server of this chat is running.')
    return one
  }
  #read(sessionId: string, name?: string): string {
    const o = this.#named(sessionId, name), out = this.#news(o) || '(Nothing new.)'
    return `${out}\n[${o.info.name} ${o.info.state === 'ended' ? `has ended${o.info.code === null ? '' : ` with code ${o.info.code}`}` : 'is running'}.]`
  }
  async #end(sessionId: string, name?: string): Promise<string> {
    const o = this.#named(sessionId, name)
    o.end()
    await Promise.race([o.ended, new Promise((ok) => { setTimeout(ok, 3_000).unref() })])
    const out = this.#news(o), gone = (o.info.state as Running['state']) === 'ended'
    if (!gone) throw new Error(`${o.info.name} did not end yet. Look again in a moment.`)
    this.#drop(o.info.id)
    return `${out ? `${out}\n` : ''}[${o.info.name} was stopped.]`
  }
}
