import { execFile } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import type { IPty } from 'node-pty'
import type { Terminal } from '@app/shared'
import type { Terminals } from '../parts.ts'
import { Output } from './output.ts'
import { isFolder, normalShell, shellEnv, type Shell } from './shell.ts'

const MOST = 20
/** Programs get this long to end by themselves before they are ended. */
const GRACE_MS = 1_500

interface Open { info: Terminal; pty: IPty; output: Output; ended: Promise<void> }

/** Real terminals for the user. `shell` is only for tests. */
export function openTerminals(shell: () => Shell = normalShell): Terminals {
  const all = new Map<string, Open>()
  const hears = new Set<(o: { id: string; data: string }) => void>()
  const sees = new Set<(all: Terminal[]) => void>()
  /** Terminals that were closed but whose programs are still ending. */
  const ending = new Set<Promise<void>>()
  let stopped = false

  const list = (): Terminal[] => [...all.values()].map((t) => ({ ...t.info }))
  const changed = (): void => { const now = list(); for (const s of sees) s(now) }
  const need = (id: string): Open => { const t = all.get(id); if (!t) throw new Error('This terminal is no longer there.'); return t }
  const end = (t: Open): void => {
    t.output.drop()
    if (t.info.state === 'closed') return
    const done = stop(t).catch(() => {})
    ending.add(done)
    void done.then(() => ending.delete(done))
  }

  return {
    list,
    async open({ folder, columns, rows }) {
      if (!isFolder(folder)) throw new Error('This folder was not found.')
      const { spawn } = await import('node-pty').catch((e: unknown) => { throw new Error('The terminal does not work on this system.', { cause: e }) })
      if (stopped) throw new Error('The app is closing.')
      if (all.size >= MOST) throw new Error(`There are already ${MOST} terminals open. Close one first.`)
      const s = shell()
      let pty: IPty
      try { pty = spawn(s.program, s.args, { name: 'xterm-256color', cwd: folder, cols: size(columns, 80), rows: size(rows, 24), env: shellEnv() }) } catch (e) { throw new Error(`${s.name} could not be started.`, { cause: e }) }

      const id = randomBytes(8).toString('hex')
      const names = new Set([...all.values()].filter((t) => t.info.folder === folder).map((t) => t.info.title))
      let title = s.name
      for (let n = 2; names.has(title); n++) title = `${s.name} ${n}`
      const output = new Output((data) => { for (const h of hears) h({ id, data }) }, (hold) => { try { if (hold) pty.pause(); else pty.resume() } catch { /* it just ended */ } })
      const info: Terminal = { id, folder, title, state: 'open', exitCode: null }
      const ended = new Promise<void>((ok) => {
        pty.onExit(({ exitCode }) => {
          if (all.has(id)) output.finish()
          info.state = 'closed'
          info.exitCode = exitCode
          ok()
          if (all.has(id)) changed()
        })
      })
      pty.onData((data) => { if (all.has(id)) output.add(data) })
      all.set(id, { info, pty, output, ended })
      changed()
      return { ...info }
    },
    write(id, data) { const t = all.get(id); if (t?.info.state === 'open') t.pty.write(data) },
    resize(id, columns, rows) {
      const t = all.get(id)
      // It can end between the question and the answer. Then there is nothing to resize.
      if (t?.info.state === 'open') try { t.pty.resize(size(columns, 80), size(rows, 24)) } catch { /* see above */ }
    },
    read: (id) => need(id).output.read(),
    close(id) {
      const t = all.get(id)
      if (!t) return
      all.delete(id)
      end(t)
      changed()
    },
    onOutput(listener) { hears.add(listener) },
    onChange(listener) { sees.add(listener) },
    async closeAll() {
      stopped = true
      const open = [...all.values()]
      all.clear()
      open.forEach(end)
      await Promise.all(ending)
    },
  }
}

const size = (n: number, usual: number): number => (Number.isFinite(n) ? Math.min(500, Math.max(2, Math.round(n))) : usual)

/** Ends the shell and everything that still uses its terminal. A program with a window of its own, started from here, stays. */
async function stop(t: Open): Promise<void> {
  const late = (ms: number): Promise<void> => new Promise((ok) => { setTimeout(ok, ms).unref() })
  try { t.pty.resume() } catch { /* already ended */ }
  if (process.platform === 'win32') {
    t.pty.kill() // ends every program of this console
    return await Promise.race([t.ended, late(GRACE_MS * 2)])
  }
  const tty = (await ps(['-o', 'tty=', '-p', String(t.pty.pid)]))[0]
  // Each with the time it began, so a number that somebody else got meanwhile is not taken for it.
  const those = async (...which: string[]): Promise<string[]> => (await ps(['-o', 'pid=', '-o', 'lstart=', ...which])).filter((l) => parseInt(l) > 1 && parseInt(l) !== process.pid)
  const before = tty && !tty.startsWith('?') ? await those('-t', tty) : []
  // The shell takes the terminal with it when it ends, so they can't be found by the terminal any more.
  const left = async (): Promise<string[]> => (before.length ? (await those('-p', before.map((l) => parseInt(l)).join(','))).filter((l) => before.includes(l)) : [])
  t.pty.kill('SIGHUP')
  await Promise.race([t.ended, late(GRACE_MS)])
  // The others get the same moment to end. Some ignore the polite request.
  const gone = async (): Promise<void> => { for (const from = Date.now(); Date.now() - from < GRACE_MS && (await left()).length;) await late(50) }
  await gone()
  for (const l of await left()) try { process.kill(parseInt(l), 'SIGKILL') } catch { /* gone */ }
  await Promise.all([gone(), Promise.race([t.ended, late(GRACE_MS)])])
}
const ps = (args: string[]): Promise<string[]> => new Promise((ok) => { execFile('ps', args, (_, out) => ok(String(out ?? '').split('\n').map((l) => l.trim()).filter(Boolean))) })
