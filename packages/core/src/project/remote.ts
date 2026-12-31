import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import type { CommitName, RemoteLook } from '@app/shared'
import { isSecret, type Place } from '../agent/place.ts'
import { halfDone } from '../plan/copy.ts'
import { bare, git, gitText, KEY_SHAPES, Offline, run, topOf } from '../team/git.ts'
import { local, names, oneLine } from './history.ts'

const LISTED = 20, HELD = 20, /** A name that begins with a dash would be an option for Git, and such a one can start a program. */ PLAIN_NAME = /^[\p{L}\p{N}_][^\s\p{Cc}]*$/u
/** A way from the project's own folder. What lies there came with the project, and Git would run the hooks of it when something is sent. */
export const besideIt = (address: string): boolean => !path.isAbsolute(address) && !/^[^/\\]+:/.test(address)
interface Where { branch: string; remote: string; /** The branch there, and what this computer knows of it. */ to: string; known: string | null }

/** Brings what is saved to the other place and back. Only for the user, one click for each, with the sign-in Git already has, and never with force. */
export class Remote {
  async #where(top: string): Promise<Where | { problem: string; branch?: string }> {
    const branch = (await gitText(top, ['symbolic-ref', '--short', '-q', 'HEAD']))?.trim()
    if (!branch) return { problem: 'No branch is chosen, so nothing can be sent or taken in.' }
    const [remote = '', ref = '', known = ''] = String(await local(top, ['for-each-ref', '--format=%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream)', `refs/heads/${branch}`])).trim().split('\0')
    const all = String(await local(top, ['remote'])).split('\n').map((l) => l.trim()).filter((n) => PLAIN_NAME.test(n)), is = async (r: string): Promise<boolean> => await gitText(top, ['rev-parse', '--verify', '-q', `${r}^{commit}`]) !== null
    if (all.includes(remote) && ref.startsWith('refs/heads/')) return { branch, remote, to: ref.slice(11), known: known && await is(known) ? known : null }
    const first = all.includes('origin') ? 'origin' : all.length === 1 ? all[0]! : null
    if (!first) return { branch, problem: all.length ? 'This project knows several other places. Choose one for this branch in the terminal.' : 'This project knows no other place yet, such as GitHub. Ask the AI to publish it.' }
    const same = `refs/remotes/${first}/${branch}`
    return { branch, remote: first, to: branch, known: await is(same) ? same : null }
  }
  async #list(top: string, range: string[]): Promise<{ all: CommitName[]; count: number }> {
    const count = Number(String(await local(top, ['rev-list', '--count', ...range, '--'])).trim()) || 0
    if (!count) return { all: [], count }
    const lines = String(await local(top, ['log', '--no-show-signature', '--no-color', '--encoding=UTF-8', `--max-count=${LISTED}`, '--format=%H%x00%an%x00%cI%x00%s', ...range, '--'])).split('\n').filter(Boolean)
    return { count, all: lines.map((l) => { const [id = '', who = '', at = '', ...t] = l.split('\0'); return { id, title: oneLine(t.join(' ')) || 'Without a name', who: oneLine(who, 100), at } }) }
  }
  /** What only this computer has. A branch that isn't there yet is compared with all that is known of the other place. */
  #going(w: Where): string[] { return w.known ? [`${w.known}..HEAD`] : ['HEAD', '--not', `--remotes=${w.remote}`] }
  /** By name, and by the shape of a key in any line of these commits, also when a later one took it out again. */
  async #held(top: string, w: Where): Promise<string[]> {
    const log = ['log', '--format=', '--no-show-signature', '--no-renames', '--no-ext-diff', '--no-textconv', '--diff-merges=first-parent', '--name-only', '-z'], how = { ms: 120_000, most: 64e6 }
    const all = names(await local(top, [...log, '--diff-filter=d', ...this.#going(w), '--'], how)), keys = names(await local(top, [...log, '--text', `-G${KEY_SHAPES}`, ...this.#going(w), '--'], how))
    return [...new Set([...all.filter(isSecret), ...keys].map((n) => n.trim()).filter(Boolean))].sort()
  }

  async look(place: Place): Promise<RemoteLook | null> {
    const top = topOf(place.root), head = top && (await gitText(top, ['rev-parse', '--verify', '-q', 'HEAD']))?.trim()
    if (!top || !head) return null
    const none = { ahead: 0, behind: 0, going: [], coming: [], held: [], head }, w = await this.#where(top)
    if ('problem' in w) return { ...none, ...(w.branch ? { branch: w.branch } : {}), problem: w.problem }
    const [going, coming, at, own, attributes, half] = await Promise.all([
      // With the hooks of the project named, though none of them runs, because this asks where they lie.
      this.#list(top, this.#going(w)), w.known ? this.#list(top, [`HEAD..${w.known}`]) : { all: [], count: 0 }, gitText(top, ['remote', 'get-url', '--push', '--all', w.remote]),
      run(top, ['rev-parse', '--git-path', 'FETCH_HEAD', '--git-path', 'hooks/pre-push'], { hooks: true }), gitText(top, ['grep', '--cached', '-l', '-F', '-e', 'filter=lfs', '--', ':(glob)**/.gitattributes']), halfDone(top),
    ])
    const [asked, hook] = (own.code ? '' : String(own.out)).split('\n').filter((l) => l.trim()).map((l) => path.resolve(top, l.trim())), time = ((): string | undefined => { try { return asked ? statSync(asked).mtime.toISOString() : undefined } catch { return undefined } })()
    const open = half ? `A ${half} is not finished in this project. Finish it first.` : undefined, held = going.count ? await this.#held(top, w) : []
    const notTake = !coming.count ? undefined : open ?? (going.count ? 'Both places have new commits, so they have to be put together first. Ask the AI to merge them, or do it in the terminal.' : undefined)
    const notSend = !going.count && w.known ? undefined : open ?? (coming.count ? 'The other place has newer commits. Take them in first.' : attributes?.trim() ? 'This project keeps large files in a place of their own (Git LFS). Send it in the terminal, so they go with it.' : undefined)
    return {
      ...none, branch: w.branch, remote: w.remote, ...(at?.trim() ? { address: bare(at.trim()).split('\n').map((l) => oneLine(l)).join(' and ') } : {}), ...(w.known ? { there: w.to } : {}), ahead: going.count, behind: coming.count, going: going.all, coming: coming.all,
      ...(time ? { asked: time } : {}), held: held.slice(0, HELD), ...(hook && existsSync(hook) ? { checks: true as const } : {}), ...(notTake ? { notTake } : {}), ...(notSend ? { notSend } : {}),
    }
  }
  async #ready(place: Place): Promise<{ top: string; w: Where; now: RemoteLook }> {
    const top = topOf(place.root), now = await this.look(place)
    if (!top || !now) throw new Error('Nothing was saved in this project yet.')
    const w = await this.#where(top)
    if ('problem' in w) throw new Error(w.problem)
    return { top, w, now }
  }
  async fetch(place: Place): Promise<void> {
    const top = topOf(place.root), w = top ? await this.#where(top) : null
    if (!top || !w) throw new Error('This folder has no Git yet.')
    if ('problem' in w) throw new Error(w.problem)
    await git(top, ['fetch', '-q', '--no-auto-gc', '--no-recurse-submodules', w.remote], { ms: 300_000, pressed: true, most: 1e6 }).catch((e: unknown) => far(e, false))
  }
  async take(place: Place): Promise<number> {
    const { top, w, now } = await this.#ready(place)
    if (now.notTake) throw new Error(now.notTake)
    if (!now.behind || !w.known) throw new Error('There is nothing new to take in.')
    // Files of the user stay, also those that Git passes over.
    const r = await run(top, ['merge', '-q', '--ff-only', '--no-autostash', '--no-overwrite-ignore', w.known], { ms: 300_000 })
    if (r.code) throw new Error(/would be overwritten|not uptodate|untracked working tree/i.test(r.err) ? 'Some files the new commits change were changed here too and aren’t saved. Save them or take them back first. Nothing was changed.' : `Git says: ${bare(r.err).trim().split('\n').filter((l) => !/^(hint|aborting)/i.test(l)).at(-1)?.slice(0, 300) || 'nothing'}`)
    return now.behind
  }
  async send(place: Place, head: string, anyway: boolean): Promise<number> {
    const { top, w, now } = await this.#ready(place)
    if (now.head !== head) throw new Error('Something was saved since you looked, so nothing was sent. Look at it again.')
    if (now.notSend) throw new Error(now.notSend)
    if (!now.ahead && now.there) throw new Error('There is nothing to send.')
    if (now.held.length && !anyway) throw new Error('Some files in these commits may hold a password or a key, so nothing was sent.')
    const to = String(await local(top, ['remote', 'get-url', '--push', '--all', w.remote])).split('\n').map((l) => l.trim()).filter(Boolean)
    if (to.some(besideIt)) throw new Error('This project names a folder beside itself as the other place. The app doesn’t send there, because programs could run in it. If you trust it, do it in the terminal.')
    // The branch by its whole name, and no other. Without a plus or a force, Git refuses when something would get lost there.
    await git(top, ['push', '-q', '--no-verify', '--no-signed', '--no-follow-tags', '--recurse-submodules=no', ...(now.there ? [] : ['--set-upstream']), w.remote, `refs/heads/${w.branch}:refs/heads/${w.to}`], { ms: 600_000, pressed: true, most: 1e6 }).catch((e: unknown) => far(e, true))
    return now.ahead
  }
}
/** What goes wrong on the way, in words that say what to do. */
function far(e: unknown, sends: boolean): never {
  const said = e instanceof Error ? e.message : ''
  if (e instanceof Offline || !/^Git says: /.test(said)) throw e
  if (sends && /rejected|fetch first|non-fast-forward/i.test(said) && !/protected|declined|hook/i.test(said)) throw new Error('The other place has newer commits, so nothing was sent. Look for news first.')
  if (/authentication|could not read (username|password)|permission denied|terminal prompts disabled/i.test(said)) throw new Error('Git couldn’t sign in there. Sign in once with Git in the terminal, then try it again.')
  throw e
}
