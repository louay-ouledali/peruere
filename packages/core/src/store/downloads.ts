import { HubBreak, hubFetch } from './hub-requests.ts'
import { createHash, type Hash } from 'node:crypto'
import { statSync } from 'node:fs'
import { mkdir, open, rm, rmdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import type { Download, RemoteFile } from '@app/shared'
import { codeOf, freeSpace, gigabytes, isSafeName, move, readState, writeState } from './files.ts'

export type DownloadFile = Pick<RemoteFile, 'name' | 'url' | 'bytes' | 'sha256'>
type CheckedFile = DownloadFile | (Omit<DownloadFile, 'sha256'> & { gitBlobSha1: string })
export interface DownloadItems { id: string; label: string; kind: Download['kind']; files: CheckedFile[]; after?: string }

export interface DownloadOptions {
  /** Where unfinished downloads are remembered. */
  stateFile: string
  onChange?: (d: Download) => void
  /** True when this was already taken over. Such a leftover of a sudden end is forgotten. */
  isDone?: (id: string) => boolean
  /** Called when every file is there and correct, before the download counts as done. `written` are the files this download made. If it ends well, the files are no longer this class's to remove. */
  finish?: (items: DownloadItems, folder: string, written: string[], signal: AbortSignal) => Promise<void>
  allowed?: (url: URL) => boolean
  freeSpace?: (folder: string) => Promise<number | null>
  /** Give up on a silent connection after this long, and try again after these pauses. */
  stallMs?: number
  retryMs?: number[]
  /** Shared dependencies may be useful to other jobs, even if this one is cancelled. */
  retainOnCancel?: (file: CheckedFile, jobId: string) => boolean
}

/** Left free on the disk, so the computer keeps working while a model arrives. */
const SPARE = 2e9
/** An engine takes about this much more room once it's unpacked. */
const UNPACKED = 2.5
export const downloadRoom = (bytes: number, archive = false): number => Math.ceil(bytes * (archive ? 1 + UNPACKED : 1)) + SPARE

/** Hugging Face and GitHub with the servers they hand files over from. Everything else is refused, also when one of them points there. */
export function officialHost(url: URL): boolean {
  return url.protocol === 'https:' && url.port === '' && url.username === '' && url.password === ''
    && (/^(huggingface\.co|github\.com|(objects|release-assets)\.githubusercontent\.com)$/.test(url.hostname) || /^([a-z0-9-]+\.)+hf\.co$/.test(url.hostname))
}

/** Ends the download. The message goes to the user. */
class Stop extends Error {}
/** The connection failed. Worth another try. */
class Again extends Error {}

interface Job extends DownloadItems {
  folder: string
  state: Download['state']
  error?: string
  /** Files this download wrote itself, complete and checked. */
  written: string[]
  /** The folder didn't exist before, so it goes again when the download is cancelled. */
  madeFolder: boolean
  bytes: number
  speed: number
  abort: AbortController | null
  running: Promise<void> | null
  /** The sum so far, so that a pause doesn't mean reading everything again. */
  hash: { name: string; at: number; sum: Hash } | null
}

/** One download at a time, the others wait. Everything survives a restart: what arrived stays in a .partial file. */
export class Downloads {
  private readonly o: Required<Pick<DownloadOptions, 'allowed' | 'freeSpace' | 'stallMs' | 'retryMs' | 'stateFile'>> & DownloadOptions
  private readonly jobs = new Map<string, Job>()
  private current: Job | null = null
  private closed = false

  constructor(options: DownloadOptions) {
    this.o = { allowed: officialHost, freeSpace, stallMs: 60_000, retryMs: [1_000, 2_000, 4_000, 8_000, 15_000, 30_000], ...options }
    const saved = readState(options.stateFile)
    for (const s of Array.isArray(saved) ? saved as Partial<Job>[] : []) {
      // The state file could be damaged or edited: take only what start() would accept.
      if (!s || typeof s.id !== 'string' || typeof s.label !== 'string' || typeof s.folder !== 'string' || !path.isAbsolute(s.folder) || (s.kind !== 'model' && s.kind !== 'engine') || !Array.isArray(s.files) || this.problem(s.files) || options.isDone?.(s.id)) continue
      const written = Array.isArray(s.written) ? s.written.filter((n) => s.files!.some((f) => f.name === n)) : []
      this.jobs.set(s.id, {
        id: s.id, label: s.label, kind: s.kind, files: s.files, folder: s.folder, written, state: s.state === 'failed' ? 'failed' : 'paused', ...(typeof s.error === 'string' && s.state === 'failed' ? { error: s.error } : {}),
        ...(s.kind === 'model' && typeof s.after === 'string' ? { after: s.after } : {}),
        madeFolder: s.madeFolder === true, bytes: s.files.reduce((sum, f) => sum + Math.min(f.bytes, sizeNow(path.join(s.folder!, f.name)) ?? sizeNow(path.join(s.folder!, `${f.name}.partial`)) ?? 0), 0), speed: 0, abort: null, running: null, hash: null,
      })
    }
  }

  list(): Download[] { return [...this.jobs.values()].map(view) }

  private problem(files: CheckedFile[]): string | null {
    if (!files.length) return 'There is nothing to download.'
    if (new Set(files.map((f) => String(f?.name).toLowerCase())).size !== files.length) return 'Two files have the same name.'
    for (const f of files) {
      if (typeof f?.name !== 'string' || !isSafeName(f.name) || !Number.isSafeInteger(f.bytes) || f.bytes <= 0 || (typeof f.url !== 'string') ||
        ('gitBlobSha1' in f ? !/^[0-9a-f]{40}$/.test(f.gitBlobSha1) : !/^[0-9a-f]{64}$/.test(f.sha256))) return 'The description of a file is not complete, so it can\'t be checked.'
      if (!URL.canParse(f.url) || !this.o.allowed(new URL(f.url))) return `${f.name} doesn't come from an official source.`
    }
    return null
  }

  /** Starts a download, or goes on with the one that has the same id. */
  async start(items: DownloadItems, targetFolder: string): Promise<Download> {
    const old = this.jobs.get(items.id)
    if (old && old.state !== 'done') {
      if (old.after !== items.after) throw new Error('Cancel the earlier download before starting with a different engine.')
      if (old.state === 'paused' || old.state === 'failed') this.resume(items.id)
      return view(old)
    }
    const problem = this.problem(items.files) ?? (path.isAbsolute(targetFolder) ? null : 'The folder for the download is not a full path.')
    if (problem) throw new Error(problem)
    const job: Job = { id: items.id, label: items.label, kind: items.kind, files: items.files.map(copyFile), folder: targetFolder, state: 'waiting', written: [], madeFolder: false, bytes: 0, speed: 0, abort: null, running: null, hash: null, ...(items.after ? { after: items.after } : {}) }
    this.jobs.set(job.id, job)
    this.changed(job)
    this.next()
    return view(job)
  }

  pause(id: string): void {
    const job = this.need(id)
    if (job.state !== 'running' && job.state !== 'waiting' && job.state !== 'checking') return
    this.set(job, 'paused')
    job.abort?.abort()
  }

  resume(id: string): void {
    const job = this.need(id)
    if (job.state !== 'paused' && job.state !== 'failed') return
    const before = job.after ? this.jobs.get(job.after) : undefined
    if (before?.kind === 'engine') this.resume(before.id)
    if (job.after && before?.kind !== 'engine' && !this.o.isDone?.(job.after)) throw new Error('Start the engine download first.')
    this.set(job, 'waiting')
    this.next()
  }

  /** Forgets the download and removes what it wrote. Files that were there before stay. */
  cancel(id: string): Promise<void> {
    const job = this.need(id)
    this.jobs.delete(id)
    this.save()
    const done = job.state === 'done'
    job.abort?.abort()
    if (done) return Promise.resolve()
    for (const [other, dependent] of this.jobs) if (dependent.after === id) void this.cancel(other)
    job.state = 'cancelled'
    delete job.error
    job.speed = 0
    this.o.onChange?.(view(job))
    const running = job.running ?? Promise.resolve()
    return running.then(async () => {
      // Started again in the meantime: the new one goes on with these files.
      if (this.jobs.has(id)) return
      for (const f of job.files) {
        if (this.o.retainOnCancel?.(f, id)) continue
        await rm(path.join(job.folder, `${f.name}.partial`), { force: true }).catch(() => {})
        if (job.written.includes(f.name)) await rm(path.join(job.folder, f.name), { force: true }).catch(() => {})
      }
      if (job.madeFolder) await rmdir(job.folder).catch(() => {}) // only works when it is empty
    })
  }

  /** Stops everything for the end of the app. The next start shows the downloads as paused. */
  async close(): Promise<void> {
    this.closed = true
    const job = this.current
    if (job && (job.state === 'running' || job.state === 'checking')) this.pause(job.id)
    await job?.running
  }

  private need(id: string): Job {
    const job = this.jobs.get(id)
    if (!job) throw new Error('This download is no longer there. Start it again from the store.')
    return job
  }

  private set(job: Job, state: Download['state'], error?: string): void {
    job.state = state
    job.speed = 0
    if (error === undefined) delete job.error
    else job.error = error
    this.changed(job)
  }

  /** A new step of the work, unless it was paused or cancelled a moment ago. */
  private phase(job: Job, state: 'running' | 'checking', signal: AbortSignal): void {
    signal.throwIfAborted()
    this.set(job, state)
  }

  private changed(job: Job): void {
    if (this.jobs.get(job.id) !== job) return
    this.save()
    this.o.onChange?.(view(job))
  }

  private save(): void {
    const open = [...this.jobs.values()].filter((j) => j.state !== 'done')
    // On a full disk the list can't be written. The downloads themselves report that, and go on from their files.
    try { writeState(this.o.stateFile, open.map(({ id, label, kind, files, folder, state, error, written, madeFolder, after }) => ({ id, label, kind, files, folder, state, error, written, madeFolder, after }))) } catch { /* see above */ }
  }

  private next(): void {
    if (this.current || this.closed) return
    const job = [...this.jobs.values()].find((j) => j.state === 'waiting' && (!j.after || this.o.isDone?.(j.after) || this.jobs.get(j.after)?.state === 'done'))
    if (!job) return
    this.current = job
    job.abort = new AbortController()
    job.running = this.work(job, job.abort.signal).finally(() => {
      job.running = null
      job.abort = null
      this.current = null
      this.next()
    })
  }

  private async work(job: Job, signal: AbortSignal): Promise<void> {
    try {
      this.set(job, 'running')
      if (await mkdir(job.folder, { recursive: true }) !== undefined) job.madeFolder = true
      await this.checkSpace(job)
      let before = 0
      for (const file of job.files) {
        await this.fetchFile(job, file, before, signal)
        before += file.bytes
      }
      this.phase(job, 'checking', signal)
      await this.o.finish?.(job, job.folder, job.written, signal)
      this.set(job, 'done')
    } catch (e) {
      if (signal.aborted) return // paused or cancelled: the state is already set
      this.set(job, 'failed', explain(e))
    }
  }

  private async checkSpace(job: Job): Promise<void> {
    let need = 0
    for (const f of job.files) {
      const there = await size(path.join(job.folder, f.name)) ?? await size(path.join(job.folder, `${f.name}.partial`)) ?? 0
      need += Math.max(0, f.bytes - there)
      if (job.kind === 'engine') need += f.bytes * UNPACKED
    }
    const free = await this.o.freeSpace(job.folder)
    if (free !== null && need + SPARE > free) throw new Stop(`There isn't enough room on this disk: ${gigabytes(need + SPARE)} are needed and ${gigabytes(free)} are free.`)
  }

  private async fetchFile(job: Job, file: CheckedFile, before: number, signal: AbortSignal): Promise<void> {
    const target = path.join(job.folder, file.name)
    const partial = `${target}.partial`
    const there = await size(target)
    if (there !== null) {
      if (!job.written.includes(file.name) || there !== file.bytes) {
        this.phase(job, 'checking', signal)
        const sum = there === file.bytes ? (await this.sumOf(target, there, file, signal)).digest('hex') : ''
        if (sum !== expected(file)) throw new Stop(`There is already another file named ${file.name} in this folder. Move it away or choose another folder.`)
      }
      job.bytes = before + file.bytes
      return
    }

    const retries = this.o.retryMs
    for (let tries = 0; ;) {
      signal.throwIfAborted()
      const start = Math.min(await size(partial) ?? 0, file.bytes)
      try {
        await this.receive(job, file, partial, before, signal)
        break
      } catch (e) {
        signal.throwIfAborted()
        if (!(e instanceof Again)) throw e
        if ((await size(partial) ?? 0) > start) tries = 0 // it did move, so the connection isn't dead
        const pause = retries[tries++]
        if (pause === undefined) throw new Stop('The connection keeps breaking off. Check the internet connection, then continue.')
        job.speed = 0
        this.o.onChange?.(view(job))
        await wait(pause, undefined, { signal })
      }
    }
    this.phase(job, 'checking', signal)
    const sum = job.hash!.sum.digest('hex')
    job.hash = null
    if (sum !== expected(file)) {
      await rm(partial, { force: true })
      job.bytes = before
      throw new Stop(`${file.name} arrived, but it isn't the official file. It was thrown away. Try again.`)
    }
    if (await size(target) !== null) throw new Stop(`Another file named ${file.name} has appeared in this folder. Move it away, then continue.`)
    await move(partial, target)
    job.written.push(file.name)
    this.save()
  }

  /** Gets the missing rest of one file. The sum grows along with it. */
  private async receive(job: Job, file: CheckedFile, partial: string, before: number, signal: AbortSignal): Promise<void> {
    let at = await size(partial) ?? 0
    if (at > file.bytes) { await rm(partial, { force: true }); at = 0 }
    if (job.hash?.name !== file.name || job.hash.at !== at) {
      if (at > 50e6) this.phase(job, 'checking', signal)
      job.hash = { name: file.name, at, sum: at ? await this.sumOf(partial, at, file, signal) : newSum(file) }
    }
    job.bytes = before + at
    this.phase(job, 'running', signal)
    if (at === file.bytes) return

    const stall = new AbortController()
    let timer = setTimeout(() => stall.abort(), this.o.stallMs)
    const both = AbortSignal.any([signal, stall.signal])
    try {
      const response = await this.ask(file.url, at, both)
      if (response.status === 416) { // the server knows nothing past this point: begin again
        await response.body?.cancel()
        await rm(partial, { force: true })
        job.hash = null
        throw new Again()
      }
      if (response.status === 200) at = 0 // it sends the whole file, whatever was asked
      else {
        const range = /^bytes (\d+)-\d+\/(\d+|\*)$/.exec(response.headers.get('content-range') ?? '')
        if (!range || Number(range[1]) !== at || (range[2] !== '*' && Number(range[2]) !== file.bytes)) throw new Stop(`${file.name} has changed at its source. Update the app to get the new one.`)
      }
      if (at === 0) { job.hash = { name: file.name, at: 0, sum: newSum(file) }; job.bytes = before }

      const out = await open(partial, at ? 'r+' : 'w')
      try {
        const marks: [time: number, bytes: number][] = [[Date.now(), at]]
        let shown = 0
        for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
          clearTimeout(timer)
          both.throwIfAborted()
          if (at + chunk.length > file.bytes) throw new Stop(`${file.name} is longer than the official file. Nothing more was taken.`)
          for (let done = 0; done < chunk.length;) done += (await out.write(chunk, done, chunk.length - done, at + done)).bytesWritten
          job.hash!.sum.update(chunk)
          at += chunk.length
          job.hash!.at = at
          job.bytes = before + at
          const now = Date.now()
          if (now - shown >= 250) {
            shown = now
            marks.push([now, at])
            while (marks.length > 2 && now - marks[0]![0] > 5_000) marks.shift()
            const [then, bytes] = marks[0]!
            job.speed = now - then >= 200 ? Math.round(((at - bytes) * 1000) / (now - then)) : 0
            if (job.state === 'running') this.o.onChange?.(view(job))
          }
          timer = setTimeout(() => stall.abort(), this.o.stallMs)
        }
        await out.sync()
      } finally { await out.close() }
      if (at < file.bytes) throw new Again()
    } catch (e) {
      if (e instanceof HubBreak) throw new Stop(e.message)
      if (e instanceof Stop || e instanceof Again || signal.aborted || isDisk(e)) throw e
      throw new Again('', { cause: e })
    } finally { clearTimeout(timer) }
  }

  /** Follows redirects by hand, so that each address is checked before anything is sent there. */
  private async ask(first: string, at: number, signal: AbortSignal): Promise<Response> {
    let url = new URL(first)
    for (let hops = 0; hops < 6; hops++) {
      if (!this.o.allowed(url)) throw new Stop(`The download was sent on to ${url.hostname}, which is not an official source. It was stopped.`)
      const r = await hubFetch(url, { redirect: 'manual', signal, headers: { 'accept-encoding': 'identity', ...(at ? { range: `bytes=${at}-` } : {}) } })
      if (r.status === 200 || r.status === 206 || r.status === 416) return r
      await r.body?.cancel()
      if (r.status >= 300 && r.status < 400) {
        const to = r.headers.get('location')
        if (!to || !URL.canParse(to, url.href)) throw new Again()
        url = new URL(to, url)
      } else if (r.status === 429 || r.status === 408 || r.status >= 500) throw new Again()
      else throw new Stop(r.status === 404 || r.status === 410 ? 'This file is no longer offered at its source.' : `The source refuses to hand over this file (answer ${r.status}).`)
    }
    throw new Stop('The source sends the download in circles.')
  }

  private async sumOf(file: string, bytes: number, checked: CheckedFile, signal: AbortSignal): Promise<Hash> {
    const sum = newSum(checked)
    const handle = await open(file, 'r')
    try {
      const buffer = Buffer.alloc(4 * 1024 ** 2)
      for (let at = 0; at < bytes;) {
        signal.throwIfAborted()
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, bytes - at), at)
        if (!bytesRead) break
        sum.update(buffer.subarray(0, bytesRead))
        at += bytesRead
      }
    } finally { await handle.close() }
    return sum
  }
}

