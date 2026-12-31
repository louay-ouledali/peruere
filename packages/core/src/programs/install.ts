import { execFile } from 'node:child_process'
import { split, type ShellKind } from '../agent/lines.ts'
import { clean, surroundings } from '../agent/run.ts'
import { USER_AGENT, webAddress } from '../web/net.ts'

/** What a yes to an installation is about. */
interface Package { by: 'winget' | 'brew' | 'apt'; id: string }
export interface Facts { name: string; version?: string; maker?: string; bytes?: number }
export interface InstallParts { /** Reads what the installer knows about a package. null when it can't be asked. */ ask?: (file: string, args: string[]) => Promise<string | null>; /** How large a file on the web is, without fetching it. */ size?: (address: string) => Promise<number | null> }

const FETCH = '(?:curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)(?:\\.exe)?'
const RUNS = '(?:sudo\\s+(?:-\\S+\\s+)*)?(?:(?:/usr)?/bin/)?(?:(?:ba|z|da|k|fi)?sh\\b|iex\\b|invoke-expression\\b|pwsh\\b|powershell\\b|cmd\\b|(?:python3?|node|perl|ruby|php)\\s*-?\\s*(?:$|[;&|\\n)]))'
/** A script from the web that would run without anybody having read it. */
const PIPED = [
  new RegExp(`\\b${FETCH}\\b[^;\\n]*\\|\\s*${RUNS}`, 'i'),
  new RegExp(`\\b(?:iex|invoke-expression)\\b[^\\n]*(?:\\b${FETCH}\\b|downloadstring|net\\.webclient|https?://)`, 'i'),
  new RegExp(`\\b(?:(?:ba|z|da|k)?sh|eval|source|python3?|node)\\b[^;|\\n]*(?:<\\(|\\$\\(|\`)\\s*${FETCH}\\b`, 'i'), /downloadstring\s*\([^\n]*\|\s*(?:iex|invoke-expression)\b/i,
]
export const pipesFromWeb = (command: string): boolean => PIPED.some((r) => r.test(command))
const PIPE_NO = 'This would run a script from the web that nobody has read, so it is never done. Install the program with winget, brew or the installer of the system. If it is only there as a script, download it into a file, read it, tell the user what it does, and then run the file.'

const ID = /^[A-Za-z0-9][\w.+-]{0,120}$/, bare = (w: string): string => w.split(/[\\/]/).at(-1)!.replace(/\.(exe|cmd|bat)$/i, '').toLowerCase()
const EXACT = 'Look up the exact package first: winget search "NAME", then winget show --id ID -e. Then install only that one with winget install --id ID -e --source winget --accept-package-agreements --accept-source-agreements.'
/** What a command would install through an installer that the app can ask. A sentence when it may not run like this, null when it is about something else. */
export function installOf(command: string, kind: ShellKind): Package | string | null {
  if (pipesFromWeb(command)) return PIPE_NO
  const all = split(command, kind)
  if (typeof all === 'string') return /\bwinget(\.exe)?\b[^;|\n]*\b(install|add|import|configure)\b/i.test(command) ? `The app can't read this command safely. ${EXACT}` : null
  const found: Package[] = []
  for (const { words } of all) {
    const own = bare(words[0] ?? '') === 'sudo' ? words.slice(1) : words, by = bare(own[0] ?? ''), sub = own[1]?.toLowerCase() ?? '', rest = own.slice(2)
    if (by === 'winget') {
      if (sub === 'import' || sub === 'configure') return 'This would install a whole list at once. Install one package after the other, so the user is asked about each.'
      if (sub !== 'install' && sub !== 'add') continue
      const low = rest.map((w) => w.toLowerCase()), odd = low.find((w) => /^(-m|--manifest|--ignore-security-hash|--ignore-local-archive-malware-scan|--override|--custom|--header)(=|$)/.test(w))
      if (odd) return `${odd} is not allowed here: the user is asked about the package as winget knows it. ${EXACT}`
      const at = low.findIndex((w) => w === '--id' || w.startsWith('--id=')), id = at < 0 ? undefined : low[at] === '--id' ? rest[at + 1] : rest[at]!.slice(5)
      if (!id || !ID.test(id) || !low.some((w) => w === '-e' || w === '--exact') || low.filter((w) => /^--id(=|$)/.test(w)).length > 1) return EXACT
      found.push({ by, id })
    } else if ((by === 'brew' && sub === 'install') || ((by === 'apt' || by === 'apt-get') && own.includes('install'))) {
      const names = (by === 'brew' ? rest : own.slice(own.indexOf('install') + 1)).filter((w) => !w.startsWith('-'))
      if (names.length !== 1) return 'Install one package at a time, by its exact name, so the user is asked about each.'
      // A path or an address is no package that the installer knows.
      if (!(by === 'brew' ? /^[\w@.+-]+(\/[\w.-]+\/[\w@.+-]+)?$/ : ID).test(names[0]!)) return 'Give the exact name of a package, not a file or an address.'
      found.push({ by: by === 'brew' ? 'brew' : 'apt', id: names[0]! })
    }
  }
  return found.length > 1 ? 'Install one package at a time, so the user is asked about each.' : found[0] ?? null
}

const ask = (file: string, args: string[]): Promise<string | null> => new Promise((resolve) => { execFile(file, args, { timeout: 25_000, windowsHide: true, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8', env: surroundings() }, (e, out) => resolve(e && !out ? null : out)) })
/** Only the length is asked, at the address the installer itself will fetch from. */
async function size(address: string): Promise<number | null> {
  try {
    const at = webAddress(address)
    // Nothing at home is asked: only names with a dot, and no bare numbers.
    if (at.protocol !== 'https:' || !/\.[a-z][a-z0-9-]+$/i.test(at.hostname) || /\.(local|internal|lan|home|localhost)$/i.test(at.hostname)) return null
    const r = await fetch(at, { method: 'HEAD', headers: { 'user-agent': USER_AGENT }, signal: AbortSignal.timeout(6_000) }), n = Number(r.headers.get('content-length')); return r.ok && n > 0 ? n : null
  } catch { return null }
}
const line = (text: string, names: string): string | undefined => new RegExp(`^\\s*(?:${names})\\s*:\\s*(\\S.*)$`, 'im').exec(text)?.[1]?.trim().slice(0, 100)
const plain = (t: string): string => t.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 100)

/** What the installer says about a package. null when it doesn't know it. */
export async function lookUp(p: Package, at: (name: string) => string | null, o: InstallParts = {}): Promise<Facts | null> {
  const file = at(p.by), said = o.ask ?? ask
  if (!file) return null
  if (p.by === 'winget') {
    const text = clean(await said(file, ['show', '--id', p.id, '-e', '--source', 'winget', '--disable-interactivity']) ?? '')
    // The first line names it in every language: Found Git [Git.Git].
    const head = new RegExp(`^\\s*(?:\\S+ )?(.+?) \\[(${p.id.replace(/[.+*?^$()[\]{}|\\]/g, '\\$&')})\\]`, 'im').exec(text)
    if (!head) return null
    // The real address stands behind all free text of the maker, so the last one counts.
    const from = [...text.matchAll(/^\s*(?:Installer Url|Installer-URL|URL d.installation|URL du programme d.installation)\s*:\s*(\S+)\s*$/gim)].at(-1)?.[1], bytes = from ? await (o.size ?? size)(from) : null
    const version = line(text, 'Version'), maker = line(text, 'Publisher|Herausgeber|Éditeur|Editor|Editore|Fornecedor')
    return { name: plain(head[1]!), ...(version ? { version: plain(version) } : {}), ...(maker ? { maker: plain(maker) } : {}), ...(bytes ? { bytes } : {}) }
  }
  if (p.by === 'brew') {
    try {
      const all = JSON.parse(await said(file, ['info', '--json=v2', p.id]) ?? '') as { formulae?: { full_name?: string; homepage?: string; versions?: { stable?: string } }[]; casks?: { token?: string; homepage?: string; version?: string }[] }
      const f = all.formulae?.[0], c = all.casks?.[0], name = f?.full_name ?? c?.token, version = f?.versions?.stable ?? c?.version, maker = f?.homepage ?? c?.homepage
      return name ? { name: plain(name), ...(version ? { version: plain(version) } : {}), ...(maker ? { maker: plain(maker) } : {}) } : null
    } catch { return null }
  }
  const show = at('apt-cache') ?? file.replace(/apt(-get)?$/, 'apt-cache'), text = await said(show, ['show', '--no-all-versions', p.id]) ?? '', name = line(text, 'Package')
  if (!name) return null
  const version = line(text, 'Version'), maker = line(text, 'Maintainer'), bytes = Number(line(text, 'Size'))
  return { name: plain(name), ...(version ? { version: plain(version) } : {}), ...(maker ? { maker: plain(maker) } : {}), ...(bytes > 0 ? { bytes } : {}) }
}
export const sized = (bytes: number): string => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`)
/** The sentence on the card. It comes from the installer, never from the model. */
export const sayInstall = (p: Package, f: Facts): string => `Installs ${f.name}${f.version ? ` ${f.version}` : ''}, made by ${f.maker ?? 'somebody the installer does not name'}, ${f.bytes ? sized(f.bytes) : 'size not known'}. ${p.by} knows it as ${p.id}.`
