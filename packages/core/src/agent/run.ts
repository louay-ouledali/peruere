import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { stripVTControlCharacters } from 'node:util'
import { SIGN } from '../engine/linux.ts'
import { processTools } from '../engine/windows.ts'
import type { ShellKind } from './lines.ts'

export interface Shell { kind: ShellKind; program: string }
const WINDOWS = process.platform === 'win32'

let found: Shell | undefined
/** Git's Bash on Windows when it is there, because models know it best. Else PowerShell, which every Windows has. */
export function shell(): Shell {
  if (found) return found
  if (!WINDOWS) return (found = { kind: 'bash', program: ['/bin/bash', '/usr/bin/bash', '/bin/sh'].find(existsSync) ?? '/bin/sh' })
  const places = [process.env.ProgramFiles, process.env.ProgramW6432, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')].filter((p) => !!p).map((p) => path.join(p!, 'Git', 'bin', 'bash.exe'))
  const bash = places.find(existsSync)
  return (found = bash ? { kind: 'bash', program: bash } : { kind: 'powershell', program: path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') })
}

/**
 * `note`: a file for the folder in which the command ends. Its name is random for every call, and it is no part of the output, so no program can write one by printing something.
 * Whoever finds out the name can still write there. That gains nothing: `Kept` looks at the folder like at every other path.
 */
export function launch({ kind, program }: Shell, command: string, note?: string, /** Somebody can answer it. */ asks = false, /** Ends at the first line that fails, and a chain of programs fails with each of them. PowerShell knows no such switch. */ strict = false): [string, string[]] {
  // On the same line as the command, so the numbers of lines in its messages stay right. The number it ends with stays its own.
  if (kind === 'bash' && note) command = `trap '{ pwd -W 2>/dev/null || pwd -P; } >"${note.replaceAll('\\', '/').replace(/[$`"]/g, '\\$&').replaceAll("'", `'\\''`)}"' EXIT; ${command}`
  if (kind === 'bash') return [program, program.endsWith('/sh') ? [...(strict ? ['-e'] : []), '-c', command] : ['--noprofile', '--norc', ...(strict ? ['-e', '-o', 'pipefail'] : []), '-c', command]]
  const script = `$ProgressPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; $OutputEncoding=[Text.Encoding]::UTF8\n${command}\n$ok=$?${note ? `; [IO.File]::WriteAllText('${note.replaceAll("'", "''")}', (Get-Location -PSProvider FileSystem).ProviderPath)` : ''}; if ($LASTEXITCODE) { exit $LASTEXITCODE } elseif (-not $ok) { exit 1 }`
  return [program, ['-NoLogo', '-NoProfile', ...(asks ? [] : ['-NonInteractive']), '-OutputFormat', 'Text', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')]]
}

export const noteFile = (): string => path.join(tmpdir(), `folder-${randomBytes(16).toString('hex')}`)
/** Read once and gone. */
export function readNote(note: string): string | null { try { return readFileSync(note, 'utf8').trim() || null } catch { return null } finally { rmSync(note, { force: true }) } }

/** The user's own surroundings, so their tools work, without what belongs to the app, and set so that nothing waits for a key. */
export function surroundings(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: '1', TERM: 'dumb', PAGER: 'cat', GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0', GIT_EDITOR: 'true', GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', PYTHONIOENCODING: 'utf-8', PYTHONUNBUFFERED: '1', ...(process.platform === 'linux' ? { [SIGN]: randomUUID() } : {}) }
  // CDPATH makes `cd src` go somewhere the app doesn't see.
  for (const name of Object.keys(env)) if (/^(CDPATH$|ELECTRON_|APP_(DEV|DATA_DIR|QUIET)$|NODE_OPTIONS$|LLAMA_|FORCE_COLOR$)/.test(name)) delete env[name]
  // A folder that is no whole path would mean one inside the project, and a program there could take the place of a real one.
  for (const name of Object.keys(env)) if (/^path$/i.test(name)) env[name] = env[name]!.split(path.delimiter).filter((d) => path.isAbsolute(d.replace(/^"/, ''))).join(path.delimiter)
  return env
}

/**
 * The same without the sign-ins of git and gh. For code of the project that the app can't read through: what it does in an account in secret fails there.
 * It is no wall. A script made to hurt can take these settings back, or read the keys from their files.
 */
export function signedOut(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const n = Number(env.GIT_CONFIG_COUNT) || 0
  return { ...env, GH_TOKEN: 'signed-out', GITHUB_TOKEN: 'signed-out', GH_ENTERPRISE_TOKEN: 'signed-out', GITHUB_ENTERPRISE_TOKEN: 'signed-out', GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_ASKPASS: 'false', SSH_ASKPASS_REQUIRE: 'never', GIT_SSH_COMMAND: 'ssh -o BatchMode=yes -o PubkeyAuthentication=no -o IdentityAgent=none', GIT_CONFIG_COUNT: String(n + 1), [`GIT_CONFIG_KEY_${n}`]: 'credential.helper', [`GIT_CONFIG_VALUE_${n}`]: '' }
}
/** Whether a program ended because it had no sign-in. */
export const lacksLogin = (output: string): boolean => /\bbad credentials\b|HTTP 401|gh auth login|could not read (?:username|password)|terminal prompts disabled|authentication failed for|invalid username or (?:token|password)|permission denied \(publickey|token in GH_TOKEN is invalid|requires authentication/i.test(output)

const KEEP = 60_000
export interface Ran { output: string; code: number | null; ended: 'itself' | 'time' | 'user'; /** Where it was at its end, when that was asked for and it said so. */ folder?: string | null }

/** Ends a program and everything it started. They get the order at once, and the promise is there when they are gone. */
export function endTree(child: ChildProcess, group: { end(): Promise<void> } | null): Promise<void> {
  let gone = Promise.resolve()
  if (group) gone = group.end()
  else if (child.pid && WINDOWS) { const { pid } = child; gone = new Promise((ok) => { execFile(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'taskkill.exe'), ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => ok()) }) }
  if (child.pid && !WINDOWS) try { process.kill(-child.pid, 'SIGKILL') } catch { /* already gone */ }
  child.kill('SIGKILL')
  return gone
}
/** Runs one command to its end, in the folder, without a window. Everything it started ends with it. */
export async function run(command: string, folder: string, options: { seconds: number; signal: AbortSignal; onOutput?: (text: string) => void; shell?: Shell; /** Without the sign-ins of the user. */ signedOut?: boolean; /** Tells in which folder the command ends. */ follow?: boolean; /** See `launch`. */ strict?: boolean; /** Besides those there are. */ env?: Record<string, string> }): Promise<Ran> {
  const tools = await processTools()
  const note = options.follow ? noteFile() : undefined
  const [program, args] = launch(options.shell ?? shell(), command, note, false, options.strict)
  return new Promise((resolve, reject) => {
    if (options.signal.aborted) return resolve({ output: '', code: null, ended: 'user' })
    const env = { ...(options.signedOut ? signedOut(surroundings()) : surroundings()), ...options.env }
    const child = spawn(program, args, { cwd: folder, env, windowsHide: true, detached: !WINDOWS, stdio: ['ignore', 'pipe', 'pipe'] })
    const group = child.pid ? tools.group(child.pid, env[SIGN]) : null
    let head = '', tail = '', dropped = 0, ended: Ran['ended'] = 'itself', code: number | null = null, waiting = '', timer: NodeJS.Timeout | null = null, over = false
    const tell = (): void => { timer = null; if (waiting) options.onOutput?.(clean(waiting)); waiting = '' }
    const take = (text: string): void => {
      const room = KEEP - head.length
      if (room > 0) head += text.slice(0, room)
      if (text.length > room) { tail += text.slice(Math.max(0, room)); if (tail.length > KEEP * 2) { dropped += tail.length - KEEP; tail = tail.slice(-KEEP) } }
      if (options.onOutput) { waiting = (waiting + text).slice(-KEEP); timer ??= setTimeout(tell, 100) }
    }
    for (const stream of [child.stdout!, child.stderr!]) { stream.setEncoding('utf8'); stream.on('data', take); stream.on('error', () => {}) }
    const endAll = (): void => { void endTree(child, group) }
    const limit = setTimeout(() => { ended = 'time'; endAll() }, options.seconds * 1_000)
    const stop = (): void => { ended = 'user'; endAll() }
    options.signal.addEventListener('abort', stop, { once: true })
    const finish = (): void => {
      if (over) return
      over = true
      clearTimeout(limit)
      options.signal.removeEventListener('abort', stop)
      if (timer) clearTimeout(timer)
      tell()
      resolve({ output: clean(dropped ? `${head}\n[${dropped} characters left out]\n${tail}` : head + tail).trimEnd(), code, ended, ...(note ? { folder: readNote(note) } : {}) })
    }
    child.once('error', (e) => { over = true; clearTimeout(limit); options.signal.removeEventListener('abort', stop); reject(new Error(`The command could not start: ${e.message}`)) })
    child.once('exit', (c) => {
      code = c
      // Something left behind can keep the output open. It gets a moment to say its last words, then it ends too.
      setTimeout(() => { endAll(); setTimeout(finish, 200) }, 100)
    })
    child.once('close', () => { if (code !== null || ended !== 'itself') { endAll(); finish() } })
  })
}

/** Output as a person would see it: no colour codes, and a progress line only in its last state. */
export function clean(text: string): string {
  return stripVTControlCharacters(text).replace(/\r+\n/g, '\n').split('\n').map((l) => (l.includes('\r') ? l.replace(/\r$/, '').split('\r').at(-1)! : l)).join('\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
}
/** Start and end of a long text: the start says what it is, the end usually says what went wrong. */
export function shorten(text: string, max: number): string {
  if (text.length <= max) return text
  const head = Math.floor(max * 0.35), tail = max - head
  return `${text.slice(0, head)}\n[${text.length - max} characters left out]\n${text.slice(-tail)}`
}