function copyFile(file: CheckedFile): CheckedFile {
  const { name, url, bytes } = file
  return { name, url, bytes, ...('gitBlobSha1' in file ? { gitBlobSha1: file.gitBlobSha1 } : { sha256: file.sha256 }) }
}
const expected = (file: CheckedFile): string => 'gitBlobSha1' in file ? file.gitBlobSha1 : file.sha256
const newSum = (file: CheckedFile): Hash => 'gitBlobSha1' in file ? createHash('sha1').update(`blob ${file.bytes}\0`) : createHash('sha256')

function view(j: Job): Download {
  return { id: j.id, label: j.label, kind: j.kind, state: j.state, bytes: j.state === 'done' ? sumBytes(j) : j.bytes, totalBytes: sumBytes(j), bytesPerSecond: j.state === 'running' ? j.speed : 0,
    ...(j.after ? { after: j.after } : {}), ...(j.error === undefined ? {} : { error: j.error }) }
}
const sumBytes = (j: Job): number => j.files.reduce((a, f) => a + f.bytes, 0)
const size = (file: string): Promise<number | null> => stat(file).then((s) => (s.isFile() ? s.size : null), () => null)
const sizeNow = (file: string): number | null => { const s = statSync(file, { throwIfNoEntry: false }); return s?.isFile() ? s.size : null }
const isDisk = (e: unknown): boolean => ['ENOSPC', 'EACCES', 'EPERM', 'EROFS', 'EIO', 'ENOENT', 'EBUSY', 'EDQUOT', 'EFBIG'].includes(codeOf(e))

function explain(e: unknown): string {
  switch (codeOf(e)) {
    case 'ENOSPC': case 'EDQUOT': return 'The disk is full. Make room, then continue.'
    case 'EFBIG': return 'This disk can\'t hold files this large. Choose a folder on another disk.'
    case 'EACCES': case 'EPERM': case 'EROFS': return 'The app may not write in this folder. Choose another one.'
    case 'EBUSY': return 'Another program is using the file. Close it, then continue.'
  }
  return e instanceof Error && e.message ? e.message : 'Something went wrong with this download. Try again.'
}
