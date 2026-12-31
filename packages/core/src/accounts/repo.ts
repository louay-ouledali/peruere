import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { gitOf } from '../agent/place.ts'
import { plainAddress, type Repo } from './steps.ts'

/** The branch and the online copies of a project, read from its files. Nothing is started for it. */
export function repoOf(at: string): Repo {
  const git = gitOf(at), remotes = new Map<string, string>()
  if (!git) return { branch: null, remotes }
  const pushes = new Map<string, number>()
  let led = false
  const read = (f: string): string => { try { return readFileSync(f, 'utf8') } catch { return '' } }
  const branch = /^ref: refs\/heads\/(.+)/.exec(read(path.join(git.own, 'HEAD')))?.[1]?.trim() ?? null
  let name: string | null = null
  for (const line of read(path.join(git.shared, 'config')).split('\n')) {
    const head = /^\s*\[(?:remote "(.+)")?.*\]/.exec(line)
    if (/^\s*\[(?:url|include|includeif)\b/i.test(line)) led = true
    if (head) { name = head[1] ?? null; continue }
    // A push address of its own wins, because that is where it goes.
    const url = name && /^\s*(push)?url\s*=\s*(.+?)\s*$/i.exec(line)
    if (url?.[1]) pushes.set(name!, (pushes.get(name!) ?? 0) + 1)
    if (url && (url[1] || !remotes.has(name!))) remotes.set(name!, url[2]!)
  }
  return { branch, remotes, ...(led || [...pushes.values()].some((n) => n > 1) ? { led: true as const } : {}) }
}
/** The user's own folders for everything, by the names systems give them. */
const EVERYTHING = /^(desktop|documents|downloads|pictures|music|videos|movies|onedrive( - .+)?|dropbox|google drive|icloud ?drive|schreibtisch|dokumente|bilder|musik|bureau|téléchargements|images|musique|vidéos|escritorio|documentos|descargas|imágenes|vídeos|scrivania|documenti|scaricati)$/i
/** The Desktop, Documents, a home folder or a whole disk: no project, but all that somebody has. */
export function wholeLife(root: string, home = homedir()): boolean {
  const at = path.resolve(root), up = path.dirname(at), same = (a: string, b: string): boolean => path.relative(a, b) === ''
  if (same(at, up) || same(at, home) || same(at, path.dirname(home))) return true
  return EVERYTHING.test(path.basename(at).normalize('NFC')) && (same(up, home) || (same(path.dirname(up), home) && EVERYTHING.test(path.basename(up).normalize('NFC'))) || Object.entries(process.env).some(([k, v]) => /^onedrive/i.test(k) && !!v && (same(at, v) || same(up, v))))
}
/** Names that belong to this project, so nobody has to say them. */
export function factsOf(at: string): string[] {
  const { branch, remotes } = repoOf(at)
  return [path.basename(at), 'origin', ...(branch ? [branch] : []), ...[...remotes].flatMap(([n, url]) => [n, ...plainAddress(url).split('/').slice(1)])]
}
