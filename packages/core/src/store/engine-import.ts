import { execFile } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import type { AddEngineResult, EngineReleaseFile, Hardware, InstalledEngine } from '@app/shared'
import { message } from '../util/text.ts'
import { freeSpace, isSafeName } from './files.ts'
import { findEngine } from './library.ts'
import { architectures } from './releases.ts'
import { getJson } from './remote.ts'
import { unpack } from './unpack.ts'

const API = 'https://api.github.com'
const GITHUB = 'https://github.com'
const PER_PAGE = 30
const MAX_BYTES = 3e9
const LIFETIME = 15 * 60_000
const ARCHIVE = /\.(zip|tar\.gz|tgz)$/i
const record = (value: unknown) => value && typeof value === 'object' ? value as Record<string, unknown> : {}
const login = (value: unknown) => typeof value === 'string' && /^[\w-]{1,100}$/.test(value) ? value : null
const encoded = (text: string) => text.split('/').map(encodeURIComponent).join('/')
const plain = (url: URL) => !url.username && !url.password && !url.port && url.protocol === 'https:'

function source(address: string): { repo: string; tag?: string; latest?: true } {
  const url = URL.canParse(address) ? new URL(address) : null
  const parts = url?.pathname.replace(/\/$/, '').split('/').slice(1) ?? []
  const [owner, repo, releases, tag, ...version] = parts
  if (!url || !plain(url) || url.origin !== GITHUB || url.search || url.hash
    || !owner || !login(owner) || !repo || !/^[\w.-]{1,100}$/.test(repo)
    || (parts.length > 2 && releases !== 'releases')) {
    throw new Error('Give the HTTPS address of a GitHub repository or one of its releases.')
  }
  if (!tag) return { repo: `${owner}/${repo}` }
  if (tag === 'latest' && !version.length) return { repo: `${owner}/${repo}`, latest: true }
  if (tag !== 'tag' || !version.length) throw new Error('Give the HTTPS address of a GitHub repository or one of its releases.')
  const versionTag = decodeURIComponent(version.join('/'))
  if (versionTag.length > 200 || !versionTag.split('/').every((part) => /^[\w.+-]+$/.test(part) && part !== '.' && part !== '..')) {
    throw new Error('This GitHub release address has an invalid tag.')
  }
  return { repo: `${owner}/${repo}`, tag: versionTag }
}

/** GitHub has no hardware fields. Use published labels and names, and expose uncertainty for the user to review. */
export function releaseFit(text: string, hw: Hardware): EngineReleaseFile['fit'] | null {
  const name = text.toLowerCase()
  const has = (pattern: string) => new RegExp(`(?:^|[^a-z0-9])(?:${pattern})(?:$|[^a-z0-9])`).test(name)
  const systems = [
    ['windows', 'win(?:32|64|dows)?'],
    ['linux', 'linux|ubuntu|debian|fedora|alpine|manylinux'],
    ['macos', 'macos|darwin|osx|mac'],
  ] as const
  if (has('android|ios|freebsd|openbsd|netbsd')) return null
  const os = systems.filter(([, alias]) => has(alias))
  const arches = [
    ['x64', 'x86[-_]64|amd64|x64'],
    ['arm64', 'arm64|aarch64'],
  ] as const
  const arch = arches.filter(([, alias]) => has(alias))
  if (has('i[3-6]86|armv7l?|s390x|riscv64|ppc64le') || (has('x86') && !arch.length)) return null
  if (os.length && !os.some(([value]) => value === hw.os)) return null
  if (arch.length && !arch.some(([value]) => value === hw.cpu.arch)) return null
  if (has('avx2') && !hw.cpu.features.includes('avx2')) return null
  if (has('avx512(?:[a-z]+)?') && !hw.cpu.features.some((feature) => feature.startsWith('avx512'))) return null
  const vendor = (name: string) => hw.gpus.some((gpu) => gpu.vendor === name)
  const gpu = [
    [has('cuda(?:[0-9]+)?|cu[0-9]{2,3}'), vendor('nvidia')],
    [has('rocm|hip'), vendor('amd')],
    [has('sycl|oneapi'), vendor('intel')],
    [has('metal'), hw.os === 'macos' && hw.gpus.length > 0],
    [has('vulkan'), hw.gpus.length > 0],
  ]
  if (!has('cpu') && gpu.some(([named]) => named) && !gpu.some(([named, available]) => named && available)) return null
  return os.length && (arch.length || has('universal2?')) && (has('cpu') || gpu.some(([named, available]) => named && available)) ? 'matches' : 'unknown'
}

