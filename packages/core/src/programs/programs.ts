import { readdirSync } from 'node:fs'
import path from 'node:path'
import type { ProgramHere } from '@app/shared'
import { split, type ShellKind } from '../agent/lines.ts'
import { run } from '../hardware/run.ts'
import { Help, type HelpParts } from './help.ts'
import { installOf, lookUp, sayInstall, type InstallParts } from './install.ts'
import { cameTrue, fitting, suits, unwritten } from './patterns.ts'
import { PROGRAMS } from './table.ts'

const WINDOWS = process.platform === 'win32'
/** How a program can end on Windows, the one that starts first in front. */
const ENDINGS = WINDOWS ? ['.exe', '.cmd', '.bat', '.com', '.ps1'] : ['']
/** These start what stands behind them. */
const HANDS_ON = new Set(['&', '.', 'cmd', 'powershell', 'pwsh', 'bash', 'sh', 'zsh', 'env', 'sudo', 'xargs', 'start', 'start-process', 'saps', 'invoke-expression', 'iex', 'timeout', 'nohup', 'npx', 'time', 'nice', 'exec', 'command', 'eval', 'find', 'wsl'])
const ENDING = /\.(exe|cmd|bat|com|ps1)$/i
/** Together with the sentence about the order of ways about 100 tokens. */
const ROOM = 220

/** Where each known program lies, by its full path. Only names of files are read, nothing is started. Folders that aren't whole paths are left out: they would depend on the project. */
export function findPrograms(paths: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const dir of paths.split(path.delimiter).map((d) => d.replace(/^"|"$/g, ''))) {
    if (!path.isAbsolute(dir)) continue
    let names: Set<string>
    try { names = new Set(readdirSync(dir).map((n) => (WINDOWS ? n.toLowerCase() : n))) } catch { continue }
    // Without Python, Windows has a file of this name that only opens its store.
    const store = WINDOWS && /\\WindowsApps\\?$/i.test(dir) && ![...names].some((n) => n.startsWith('pythonsoftwarefoundation'))
    for (const name of PROGRAMS.keys()) {
      if (found.has(name) || (store && name === 'python')) continue
      const end = ENDINGS.find((e) => names.has(name + e))
      if (end !== undefined) found.set(name, path.join(dir, name + end))
    }
  }
  return found
}

/** Windows gives a running program no news of its PATH, so what was installed since is read from where Windows keeps it. */
async function freshPath(): Promise<string> {
  const now = process.env.PATH ?? ''
  if (!WINDOWS) return now
  const reg = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'reg.exe')
  const kept = await Promise.all(['HKCU\\Environment', 'HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'].map((k) => run(reg, ['query', k, '/v', 'Path'], 4_000)))
  const known = new Set(now.split(path.delimiter).map((d) => d.toLowerCase().replace(/\\$/, '')))
  const more = kept.flatMap((t) => /REG_(?:EXPAND_)?SZ\s+(.+)/.exec(t ?? '')?.[1]?.trim().split(';') ?? []).map((d) => d.replace(/%([^%]+)%/g, (all, n: string) => process.env[n] ?? all)).filter((d) => path.isAbsolute(d) && !known.has(d.toLowerCase().replace(/\\$/, '')))
  return more.length ? [now, ...new Set(more)].join(path.delimiter) : now
}

