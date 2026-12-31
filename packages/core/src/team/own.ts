import { readFileSync, realpathSync, statSync } from 'node:fs'
import path from 'node:path'

/**
 * What the settings of a project itself would make Git start. A folder that somebody downloaded can bring a `.git/config` of its own, and Git runs the programs named
 * there also when it only compares files. The user's own settings, for the whole computer, are theirs and stay as they are.
 */
export interface OwnSettings { /** Kinds of filters that would run while files are only looked at. */ filters: string[]; /** Would run when files are written or saved. */ writes: string[]; /** Would run on the way to another computer. */ far: string[]; /** The project says its files lie in this other folder. */ elsewhere?: string }

/** Programs everybody installs for this, by their bare name. They come from the computer and not from the project. */
const KNOWN = /^"?git-(?:lfs|crypt)"?(?: [\w%-]+)*$/
const HELPER = /^(?:(?:manager|manager-core|wincred|store|cache|osxkeychain|libsecret)(?: [\w=-]+)*)?$/
/** Another key for this project is all it may say. A file with settings of ssh could name programs again. */
const SSH = /^"?ssh(?:\.exe)?"?(?: -i "?[\w./:~\\-]+"?| -o IdentitiesOnly=yes)*$/

/** Reads what `git config --show-scope --null --list` prints. */
export function ownSettings(printed: string): OwnSettings {
  const all = printed.split('\0'), users = new Set<string>(), own: [string, string][] = []
  for (let i = 0; i + 1 < all.length; i += 2) {
    const line = all[i + 1]!, cut = line.indexOf('\n'), key = cut < 0 ? line : line.slice(0, cut), value = cut < 0 ? '' : line.slice(cut + 1)
    if (all[i] === 'local' || all[i] === 'worktree') own.push([key, value]); else users.add(`${key}\n${value}`)
  }
  const filters = new Set<string>(), writes = new Set<string>(), far = new Set<string>()
  let elsewhere: string | undefined
  for (const [key, value] of own) {
    if (key === 'core.worktree') elsewhere = value
    // The same as the user says for the whole computer.
    if (!value.trim() || users.has(`${key}\n${value}`)) continue
    const filter = /^filter\.([^]+)\.(?:clean|smudge|process)$/.exec(key)
    if (filter) { if (!KNOWN.test(value)) { filters.add(filter[1]!); writes.add(key) } } else if (/^merge\.[^]+\.driver$|^gpg\.(?:[^]+\.)?program$|^gpg\.ssh\.defaultkeycommand$/.test(key)) writes.add(key)
    else if (/^core\.(?:gitproxy|askpass|alternaterefscommand)$|^remote\.[^]+\.(?:uploadpack|receivepack|vcs)$/.test(key) || (key === 'core.sshcommand' && !SSH.test(value)) || (/^credential\.(?:[^]+\.)?helper$/.test(key) && !HELPER.test(value))) far.add(key)
  }
  return { filters: [...filters], writes: [...writes], far: [...far], ...(elsewhere === undefined ? {} : { elsewhere }) }
}

const NET = /^\s*"?(?:\\\\|\/\/)/m, LEADS = /^\s*(?:\[[^\]\n]*\]\s*)?(?:path|excludesfile|attributesfile|worktree|hookspath)\s*=[\s"]*(?:\\|\/\/)/im
/** Whether Git would go to another computer by only reading this project. On Windows even that hands over the user's sign-in. Looked up without Git. */
export function leadsAway(top: string): boolean {
  if (process.platform !== 'win32' || NET.test(top)) return false
  const text = (file: string): string => { try { const is = statSync(file); return is.isFile() && is.size <= 2e6 ? readFileSync(file, 'utf8') : '' } catch { return '' } }
  let own = path.join(top, '.git')
  const to = /^gitdir:\s*(.+)$/m.exec(text(own))?.[1]?.trim()
  if (to) { if (NET.test(to)) return true; own = path.resolve(top, to) }
  const common = text(path.join(own, 'commondir')).trim()
  if (NET.test(common)) return true
  const shared = common ? path.resolve(own, common) : own
  return [own, shared].some((f) => LEADS.test(text(path.join(f, 'config'))) || LEADS.test(text(path.join(f, 'config.worktree')))) || NET.test(text(path.join(shared, 'objects', 'info', 'alternates')))
}
export const samePlace = (a: string, b: string): boolean => { try { return realpathSync.native(a) === realpathSync.native(b) } catch { return false } }

const WRITES = new Set(['add', 'am', 'apply', 'checkout', 'checkout-index', 'cherry-pick', 'commit', 'merge', 'rebase', 'reset', 'restore', 'revert', 'rm', 'stash', 'switch', 'update-index', 'worktree']), FAR = new Set(['fetch', 'ls-remote', 'pull', 'push'])
/** Which command of Git this is. */
export function commandOf(args: readonly string[]): string { for (let i = 0; i < args.length; i++) if (args[i] === '-c' || args[i] === '-C') i++; else if (!args[i]!.startsWith('-')) return args[i]!; return '' }
/** What stands before the arguments so that nothing of the project runs, or why it isn't done at all. */
export function guarded(own: OwnSettings, args: readonly string[]): { before: string[] } | { no: string } {
  const command = commandOf(args), named = FAR.has(command) ? own.far : WRITES.has(command) || (command === 'cat-file' && args.includes('--filters')) ? own.writes : []
  const looks = command === 'worktree' && !args.includes('add')
  if (named.length && !looks) return { no: `The settings of this project start a program of their own for this (${named.slice(0, 3).join(', ').slice(0, 200)}). Look at .git/config. If you trust it, do this step in the terminal.` }
  // An empty one is none. A name that can't stand in an argument is no name anybody uses.
  if (own.filters.some((f) => !/^[\w. -]+$/.test(f))) return { no: 'The settings of this project name a filter in a way the app doesn’t follow. Look at .git/config.' }
  return { before: own.filters.flatMap((f) => [['clean', ''], ['smudge', ''], ['process', ''], ['required', 'false']].flatMap(([k, v]) => ['-c', `filter.${f}.${k}=${v}`])) }
}
/** Without this Git looks for changes inside of another project in this one, and there its settings count again. */
export function shallow(args: string[]): string[] {
  const command = commandOf(args)
  if ((command !== 'diff' && command !== 'status') || args.some((a) => a.startsWith('--ignore-submodules'))) return args
  const at = args.indexOf(command) + 1
  return [...args.slice(0, at), '--ignore-submodules=dirty', ...args.slice(at)]
}