interface Asset { file: EngineReleaseFile; api: string; until: number }
type List = Extract<AddEngineResult, { kind: 'releases' }>
type Question = Extract<AddEngineResult, { kind: 'confirm' }>

/** The desktop RPC owns the short-lived selections. Neither preferences nor a saved download can approve one. */
export class EngineImport {
  #choices = new Map<string, Asset>()
  #questions = new Map<string, Asset>()
  #closed = new AbortController()
  #installing = false
  #engines: string
  #keep: (engine: InstalledEngine) => void

  constructor(engines: string, keep: (engine: InstalledEngine) => void) {
    this.#engines = engines
    this.#keep = keep
  }

  close(): void {
    this.#closed.abort()
    this.#choices.clear()
    this.#questions.clear()
  }

  async list(address: string, page: number, hw: Hardware): Promise<List> {
    const { repo, tag, latest } = source(address)
    const route = `/repos/${repo}/releases`
    const lookup = latest ? '/latest' : tag ? `/tags/${encodeURIComponent(tag)}` : `?per_page=${PER_PAGE}&page=${page}`
    const found = await getJson(API + route + lookup, {
      who: 'GitHub', timeoutMs: 30_000, signal: this.#closed.signal,
      allowed: (u) => plain(u) && u.origin === API,
    }, 16e6)
    this.#closed.signal.throwIfAborted()
    const one = !!(tag || latest)
    if (!one && !Array.isArray(found)) throw new Error('GitHub returned an unreadable release list.')
    const rows: unknown[] = one ? [found] : found as unknown[]
    const files: EngineReleaseFile[] = []
    for (const [id, asset] of this.#choices) if (asset.until <= Date.now()) this.#choices.delete(id)
    for (const raw of rows) {
      const release = record(raw), version = release.tag_name
      if (release.draft !== false || typeof version !== 'string' || !version.length || version.length > 200 || !Array.isArray(release.assets)) continue
      for (const rawAsset of release.assets) {
        const a = record(rawAsset), { name, size, digest } = a
        if (typeof name !== 'string' || !isSafeName(name) || !ARCHIVE.test(name) || /^(cudart|checksums?)[-_.]/i.test(name)
          || a.state !== 'uploaded' || typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0 || size > MAX_BYTES
          || typeof a.id !== 'number' || !Number.isSafeInteger(a.id) || a.id <= 0) continue
        const fit = releaseFit(`${name} ${typeof a.label === 'string' ? a.label : ''}`, hw)
        const sha256 = typeof digest === 'string' ? /^sha256:([a-f0-9]{64})$/i.exec(digest)?.[1]?.toLowerCase() : undefined
        if (!fit || (digest && !sha256)) continue
        const url = `${GITHUB}/${repo}/releases/download/${encoded(version)}/${encodeURIComponent(name)}`
        const date = Date.parse(String(release.published_at ?? a.created_at))
        if (!Number.isFinite(date)) continue
        const file: EngineReleaseFile = {
          id: randomUUID(), name, bytes: size, date: new Date(date).toISOString(),
          publisher: login(record(a.uploader).login) ?? login(record(release.author).login) ?? repo.split('/')[0]!,
          repository: repo, version, url, sha256: sha256 ?? null, fit,
        }
        files.push(file)
        this.#choices.set(file.id, { file, api: `${API}/repos/${repo}/releases/assets/${a.id}`, until: Date.now() + LIFETIME })
      }
    }
    while (this.#choices.size > 5_000) this.#choices.delete(this.#choices.keys().next().value!)
    return { kind: 'releases', files, nextPage: !one && rows.length === PER_PAGE && page < 100 ? page + 1 : null }
  }

  question(id: string): Question {
    const asset = this.#choices.get(id)
    if (!asset || asset.until <= Date.now()) throw new Error('Open the release list again and choose the file.')
    this.#choices.delete(id)
    const token = randomUUID()
    for (const [key, pending] of this.#questions) if (pending.until <= Date.now()) this.#questions.delete(key)
    this.#questions.set(token, { ...asset, until: Date.now() + LIFETIME })
    const warning = 'This program comes from someone else. The app cannot verify that it is safe. It will run with your permissions.'
    return { kind: 'confirm', token, file: asset.file, warning: warning + (asset.file.sha256 ? '' : ' GitHub gives no checksum for this file.') }
  }

  async install(token: string): Promise<InstalledEngine> {
    const asset = this.#questions.get(token)
    if (!asset || asset.until <= Date.now()) throw new Error('Choose a file and confirm the download first.')
    if (this.#installing) throw new Error('Wait for the other engine import to finish.')
    this.#questions.delete(token)
    this.#installing = true
    let staging: string | undefined
    let installed = false
    try {
      const signal = this.#closed.signal
      signal.throwIfAborted()
      await mkdir(this.#engines, { recursive: true })
      const { file } = asset
      const room = await freeSpace(this.#engines)
      if (room !== null && room < file.bytes * 3.5 + 2e9) throw new Error('There is too little disk space to download and unpack this engine.')
      staging = await mkdtemp(path.join(this.#engines, 'github-'))
      const archive = path.join(staging, file.name), folder = path.join(staging, 'files')
      await fetchAsset(asset, archive, signal)
      await unpack([archive], folder, signal)
      await rm(archive)
      const found = await findEngine(folder)
      const program = path.join(folder, found.program)
      let output: string
      try {
        const run = (flag: string) => promisify(execFile)(program, [flag], {
          cwd: path.dirname(program), windowsHide: true, signal, timeout: 15_000, maxBuffer: 512_000,
        })
        const help = await run('--help')
        if (!`${help.stdout}${help.stderr}`.trim()) throw new Error('The program gave no help output.')
        const version = await run('--version')
        output = `${version.stdout}\n${version.stderr}`
      } catch (e) {
        const stderr = (e as { stderr?: unknown } | null)?.stderr
        const detail = (typeof stderr === 'string' && stderr.trim() ? stderr.trim().split(/\r?\n/).at(-1) : message(e).split(/\r?\n/)[0])?.slice(0, 240)
        throw new Error(`The engine could not start on this computer. ${detail}`, { cause: e })
      }
      const version = /\bversion\s*:\s*(\d+)\b/i.exec(output)?.[1]
      const families = await architectures(file.version, { repository: file.repository, signal }).catch(() => undefined)
      signal.throwIfAborted()
      const engine: InstalledEngine = {
        ...found, id: path.basename(staging), folder, staged: true, version: version ? `b${version}` : file.version,
        ...(families ? { families } : {}),
      }
      this.#keep(engine)
      installed = true
      return engine
    } finally {
      this.#installing = false
      if (staging && !installed) await rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  }

  accept({ staged: _, ...engine }: InstalledEngine): void { this.#keep(engine) }
}

async function fetchAsset(asset: Asset, to: string, closing: AbortSignal): Promise<void> {
  const signal = AbortSignal.any([closing, AbortSignal.timeout(30 * 60_000)])
  let url = new URL(asset.api)
  for (let hops = 0; hops < 6; hops++) {
    if (!plain(url) || (url.href !== asset.api && !/^(?:objects|release-assets)\.githubusercontent\.com$/.test(url.hostname))) {
      throw new Error('GitHub redirected the engine file to an unexpected address.')
    }
    const response = await fetch(url, { signal, redirect: 'manual', credentials: 'omit', headers: { accept: 'application/octet-stream' } })
    const next = response.headers.get('location')
    if (response.status >= 300 && response.status < 400 && next) {
      await response.body?.cancel()
      url = new URL(next, url)
      continue
    }
    if (response.status !== 200 || !response.body || response.headers.get('content-type')?.includes('json')) {
      await response.body?.cancel()
      throw new Error('GitHub could not provide the selected engine file. Open the release and try again.')
    }
    const hash = asset.file.sha256 ? createHash('sha256') : null
    let bytes = 0
    const check = async function* (chunks: AsyncIterable<Uint8Array>) {
      for await (const chunk of chunks) {
        bytes += chunk.length
        if (bytes > asset.file.bytes) throw new Error('The engine file is larger than GitHub announced.')
        hash?.update(chunk)
        yield chunk
      }
    }
    await pipeline(response.body, check, createWriteStream(to, { flags: 'wx' }), { signal })
    if (bytes !== asset.file.bytes) throw new Error('The engine file size differs from the size GitHub announced.')
    if (hash && hash.digest('hex') !== asset.file.sha256) throw new Error('The engine file does not match the SHA-256 checksum from GitHub.')
    return
  }
  throw new Error('GitHub redirected the engine file too many times.')
}