export interface ProgramsParts { paths?: () => Promise<string>; ask?: (file: string, args: string[]) => Promise<string | null>; /** How a program is asked for its help, and where that is kept. */ help?: Omit<HelpParts, 'at'>; /** How an installer is asked about a package. */ install?: InstallParts; /** Which of the app's own patterns worked here, and how often. */ worked?: { read(): Record<string, number> | null; write(all: Record<string, number>): void }; /** Turned off by the user. */ off?: () => readonly string[] }
/** Which programs are on this computer. A model that isn't told about them says that it can't. */
export class Programs {
  #found = new Map<string, string>()
  #signedIn: boolean | null = null
  #paths: () => Promise<string>
  #ask: (file: string, args: string[]) => Promise<string | null>
  #running: Promise<string[]> | null = null
  onChange: () => void = () => {}
  #help: Help
  #off: () => readonly string[]
  #install: InstallParts
  #worked: ProgramsParts['worked']
  constructor(parts: ProgramsParts = {}) { this.#paths = parts.paths ?? freshPath; this.#ask = parts.ask ?? ((f, a) => run(f, a, 6_000)); this.#off = parts.off ?? (() => []); this.#install = parts.install ?? {}; this.#worked = parts.worked; this.#help = new Help({ ...parts.help, at: (n) => (this.isOn(n) ? this.at(n) : null) }) }

  /** Looks again, and gives back what is new. */
  look(): Promise<string[]> { return (this.#running ??= this.#look().finally(() => { this.#running = null })) }
  async #look(): Promise<string[]> {
    const paths = await this.#paths(), before = this.#found
    this.#found = findPrograms(paths)
    // Commands of the model shall find it too, without a new start of the app.
    if (paths !== process.env.PATH && this.#found.size) process.env.PATH = paths
    const gh = this.#found.get('gh')
    // A script can't be started without a shell, and this one is a real program everywhere. The key is never asked for.
    const said = gh && !/\.(cmd|bat|ps1)$/i.test(gh) ? await this.#ask(gh, ['auth', 'status', '--hostname', 'github.com']) : null
    this.#signedIn = gh ? said !== null && /logged in to github\.com/i.test(said) : null
    this.onChange()
    return [...this.#found.keys()].filter((n) => !before.has(n))
  }
  /** After a command: something may have been installed, or a name wasn't found. Gives back a line for the model when there is something new. */
  /** `request`: what the user had asked for. Of a command that worked only the app's own pattern is kept. */
  async after(command: string, output: string, kind?: ShellKind, request = ''): Promise<string> {
    if (kind && request && this.#worked && !/\[(It ended with code|Stopped after|The user stopped|It did not go on)/.test(output)) this.#keep(command, kind, request)
    return await this.#new(command, output) + (kind ? await this.#help.after(command, output, kind).catch(() => '') : '')
  }
  #keep(command: string, kind: ShellKind, request: string): void {
    const all = split(command, kind)
    if (typeof all === 'string') return
    const found = all.flatMap(({ words }) => cameTrue(request, words))
    if (!found.length) return
    const now = { ...this.#worked!.read() }
    for (const f of new Set(found)) now[f] = Math.min(99, (now[f] ?? 0) + 1)
    this.#worked!.write(now)
  }
  async #new(command: string, output: string): Promise<string> {
    const installs = /\b(winget|choco|scoop|brew|apt|apt-get|dnf|pacman)\b[^\n]*\b(install|add|upgrade|-S)\b|\b(npm|pnpm)\b[^\n]*\s(-g|--global)\b|\bpipx? install\b|\buv tool install\b/.test(command)
    if (!installs && !/command not found|is not recognized|n.est pas reconnu|wurde nicht als|no se reconoce|non è riconosciuto|CommandNotFoundException/i.test(output)) return ''
    const more = await this.look().catch(() => [])
    return more.length ? `\n[New on this computer now: ${more.join(', ')}.]` : ''
  }
  /** What stands beside a message of the user: exact commands of programs that are here, or what a program they name prints about itself. '' when nothing fits. */
  async fits(request: string, tools: readonly string[]): Promise<string> {
    const lines = fitting(request, (n) => this.isOn(n), tools, this.#worked?.read() ?? {}), other = unwritten(request, this.names())
    return [lines, other ? await this.#help.short(other).catch(() => '') : ''].filter(Boolean).join('\n')
  }
  /** Known programs that fit a request: those that are here, and those that could be installed. */
  suit(request: string): { here: string[]; absent: string[] } {
    const all = suits(request)
    return { here: all.filter((n) => this.isOn(n)), absent: all.filter((n) => !this.#found.has(n)) }
  }
  /** Something can be installed here. */
  get installs(): boolean { return ['winget', 'brew', 'apt'].some((n) => this.isOn(n)) }
  /** For a command that installs something: the question to the user with name, maker and size, or why it can't be done. null for all others. */
  async installing(command: string, kind: ShellKind): Promise<{ why: string } | { no: string } | null> {
    const wish = installOf(command, kind)
    if (!wish) return null
    if (typeof wish === 'string') return { no: wish }
    // Without the installer the command fails by itself, and the usual question stands before it.
    if (!this.at(wish.by)) return null
    const facts = await lookUp(wish, (n) => this.at(n), this.#install).catch(() => null)
    return facts ? { why: sayInstall(wish, facts) } : { no: `${wish.by} knows no package that is called exactly ${wish.id}. Search for it first.` }
  }
  /** Why a command doesn't run: it starts a program that the user turned off, or installs something in a way nobody can judge. A script of the project can still start one, the app can't look into every file. */
  refuses(command: string, kind: ShellKind): string | null {
    const wish = installOf(command, kind)
    if (typeof wish === 'string') return wish
    const off = this.#off()
    if (!off.length) return null
    const all = split(command, kind), bare = (w: string): string => w.split(/[\\/]/).at(-1)!.replace(ENDING, '').toLowerCase()
    // What can't be read, or is handed to another program to start, counts wherever the name stands.
    const name = typeof all === 'string' ? command.split(/[\s"'`;|&(){}=]+/).map(bare).find((w) => off.includes(w))
      : all.flatMap(({ words }) => (HANDS_ON.has(bare(words[0] ?? '')) ? words.flatMap((w) => w.split(/[\s"'`;|&(){}=]+/)) : words.slice(0, 1))).map(bare).find((w) => off.includes(w))
    return name ? `The user turned ${name} off, so this was not run. Do it another way, or say that they can turn it on under Settings, Permissions, What it can use.` : null
  }
  /** It is here, and the user has not turned it off. */
  isOn(name: string): boolean { return this.#found.has(name) && !this.#off().includes(name) }
  at(name: string): string | null { return this.#found.get(name) ?? null }
  get signedIn(): boolean | null { return this.#signedIn }
  names(): string[] { return [...this.#found.keys()].filter((n) => this.isOn(n)) }
  list(): ProgramHere[] {
    return [...PROGRAMS].filter(([n]) => this.#found.has(n)).map(([name, p]) => ({ name, about: p.about, ...(this.isOn(name) ? {} : { off: true as const }), ...(name === 'gh' && this.#signedIn !== null ? { signedIn: this.#signedIn } : {}) }))
  }
  /** Known programs that are not here. How one installs programs belongs to the system, so those are left out. */
  absent(): ProgramHere[] { return [...PROGRAMS].filter(([n, p]) => !p.quiet && p.group !== 'packages' && !this.#found.has(n)).map(([name, p]) => ({ name, about: p.about })) }
  /** One line for the instructions. '' when nothing was found. */
  line(): string {
    const groups = new Map<string, string[]>()
    let room = ROOM
    for (const [name, p] of PROGRAMS) {
      if (p.quiet || !this.isOn(name)) continue
      const word = name === 'gh' ? `gh (GitHub${this.#signedIn ? ', signed in' : ''})` : name
      if ((room -= word.length + 2) < 0) break
      groups.set(p.group, [...(groups.get(p.group) ?? []), word])
    }
    return [...groups.values()].map((g) => g.join(', ')).join('; ')
  }
}
