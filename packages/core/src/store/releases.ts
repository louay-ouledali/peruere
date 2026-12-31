import type { EngineBuild } from '@app/shared'
import { getJson, getText, Refused, type RemoteOptions } from './remote.ts'
import { conversationFamily } from './kinds.ts'

/** One published version of the engine, as its maker describes it. The words are somebody else's: information, never an order. */
export interface Release { version: string; date: string; url: string; note: string }
export interface Newer { build: EngineBuild; date: string; url: string; /** Versions after the one that is here, newest first. */ since: Release[]; /** There were more of them than were read. */ more: boolean }

/** The only place an engine ever comes from. Fixed here, so nothing that is read can point somewhere else. */
// Its maker marks every version as a "prerelease", also the ones everybody uses. So that mark decides nothing here, only `draft` does.
const REPO = 'ggml-org/llama.cpp', PAGE = `https://github.com/${REPO}/releases`
const TAG = /^b(\d{3,6})(?![\s\S])/, PAGES = 2, PER_PAGE = 30, MOST = 25e6
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {})
export const buildNumber = (v: string): number => Number(TAG.exec(v)?.[1] ?? 0)
/** Who worked on it, with addresses. That is nobody's business here. */
const PEOPLE = /^\s*[\w-]+-by:.*$/gim
/** What the maker wrote: only the part before the links to the files, plain text, and nothing about people. */
const noteOf = (body: unknown): string => once((typeof body === 'string' ? body : '').slice(0, 4_000).split(/<\/details>|^\s*\*\*[^*\n]+:\*\*|^\s*-?\s*\[/m)[0]!.replace(PEOPLE, '').replace(/<[^>]*>/g, ' ').replace(/\S+@\S+/g, '').replace(/\s*\(#\d+\)/g, '').replace(/https?:\/\/\S+/g, '').replace(/[\p{C}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim()).slice(0, 300)
/** The list of single steps often begins with the title again. */
function once(s: string): string { const title = s.split(' * ')[0]!; return s.startsWith(`${title} * ${title}`) ? `${title}${s.slice(title.length * 2 + 3)}` : s }

/** The same build in another version, when all its files are there under the very names, with the size and the sum GitHub gives for them. */
export function buildFrom(base: EngineBuild, release: unknown): EngineBuild | null {
  const r = record(release), version = r.tag_name
  if (typeof version !== 'string' || !TAG.test(version) || !TAG.test(base.version) || r.draft !== false || !Array.isArray(r.assets) || base.engine !== 'llama.cpp' || !base.files.length) return null
  const files: EngineBuild['files'] = []
  for (const f of base.files) {
    const name = f.name.replace(base.version, version), url = `${PAGE}/download/${version}/${name}`
    const a = record(r.assets.find((x) => record(x).name === name)), sum = typeof a.digest === 'string' ? /^sha256:([0-9a-f]{64})$/.exec(a.digest)?.[1] : undefined
    if (a.state !== 'uploaded' || a.browser_download_url !== url || !sum || !Number.isSafeInteger(a.size) || (a.size as number) <= 0 || (a.size as number) > 3e9) return null
    files.push({ name, url, bytes: a.size as number, sha256: sum })
  }
  return { ...base, id: base.id.replace(base.version, version), version, files }
}
/** Whether a build that was kept on the disk is still one that could come from here. */
export function isOfficial(b: unknown): b is EngineBuild {
  const x = record(b), v = x.version
  return typeof v === 'string' && TAG.test(v) && typeof x.id === 'string' && /^llama\.cpp-[\w.-]{1,80}$/.test(x.id) && !x.id.includes('..') && x.engine === 'llama.cpp' && ['backend', 'os', 'arch'].every((k) => typeof x[k] === 'string') && Array.isArray(x.vendors) && Array.isArray(x.files) && x.files.length > 0
    && x.files.every((y) => { const f = record(y); return typeof f.name === 'string' && /^[\w.-]+\.(zip|tar\.gz)$/.test(f.name) && f.url === `${PAGE}/download/${v}/${f.name}` && typeof f.bytes === 'number' && Number.isSafeInteger(f.bytes) && f.bytes > 0 && f.bytes <= 3e9 && typeof f.sha256 === 'string' && /^[0-9a-f]{64}$/.test(f.sha256) })
}

export interface ReleaseOptions extends Pick<RemoteOptions, 'timeoutMs' | 'allowed' | 'signal'> { origin: string; sourceOrigin?: string }
export const SOURCE_LIMIT = 1024 ** 2
const sourcePath = (version: string): string => `/${REPO}/${version}/src/llama-arch.cpp`

export async function architectures(version: string, options: Partial<ReleaseOptions> & { repository?: string } = {}): Promise<string[]> {
  const repo = options.repository
  const safeRef = (part: string) => /^[\w.+-]+$/.test(part) && part !== '.' && part !== '..'
  if (repo ? (!/^[\w-]+\/[\w.-]+$/.test(repo) || !repo.split('/').every(safeRef) || !version.split('/').every(safeRef)) : !TAG.test(version)) {
    throw new Refused('This engine has no release tag the app can look up.')
  }
  const origin = options.sourceOrigin ?? options.origin ?? 'https://raw.githubusercontent.com'
  const route = repo ? `/${repo}/refs/tags/${version.split('/').map(encodeURIComponent).join('/')}/src/llama-arch.cpp` : sourcePath(version)
  const allowed = options.allowed ?? ((u: URL) => u.origin === 'https://raw.githubusercontent.com' && !u.username && !u.password)
  const source = await getText(origin + route, {
    who: 'GitHub', timeoutMs: options.timeoutMs ?? 30_000, signal: options.signal, allowed: (u) => allowed(u) && u.pathname === route && !u.search && !u.hash,
  }, SOURCE_LIMIT)
  const table = /\bLLM_ARCH_NAMES\s*(?:=\s*)?\{([\s\S]*?)\}\s*;/.exec(source?.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, '') ?? '')?.[1]
  const row = /\{\s*LLM_ARCH_[A-Z0-9_]+\s*,\s*"([^"\r\n]+)"\s*\}\s*,?/g
  const families = table && [...new Set([...table.matchAll(row)].map((m) => m[1]!).filter(conversationFamily))]
  if (!families || !families.length || table!.replace(row, '').trim()) throw new Refused('The engine’s list of model families could not be read.')
  return families
}

export async function releaseList(after: number, options: Partial<ReleaseOptions> = {}): Promise<{ all: unknown[]; more: boolean }> {
  const o: ReleaseOptions = { origin: 'https://api.github.com', timeoutMs: 30_000, allowed: (u) => u.origin === 'https://api.github.com' && !u.username && !u.password, ...options }
  const remote: RemoteOptions = { ...o, who: 'GitHub', gone: 'The list of releases is not there, or too much was asked in the last hour. Try again later.' }
  const all: unknown[] = []
  let more = true
  for (let page = 1; page <= PAGES && more; page++) {
    const list = await getJson(`${o.origin}/repos/${REPO}/releases?per_page=${PER_PAGE}&page=${page}`, remote, MOST)
    if (!Array.isArray(list)) throw new Refused('GitHub describes the releases in a way the app doesn\'t understand.')
    all.push(...list.map(record).filter((r) => typeof r.tag_name === 'string' && TAG.test(r.tag_name) && r.draft === false).map((r) => ({
      tag_name: r.tag_name, draft: false, published_at: typeof r.published_at === 'string' ? r.published_at.slice(0, 40) : '',
      body: typeof r.body === 'string' ? r.body.slice(0, 4_000) : '',
      assets: Array.isArray(r.assets) ? r.assets.map(record).filter((a) => typeof a.name === 'string' && /^[\w.-]{1,200}\.(zip|tar\.gz)$/.test(a.name))
        .map(({ name, state, size, digest, browser_download_url }) => ({ name, state, size, digest, browser_download_url })) : [],
    })))
    more = list.length === PER_PAGE && !list.some((r) => { const tag = record(r).tag_name, n = typeof tag === 'string' ? buildNumber(tag) : 0; return n > 0 && n <= after })
  }
  return { all, more }
}

export function releaseDate(version: string, all: unknown[]): string | null {
  const entry = all.map(record).find((r) => r.tag_name === version && r.draft === false)
  const at = Date.parse(typeof entry?.published_at === 'string' ? entry.published_at : '')
  return Number.isNaN(at) ? null : new Date(at).toISOString().slice(0, 10)
}

export function availableReleases(base: EngineBuild, { all, more }: { all: unknown[]; more: boolean }): Newer[] {
  const later = all.map(record).filter((r) => typeof r.tag_name === 'string' && buildNumber(r.tag_name) > buildNumber(base.version) && r.draft === false).sort((a, b) => buildNumber(b.tag_name as string) - buildNumber(a.tag_name as string))
  const day = (r: Record<string, unknown>): string => { const t = Date.parse(typeof r.published_at === 'string' ? r.published_at : ''); return Number.isNaN(t) ? '' : new Date(t).toISOString().slice(0, 10) }
  const found = later.flatMap((r): Newer[] => {
    const build = buildFrom(base, r)
    if (!build) return []
    const since = later.filter((x) => buildNumber(x.tag_name as string) <= buildNumber(build.version)).map((x): Release => ({ version: x.tag_name as string, date: day(x), url: `${PAGE}/tag/${x.tag_name as string}`, note: noteOf(x.body) }))
    return [{ build, date: day(r), url: `${PAGE}/tag/${build.version}`, since, more }]
  })
  if (later.length && !found.length) throw new Refused('There are newer versions of the engine, but none has the files for this computer with their sums. Nothing was taken.')
  return found
}

/** Asks GitHub what came out after `base`. null when nothing did. */
export async function newer(base: EngineBuild, options: Partial<ReleaseOptions> = {}): Promise<Newer | null> {
  return availableReleases(base, await releaseList(buildNumber(base.version), options))[0] ?? null
}
