import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/** What the open app writes down about itself: which build it is, and whether it stays although this other one wants its place. */
interface Open { pid: number; mark: string; stays?: number }
/** What a second start tells the open app. */
export interface Newcomer { mark: string; pid: number }

/** The same for the same build, whenever and wherever it was made. */
export function markOf(out: string): string {
  const hash = createHash('sha256')
  const walk = (at: string): void => {
    for (const name of readdirSync(join(out, at)).sort()) {
      const path = join(at, name)
      if (statSync(join(out, path)).isDirectory()) walk(path)
      else if (/\.(c?js|css|html)$/.test(name)) hash.update(path).update(readFileSync(join(out, path)))
    }
  }
  walk('')
  return hash.digest('hex').slice(0, 16)
}

/** The note about the open app, in the folder of its window. */
export class Note {
  #folder: string
  #file: string
  constructor(folder: string) { this.#folder = folder; this.#file = join(folder, 'open.json') }
  read(): Open | null { try { const o = JSON.parse(readFileSync(this.#file, 'utf8')) as Open; return typeof o.pid === 'number' && typeof o.mark === 'string' ? o : null } catch { return null } }
  write(open: Open): void { try { writeFileSync(this.#file, JSON.stringify(open)) } catch { /* Then a newer version asks the user to close this one. */ } }
  remove(): void { rmSync(this.#file, { force: true }) }
  /** Is an app open at all? Chromium keeps this file as long as it runs. */
  held(): boolean { try { return process.platform === 'win32' ? existsSync(join(this.#folder, 'lockfile')) : !!lstatSync(join(this.#folder, 'SingletonLock')) } catch { return false } }
}

export interface Waiting { lock(): boolean; sleep(ms: number): void; /** Asks the user to close the old window, and comes back when they pressed OK. */ ask(text: 'old' | 'stuck'): void }
const STEP_MS = 200, LEAVES_MS = 20_000, DECIDES_MS = 60 * 60_000

/**
 * A second start. The same build only brings the open window to the front. Another build takes its place: the open one closes
 * itself, after asking when it is at work. True when the place is free and taken.
 */
export function takePlace(note: Note, me: Newcomer, w: Waiting): boolean {
  const open = note.read()
  if (open?.mark === me.mark) return false
  const free = (ms: number): 'free' | 'stays' | 'held' => {
    for (let t = 0; t < ms; t += STEP_MS) {
      if (!note.held()) return 'free'
      if (note.read()?.stays === me.pid) return 'stays'
      w.sleep(STEP_MS)
    }
    return 'held'
  }
  // One from before this note existed can't close itself. Neither can one that hangs.
  let now: ReturnType<typeof free> = 'held'
  if (open) {
    now = free(LEAVES_MS)
    if (now === 'held' && note.read()?.stays === -me.pid) now = free(DECIDES_MS)
  }
  for (let asked = 0; now === 'held' && asked < 2; asked++) { w.ask(open ? 'stuck' : 'old'); now = free(LEAVES_MS / 2) }
  return now === 'free' && w.lock()
}
