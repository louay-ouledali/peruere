import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { isSecret, type Place } from '../agent/place.ts'
import { gitText, KEY_SHAPES, topOf } from '../team/git.ts'
import type { AccountStep } from './steps.ts'

const KEY = new RegExp(KEY_SHAPES), MOST_FILES = 5_000, LARGE = 2_000_000, MOST = 60e6
/** `found`: files with a key or a password in them. `whole`: everything was looked through. */
interface Leak { found: string[]; whole: boolean }

/** Looks through what a step would carry out of this computer, before it goes. `command`: a commit in the same line isn't made yet, so the files it would take are looked at too. */
export async function leaks(steps: AccountStep[], place: Place, command = ''): Promise<Leak> {
  const found = new Set<string>()
  let whole = true
  const file = (name: string, from: string): void => {
    const s = place.look(name, from)
    if (s.secret) { found.add(s.shown); return }
    try { const at = statSync(s.full); if (!at.isFile()) return; if (at.size > LARGE) return; if (KEY.test(readFileSync(s.full, 'latin1'))) found.add(s.shown) } catch { /* it is gone, or was deleted on purpose */ }
  }
  /** The names git gives back start at the folder it was asked in. */
  const list = async (from: string, args: string[]): Promise<void> => {
    const out = await gitText(from, args, MOST)
    if (out === null) { whole = false; return }
    const names = out.split('\0').filter(Boolean)
    if (names.length > MOST_FILES) whole = false
    for (const n of names.slice(0, MOST_FILES)) file(n, from)
  }
  for (const s of steps) {
    if (!s.takes) continue
    const at = s.in ?? place.root, repo = topOf(at)
    // A commit takes files of the whole repository, also from above the folder the command runs in.
    const top = repo && place.look(repo).inside ? repo : place.root
    if (Array.isArray(s.takes)) { for (const f of s.takes) { try { file(f, at) } catch { whole = false } } continue }
    if (s.takes === 'folder') {
      if (await gitText(at, ['rev-parse', '--git-dir']) !== null) { await list(at, ['ls-files', '-z', '-co', '--exclude-standard']); continue }
      const scan = place.scan(at)
      for (const f of scan.secrets) found.add(f)
      whole &&= scan.whole
      continue
    }
    if (/\bcommit\b/.test(command)) { await list(top, ['ls-files', '-z', '-mo', '--exclude-standard']); await list(top, ['diff', '--cached', '--relative', '--name-only', '-z', '--no-ext-diff']) }
    // To a new place everything goes, also what lies far back. To the known one only what isn't there yet.
    const anew = s.wants === 'publish' || s.names.some((n) => n.label === 'address'), branches = s.names.filter((n) => n.label === 'branch').map((n) => `refs/heads/${n.value}`)
    const log = (from: string[]): Promise<string | null> => gitText(at, ['log', '-p', '--no-color', '--no-ext-diff', '--no-textconv', '--unified=0', '--format=', ...from, ...(anew ? [] : ['--not', '--remotes']), '--'], MOST)
    const text = await log(['HEAD', ...branches]) ?? (branches.length ? await log(['HEAD']) : null)
    if (text === null) { if (!/\bcommit\b/.test(command)) whole = false; continue }
    let now = ''
    for (const l of text.split('\n')) {
      if (l.startsWith('+++ ')) { now = l.slice(4).replace(/^"?b\//, '').replace(/"?\r?$/, ''); if (now !== '/dev/null' && isSecret(path.join(place.root, now))) found.add(now) } else if (l.startsWith('+') && KEY.test(l)) found.add(now)
    }
  }
  return { found: [...found], whole }
}
/** What the model hears, and through it the user. */
export const leakSays = (found: string[]): string => `This was not done, because it would send a key or a password out of this computer. It stands in ${found.slice(0, 5).join(', ')}${found.length > 5 ? ` and ${found.length - 5} more` : ''}. Tell the user which files it is about. A key that is already in a commit stays in the history even when the file is deleted, so the user should also replace the key where it was made. Don't try another way to send it.`
