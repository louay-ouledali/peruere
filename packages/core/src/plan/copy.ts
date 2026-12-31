import { copyFileSync, existsSync, mkdirSync, realpathSync, statSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { LeftCopy, ProjectCopy } from '@app/shared'
import { Place } from '../agent/place.ts'
import { git as call, topOf } from '../team/git.ts'

export interface KeptCopy { /** The top of the copy, and of the project. */ folder: string; of: string; branch: string; base: string }
/** Links stay links, where the computer knows them. Otherwise each would count as changed. */
const git: typeof call = (folder, args, how) => call(folder, process.platform === 'win32' ? args : ['-c', 'core.symlinks=true', ...args], how)
const text = async (folder: string, args: string[]): Promise<string> => String(await git(folder, args)).trim()
const list = async (folder: string, args: string[]): Promise<string[]> => String(await git(folder, args)).split('\0').filter(Boolean)
const real = (p: string): string => { try { return realpathSync.native(p) } catch { return path.resolve(p) } }
const HALF: [string, string][] = [['MERGE_HEAD', 'merge'], ['rebase-merge', 'rebase'], ['rebase-apply', 'rebase'], ['CHERRY_PICK_HEAD', 'cherry-pick'], ['REVERT_HEAD', 'revert']]

/** What was begun with git in this project and not brought to an end. */
export async function halfDone(top: string): Promise<string | null> {
  const own = path.resolve(top, await text(top, ['rev-parse', '--git-dir']))
  return HALF.find(([f]) => existsSync(path.join(own, f)))?.[1] ?? null
}
/** Why a second folder can't be made, or how many files are changed and not committed. They would not be in it. */
export async function copyOffer(folder: string): Promise<{ problem: string } | { left: number }> {
  const top = topOf(folder)
  if (!top) return { problem: 'This folder is no git project.' }
  try {
    const half = await halfDone(top)
    if (half) return { problem: `A ${half} is not finished in this project. Finish it first.` }
    await text(top, ['rev-parse', '--verify', 'HEAD'])
    return { left: (await list(top, ['status', '--porcelain', '-z', '--no-renames'])).length }
  } catch { return { problem: 'Nothing was committed in this project yet.' } }
}
/** Those this run of the app is making right now. */
const making = new Set<string>()
/** A second folder beside the project, on a branch of its own. Nothing in the project's files changes. */
export async function makeCopy(folder: string, name: string, plan?: string): Promise<{ kept: KeptCopy; folder: string }> {
  const offer = await copyOffer(folder)
  if ('problem' in offer) throw new Error(offer.problem)
  const top = topOf(folder)!, word = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30).replace(/-+$/, '') || 'work'
  for (let n = 1; n < 100; n++) {
    const end = n > 1 ? `${word}-${n}` : word, at = `${top}-${end}`, branch = `work/${end}`
    if (existsSync(at) || await git(top, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`]).then(() => true, () => false)) continue
    const base = await text(top, ['rev-parse', 'HEAD'])
    making.add(real(path.dirname(at)) + path.sep + path.basename(at))
    try { await git(top, ['worktree', 'add', '-b', branch, at, base], { ms: 300_000 }) } finally { making.delete(real(path.dirname(at)) + path.sep + path.basename(at)) }
    const inner = path.join(at, path.relative(top, real(folder)))
    mkdirSync(inner, { recursive: true })
    // The plan was often written just now, so it isn't committed.
    if (plan) { const from = new Place(folder).look(plan), to = path.join(inner, from.shown); if (from.inside && !from.secret && existsSync(from.full) && !existsSync(to)) { mkdirSync(path.dirname(to), { recursive: true }); copyFileSync(from.full, to) } }
    return { kept: { folder: real(at), of: real(top), branch, base }, folder: real(inner) }
  }
  throw new Error('There are too many copies of this project already.')
}
/** What is different in the copy. */
export async function lookCopy(c: KeptCopy): Promise<ProjectCopy> {
  // Deleting was cut off, or somebody took Git out of it. Without its own mark Git would look at whatever project lies around it.
  if (!existsSync(path.join(c.folder, '.git'))) throw new Error(`Only a part of this copy is still there, so the app doesn’t touch it. Delete the folder ${c.folder} yourself, then try it again.`)
  const open = (await list(c.folder, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'])).map((l) => l.slice(3)), done = await list(c.folder, ['diff', '--name-only', '-z', '--no-renames', c.base, 'HEAD'])
  return { folder: c.folder, of: c.of, branch: c.branch, files: [...new Set([...open, ...done])].sort(), commits: Number(await text(c.folder, ['rev-list', '--count', `${c.base}..HEAD`])) }
}
/** Commits what is open in the copy and merges its branch into the project. When both changed the same places, the project stays as it was. */
export async function takeCopy(c: KeptCopy, title: string): Promise<{ files: number }> {
  const at = await copyOffer(c.of)
  if ('problem' in at) throw new Error(at.problem)
  if (await text(c.folder, ['rev-parse', '--abbrev-ref', 'HEAD']) !== c.branch) throw new Error('The copy is on another branch now. Bring its work over by hand.')
  const place = new Place(c.folder), open = await list(c.folder, ['ls-files', '--others', '--exclude-standard', '-z']), secret = open.filter((f) => place.look(f).secret)
  if (secret.length) throw new Error(`These files may hold passwords or keys, so they are not committed: ${secret.slice(0, 5).join(', ')}. Move them away or name them in .gitignore first.`)
  await git(c.folder, ['add', '-A', '--', '.'], { ms: 120_000 })
  if (!await git(c.folder, ['diff', '--cached', '--quiet']).then(() => true, () => false)) await git(c.folder, ['commit', '--quiet', '--no-verify', '-m', title.replace(/\s+/g, ' ').trim().slice(0, 100) || 'Work of a plan'], { ms: 120_000 })
  const files = await list(c.folder, ['diff', '--name-only', '-z', '--no-renames', c.base, 'HEAD'])
  if (!files.length) return { files: 0 }
  try { await git(c.of, ['merge', '--no-edit', '--no-verify', c.branch], { ms: 120_000 }) } catch (e) {
    const both = await list(c.of, ['diff', '--name-only', '--diff-filter=U', '-z']).catch(() => [])
    if (existsSync(path.join(path.resolve(c.of, await text(c.of, ['rev-parse', '--git-dir'])), 'MERGE_HEAD'))) await git(c.of, ['merge', '--abort'])
    throw new Error(both.length ? `Your project and the copy changed the same places: ${both.slice(0, 8).join(', ')}. Nothing was taken over, and your project is as before.` : `Nothing was taken over. ${e instanceof Error ? e.message : String(e)}`)
  }
  return { files: files.length }
}
/** Deletes the folder and the branch. Only one that git itself knows as a copy of this project. */
export async function dropCopy(c: KeptCopy, sure: { files: number; commits: number }): Promise<void> {
  if (existsSync(c.folder)) {
    const now = await lookCopy(c)
    if (now.files.length !== sure.files || now.commits !== sure.commits) throw new Error('Something changed in the copy since you looked. Look again first.')
    const mine = path.join(c.folder, '.git')
    // The project itself has a folder there, a copy has a file that points to it.
    if (c.folder === c.of || !statSync(mine).isFile() || !/^gitdir: /.test(readFileSync(mine, 'utf8'))) throw new Error('This is not a copy, so it is not deleted.')
    await git(c.of, ['worktree', 'remove', '--force', c.folder], { ms: 120_000 })
  } else await git(c.of, ['worktree', 'prune'])
  await git(c.of, ['branch', '-D', c.branch]).catch(() => {})
}

/** Copies the app made and no longer knows. It goes by the name: the folder and the branch end alike, as `makeCopy` names them. `known` is asked last, because one can come to it meanwhile. */
export async function leftCopies(folder: string, known: (folder: string) => boolean): Promise<LeftCopy[]> {
  const top = topOf(folder)
  if (!top) return []
  const main = real(top), out: LeftCopy[] = []
  for (const b of String(await git(main, ['worktree', 'list', '--porcelain'])).split(/\r?\n\r?\n/)) {
    const of = (k: string): string | undefined => b.split(/\r?\n/).find((l) => l === k || l.startsWith(`${k} `))?.slice(k.length + 1), at = of('worktree'), branch = of('branch')?.replace(/^refs\/heads\//, ''), lock = of('locked')
    if (!at || !branch?.startsWith('work/') || !existsSync(at)) continue
    // Somebody locked it to keep it. Git itself does so while it makes one.
    if (lock !== undefined && lock !== 'initializing') continue
    const full = real(at)
    if (full === main || full !== `${main}-${branch.slice(5)}` || making.has(full)) continue
    const cut = lock === 'initializing' ? { cut: true as const } : {}, commits = Number(await text(main, ['rev-list', '--count', `HEAD..refs/heads/${branch}`]).catch(() => '0')) || 0
    const open = existsSync(path.join(full, '.git')) ? await list(full, ['status', '--porcelain', '-z', '--no-renames', '--untracked-files=all']).catch(() => null) : null
    if (!known(full) && !making.has(full)) out.push({ folder: full, branch, commits, ...cut, ...(open ? { files: open.filter((l) => !/^(?:D.|.D) /.test(l)).length } : { files: 0, broken: true as const }) })
  }
  return out
}
/** Takes one of them away. Everything is looked at once more first, and only one that still belongs to nobody goes. */
export async function clearCopy(folder: string, left: string, sure: { files: number; commits: number }, known: (folder: string) => boolean): Promise<void> {
  const now = (await leftCopies(folder, known)).find((c) => c.folder === left)
  if (!now) throw new Error('This copy is no longer there, or a chat uses it.')
  if (now.broken) throw new Error(`Only a part of this copy is still there, so the app doesn’t touch it. Delete the folder ${left} yourself.`)
  if (now.files !== sure.files || now.commits !== sure.commits) throw new Error('Something changed in the copy since you looked. Look again first.')
  if (!statSync(path.join(left, '.git')).isFile()) throw new Error('This is not a copy, so it is not deleted.')
  const main = topOf(folder)!
  await git(main, ['worktree', 'remove', '--force', ...(now.cut ? ['--force'] : []), left], { ms: 120_000 })
  await git(main, ['branch', '-D', now.branch]).catch(() => {})
}
