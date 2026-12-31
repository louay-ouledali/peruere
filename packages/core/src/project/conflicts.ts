import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ConflictDeed, ConflictFile, ConflictPlace, Conflicts } from '@app/shared'
import { decode, encode } from '../agent/files.ts'
import type { Place } from '../agent/place.ts'
import { halfDone } from '../plan/copy.ts'
import { gitText, run, topOf } from '../team/git.ts'
import { safe } from './changes.ts'
import { local, nameless, names, oneLine } from './history.ts'
import { markOf, withEndsOf } from './pieces.ts'

const LARGEST = 1e6, MOST = 200, EXACT = '--literal-pathspecs'
const CHANGED = 'This file changed since you looked at it, so nothing was done. Look at it again.', SHUT = 'The app doesn’t open this file, because it may hold passwords or keys.'

/** One place in the lines of a file: the lines with the marks, and what stands between them. All counted from 0, `end` is the last line with a mark. */
export interface Marked { start: number; before: number | null; middle: number; end: number; upper: string; lower: string; was?: string; name: string }
const linesOf = (t: string): string[] => (t ? t.split(/(?<=\n)/) : []), bare = (l: string): string => l.replace(/\r?\n$/, '')
/** The places with two versions. `broken`: there are marks that don't belong together. Git writes seven signs, more when the project says so, and more again inside of the text before. */
export function marksIn(text: string): { all: Marked[]; broken: boolean } {
  const lines = linesOf(text), all: Marked[] = []
  let broken = false
  for (let i = 0; i < lines.length; i++) {
    const open = /^(<{7,})(?: (.*))?$/.exec(bare(lines[i]!))
    if (!open) { if (/^>{7,}(?: |$)/.test(bare(lines[i]!))) broken = true; continue }
    const n = open[1]!.length, is = (l: string, sign: string): boolean => l.startsWith(sign.repeat(n)) && (l.length === n || l[n] === ' ')
    let before: number | null = null, middle: number | null = null, end: number | null = null
    for (let k = i + 1; k < lines.length && end === null; k++) {
      const l = bare(lines[k]!)
      if (is(l, '<')) break
      if (middle === null && before === null && is(l, '|')) before = k
      else if (middle === null && l === '='.repeat(n)) middle = k
      else if (middle !== null && is(l, '>')) end = k
    }
    if (middle === null || end === null) { broken = true; continue }
    const part = (from: number, to: number): string => lines.slice(from, to).join('')
    all.push({ start: i, before, middle, end, upper: part(i + 1, before ?? middle), lower: part(middle + 1, end), ...(before === null ? {} : { was: part(before + 1, middle) }), name: bare(lines[end]!).slice(n + 1) })
    i = end
  }
  return { all, broken }
}
/** The text with one place settled. Every other line stays byte for byte. */
export function settled(text: string, m: Marked, take: 'upper' | 'lower' | 'both'): string {
  const lines = linesOf(text), eol = lines[m.start]!.endsWith('\r\n') ? '\r\n' : '\n'
  const chosen = linesOf(take === 'upper' ? m.upper : take === 'lower' ? m.lower : m.upper + m.lower)
  // Only the last line of a file may have no end.
  const all = [...lines.slice(0, m.start), ...chosen, ...lines.slice(m.end + 1)]
  return all.map((l, i) => (i < all.length - 1 && !l.endsWith('\n') ? l + eol : l)).join('')
}
const idsOf = (all: Marked[]): string[] => {
  const seen = new Map<string, number>()
  return all.map((m) => { const id = createHash('sha256').update(`${m.upper}\0${m.lower}`).digest('hex').slice(0, 16), n = (seen.get(id) ?? 0) + 1; seen.set(id, n); return n > 1 ? `${id}-${n}` : id })
}

/** What is left to do in a rebase can hold commands, and a folder that somebody downloaded can bring such a list. */
const COMMAND = /^[ \t]*(?:x|exec)[ \t]/m

type Kind = NonNullable<Conflicts['kind']>
/** What Git keeps of a file with two versions: 1 how it was, 2 where the project stands, 3 what comes in. */
interface Sides { path: string; at: Map<number, { mode: string; id: string }> }

/** Settles what a merge, a rebase or the like left open. For the user and never for a model. */
export class Clashes {
  /** All files with two versions, from the folder of the place. */
  async #sides(place: Place, top: string): Promise<{ files: Sides[]; outside: number }> {
    const all = new Map<string, Sides>(), root = path.relative(top, place.root).replaceAll('\\', '/'), below = root ? `${root}/` : ''
    let outside = 0
    for (const l of names(await local(top, ['ls-files', '-u', '-z'], { most: 32e6 }))) {
      const m = /^(\d+) ([0-9a-f]+) ([123])\t([^]+)$/.exec(l)
      if (!m) continue
      const f = all.get(m[4]!) ?? { path: m[4]!, at: new Map() }
      f.at.set(Number(m[3]), { mode: m[1]!, id: m[2]! }); all.set(m[4]!, f)
    }
    const files = [...all.values()].flatMap((f) => { if (f.path.startsWith(below)) return [{ ...f, path: f.path.slice(below.length) }]; outside++; return [] })
    return { files, outside }
  }
  async #kind(top: string): Promise<{ kind: Kind | null; mails: boolean }> {
    const kind = await halfDone(top) as Kind | null, own = kind === 'rebase' ? path.resolve(top, String(await local(top, ['rev-parse', '--git-dir'])).trim()) : null
    return { kind, mails: own !== null && existsSync(path.join(own, 'rebase-apply', 'applying')) }
  }
  /** In a rebase the project stands on the other branch, and what comes in is the user's own. */
  #sideOf(kind: Kind | null, side: 'mine' | 'theirs'): 'upper' | 'lower' { return (side === 'mine') === (kind !== 'rebase') ? 'upper' : 'lower' }

  #load(place: Place, f: Sides, kind: Kind | null): { full: string | null; now: Buffer | null; text: string | null; marks: ReturnType<typeof marksIn>; file: ConflictFile } {
    const full = safe(place, f.path), none = { all: [], broken: false }, [mine, theirs] = kind === 'rebase' ? [3, 2] : [2, 3], file: ConflictFile = { path: f.path, places: [], mark: '' }
    if (!f.at.has(mine!) || !f.at.has(theirs!)) file.gone = f.at.has(mine!) ? 'theirs' : f.at.has(theirs!) ? 'mine' : 'both'
    if ([...f.at.values()].some((s) => !s.mode.startsWith('100'))) return { full, now: null, text: null, marks: none, file: { ...file, only: 'other' } }
    // It isn't read, but it is noticed when it changes.
    if (!full) { let mark = ''; try { const is = statSync(place.look(f.path).full); mark = `${is.size} ${is.mtimeMs}` } catch { /* it isn't there */ } return { full, now: null, text: null, marks: none, file: { ...file, only: 'closed', mark } } }
    let now: Buffer | null = null
    try { const is = statSync(full); if (!is.isFile()) return { full, now, text: null, marks: none, file: { ...file, only: 'other' } }; if (is.size > LARGEST * 8) return { full, now, text: null, marks: none, file: { ...file, only: 'large', mark: `${is.size} ${is.mtimeMs}` } }; now = readFileSync(full) } catch { /* it isn't there */ }
    file.mark = markOf(now)
    if (now && now.length > LARGEST) return { full, now, text: null, marks: none, file: { ...file, only: 'large' } }
    const text = now ? decode(now)?.text ?? null : null
    if (now && text === null) return { full, now, text, marks: none, file: { ...file, only: 'binary' } }
    const marks = marksIn(text ?? '')
    return { full, now, text, marks, file: { ...file, ...(marks.broken ? { broken: true as const } : {}) } }
  }
  #places(marks: Marked[], kind: Kind | null, was: Map<number, string>): ConflictPlace[] {
    const ids = idsOf(marks), swap = kind === 'rebase'
    return marks.map((m, i) => { const before = m.was ?? was.get(i); return { id: ids[i]!, from: m.start + 1, to: m.end + 1, mine: swap ? m.lower : m.upper, theirs: swap ? m.upper : m.lower, ...(before === undefined ? {} : { was: before }) } })
  }
  /** How the places were before both sides changed them. Git merges the three versions once more, outside of the project, and only what comes out the same counts. */
  async #before(place: Place, f: Sides, marks: Marked[]): Promise<Map<number, string>> {
    const out = new Map<number, string>(), ids = [2, 1, 3].map((n) => f.at.get(n)?.id)
    if (!marks.length || marks.every((m) => m.was !== undefined) || ids.some((x) => !x)) return out
    const folder = mkdtempSync(path.join(tmpdir(), 'app-git-'))
    try {
      const files: string[] = []
      for (const [i, id] of ids.entries()) { const at = path.join(folder, String(i)); writeFileSync(at, await local(place.root, ['cat-file', 'blob', id!])); files.push(at) }
      // It says how many places clash with its code, so a code of its own is no fault.
      const text = decode((await run(folder, ['merge-file', '-p', '-q', '--zdiff3', ...files])).out)?.text ?? '', all = marksIn(text).all, same = (a: string, b: string): boolean => a.replaceAll('\r\n', '\n') === b.replaceAll('\r\n', '\n')
      let from = 0
      marks.forEach((m, i) => { const at = all.findIndex((x, k) => k >= from && same(x.upper, m.upper) && same(x.lower, m.lower)); if (at >= 0) { from = at + 1; if (all[at]!.was !== undefined) out.set(i, withEndsOf(all[at]!.was!, m.upper + m.lower)) } })
    } catch { /* then without it */ } finally { rmSync(folder, { recursive: true, force: true }) }
    return out
  }

  async look(place: Place): Promise<Conflicts | null> {
    const top = topOf(place.root)
    if (!top) return null
    const { kind, mails } = await this.#kind(top), { files: all, outside } = await this.#sides(place, top)
    if (!kind && !all.length) return null
    let other: string | undefined
    const one = async (f: Sides): Promise<ConflictFile> => {
      const { file, marks } = this.#load(place, f, kind), name = marks.all[0]?.name
      if (name && kind !== 'rebase') other ??= oneLine(name, 100)
      return { ...file, places: this.#places(marks.all, kind, await this.#before(place, f, marks.all)) }
    }, files: ConflictFile[] = []
    // Each of them starts Git a few times, so not all come at once.
    for (let i = 0; i < Math.min(all.length, MOST); i += 8) files.push(...await Promise.all(all.slice(i, Math.min(i + 8, MOST)).map(one)))
    const open = new Set(all.map((f) => f.path)), done = [...new Set(names(await gitText(place.root, ['ls-files', '--resolve-undo', '-z']) ?? '').flatMap((l) => l.split('\t')[1] ?? []))].filter((p) => !open.has(p))
    const waits = mails ? 'These are changes that came as mails. They are finished in the terminal.' : outside ? `${outside === 1 ? 'One more file' : `${outside} more files`} with two versions lie outside of this folder. Open the whole project to settle them.` : all.length > MOST ? `${all.length - MOST} more files wait after these.` : undefined
    return { ...(kind ? { kind } : {}), ...(other ? { other } : {}), files, settled: done, outside, ...(waits ? { waits } : {}) }
  }

  async settle(place: Place, name: string, mark: string, id: string | undefined, deed: ConflictDeed): Promise<void> {
    const top = topOf(place.root)
    if (!top) throw new Error('This folder has no Git yet.')
    const { kind } = await this.#kind(top), f = (await this.#sides(place, top)).files.find((x) => x.path === name)
    if (!f) throw new Error('This file has no two versions any more.')
    const { full, text, now, marks, file } = this.#load(place, f, kind)
    if (file.mark !== mark) throw new Error(CHANGED)
    if (file.only === 'other') throw new Error('This is no plain file. Settle it in the terminal.')
    if (id !== undefined) {
      if (deed === 'done') throw new Error('Choose one of the versions.')
      const at = idsOf(marks.all).indexOf(id), m = marks.all[at]
      if (!m || !full || text === null || !now) throw new Error('This place is no longer there. Look at the file again.')
      const next = settled(text, m, deed === 'both' ? 'both' : this.#sideOf(kind, deed))
      // Looked at once more, right before it is written.
      if (safe(place, name) !== full || markOf(readFileSync(full)) !== mark) throw new Error(CHANGED)
      writeFileSync(full, encode({ ...decode(now)!, text: next }))
      const left = marksIn(next)
      if (!left.all.length && !left.broken) await this.#solved(place, name)
      return
    }
    if (deed === 'both') throw new Error('Only single places can keep both.')
    if (deed === 'done') {
      if (!full) throw new Error(SHUT)
      if (file.only) throw new Error('Choose one of the versions.')
      if (marks.all.length || marks.broken) throw new Error('There are still two versions in this file.')
      if (now) await this.#solved(place, name); else await local(place.root, [EXACT, 'rm', '-q', '--', name])
      return
    }
    // As long as some places are open, a click on the whole file could throw away what was settled in it.
    if (marks.all.length) throw new Error('Settle the places in this file one by one.')
    if (file.gone === deed || file.gone === 'both') await local(place.root, [EXACT, 'rm', '-q', '--', name])
    else { await local(place.root, [EXACT, 'checkout', '-q', this.#sideOf(kind, deed) === 'upper' ? '--ours' : '--theirs', '--', name]); await this.#solved(place, name) }
  }
  async #solved(place: Place, name: string): Promise<void> { await local(place.root, [EXACT, 'add', '--', name]) }

  async unsettle(place: Place, name: string): Promise<void> {
    const top = topOf(place.root), now = await this.look(place)
    if (!top || !now || (!now.settled.includes(name) && !now.files.some((f) => f.path === name))) throw new Error('This file can’t be begun anew.')
    // The user's own way to write the marks, with the text before when they chose that.
    await local(place.root, [EXACT, 'checkout', '-q', '--merge', '--', name])
  }

  async finish(place: Place, deed: 'go on' | 'give up'): Promise<{ kind: Kind; ended: boolean }> {
    const top = topOf(place.root), { kind, mails } = top ? await this.#kind(top) : { kind: null, mails: false }
    if (!top || !kind) throw new Error('Nothing is open in this project any more.')
    if (mails) throw new Error('These are changes that came as mails. They are finished in the terminal.')
    if (deed === 'give up') { await local(top, [kind, '--abort'], { ms: 300_000 }); return { kind, ended: true } }
    const open = await this.#sides(place, top)
    if (open.files.length || open.outside) throw new Error('Some files still hold two versions. Settle them first.')
    const own = path.resolve(top, String(await local(top, ['rev-parse', '--git-dir'])).trim())
    for (const f of ['rebase-merge/git-rebase-todo', 'sequencer/todo']) {
      const list = path.join(own, f)
      if (existsSync(list) && (statSync(list).size > LARGEST || COMMAND.test(readFileSync(list, 'utf8')))) throw new Error(`This ${kind} runs commands of its own on its way. Finish it in the terminal, if they are yours.`)
    }
    const who = await nameless(place.root)
    if (who) throw new Error(who)
    // ':' stands for no editor at all: the message stays as Git wrote it.
    try { await local(top, [kind, '--continue'], { ms: 300_000, env: { GIT_EDITOR: ':', GIT_SEQUENCE_EDITOR: ':' } }) } catch (e) {
      // A rebase goes on to the next commit, and that one can clash too.
      if (!(await halfDone(top) === kind && (await gitText(top, ['ls-files', '-u', '-z']) ?? ''))) throw e
    }
    return { kind, ended: await halfDone(top) === null }
  }
}
