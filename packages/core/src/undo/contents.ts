import { createHash, randomBytes } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { open, rm, type FileHandle } from 'node:fs/promises'
import path from 'node:path'
import { writeState } from '../store/files.ts'

export const hashOf = (data: Uint8Array): string => createHash('sha256').update(data).digest('hex')

interface Pack { items: Map<string, { at: number; bytes: number }>; bytes: number }

/**
 * Keeps file contents by their sum, each one once. Contents that arrive together are written into one file,
 * because thousands of small files take Windows many seconds and one takes it none.
 */
export class Contents {
  private readonly folder: string
  private readonly packs = new Map<string, Pack>()
  private readonly where = new Map<string, string>()

  constructor(folder: string) {
    this.folder = folder
    mkdirSync(folder, { recursive: true })
    const names = readdirSync(folder)
    for (const name of names) {
      const id = /^([0-9a-f]{16})\.pack$/.exec(name)?.[1]
      let list: unknown = null, bytes = 0
      if (id) {
        // A virus scanner holds a list for a moment. What can't be read now rests until the next start and is never thrown away for it.
        try { list = JSON.parse(readFileSync(this.list(id), 'utf8')); bytes = statSync(path.join(folder, name)).size } catch (e) { const { code } = e as { code?: string }; if (code && code !== 'ENOENT') continue }
      }
      if (!id || !Array.isArray(list)) { if (!names.includes(name.replace(/\.json$/, '.pack')) || id) rmSync(path.join(folder, name), { recursive: true, force: true }); continue }
      const items: Pack['items'] = new Map()
      for (const row of list as unknown[]) {
        const [hash, at, size] = Array.isArray(row) ? row as [string, number, number] : []
        if (typeof hash === 'string' && Number.isSafeInteger(at) && Number.isSafeInteger(size) && at! >= 0 && size! >= 0 && at! + size! <= bytes) items.set(hash, { at: at!, bytes: size! })
      }
      this.keep(id, { items, bytes })
    }
  }

  private pack(id: string): string { return path.join(this.folder, `${id}.pack`) }
  private list(id: string): string { return path.join(this.folder, `${id}.json`) }
  private keep(id: string, pack: Pack): void {
    this.packs.set(id, pack)
    for (const hash of pack.items.keys()) this.where.set(hash, id)
  }

  has(hash: string): boolean { return this.where.has(hash) }

  /** The content with this sum, or null when it is missing or damaged. A damaged one is forgotten, so the next snapshot stores it again. */
  async get(hash: string): Promise<Buffer | null> {
    const id = this.where.get(hash)
    const item = id === undefined ? undefined : this.packs.get(id)?.items.get(hash)
    if (id === undefined || !item) return null
    const data = Buffer.alloc(item.bytes)
    let file: FileHandle | null = null
    try {
      file = await open(this.pack(id), 'r')
      for (let done = 0; done < item.bytes;) {
        const { bytesRead } = await file.read(data, done, item.bytes - done, item.at + done)
        if (!bytesRead) break
        done += bytesRead
      }
      if (hashOf(data) === hash) return data
    } catch { return null /* perhaps only for a moment, so it isn't forgotten */ } finally { await file?.close() }
    this.where.delete(hash)
    this.packs.get(id)?.items.delete(hash)
    return null
  }

  /** Collects new contents. They count from `finish` on; after `drop` it's as if they had never come. */
  writer(): Writer {
    const id = randomBytes(8).toString('hex')
    const pack: Pack = { items: new Map(), bytes: 0 }
    let file: Promise<FileHandle> | null = null
    let turn: Promise<unknown> = Promise.resolve()
    return {
      add: (hash, data) => {
        if (this.has(hash) || pack.items.has(hash)) return turn.then(() => {})
        const at = pack.bytes
        pack.items.set(hash, { at, bytes: data.length })
        pack.bytes += data.length
        file ??= open(this.pack(id), 'wx', 0o600)
        const mine = turn.then(async () => {
          const f = await file!
          for (let done = 0; done < data.length;) done += (await f.write(data, done, data.length - done, at + done)).bytesWritten
        })
        turn = mine
        mine.catch(() => {})
        return mine
      },
      finish: async () => {
        await turn
        if (!file) return
        const f = await file
        try { await f.sync() } finally { await f.close() }
        writeState(this.list(id), [...pack.items].map(([hash, i]) => [hash, i.at, i.bytes]))
        this.keep(id, pack)
      },
      drop: async () => {
        await turn.catch(() => {})
        const f = await file?.catch(() => null)
        await f?.close().catch(() => {})
        await rm(this.pack(id), { force: true }).catch(() => {})
      },
    }
  }

  /** Frees everything that isn't used. A pack that is still used for more than half stays as it is. */
  async clean(used: Set<string>): Promise<void> {
    for (const [id, pack] of [...this.packs]) {
      const live = [...pack.items].filter(([hash]) => used.has(hash) && this.where.get(hash) === id)
      const bytes = live.reduce((sum, [, i]) => sum + i.bytes, 0)
      if (live.length && bytes * 2 >= pack.bytes) continue
      const saved: Buffer[] = []
      const hashes: string[] = []
      for (const [hash] of live) { const data = await this.get(hash); if (data) { saved.push(data); hashes.push(hash) } }
      if (live.some(([hash]) => this.has(hash) && !hashes.includes(hash))) continue // can't be read just now: leave it for the next time
      for (const hash of pack.items.keys()) if (this.where.get(hash) === id) this.where.delete(hash)
      this.packs.delete(id)
      const w = this.writer()
      try {
        for (const [i, data] of saved.entries()) await w.add(hashes[i]!, data)
        await w.finish()
      } catch (e) {
        await w.drop()
        this.keep(id, pack) // the old one is still there
        throw e
      }
      // First the list: a pack without a list is swept away at the next start.
      await rm(this.list(id), { force: true })
      await rm(this.pack(id), { force: true }).catch(() => {})
    }
  }
}

export interface Writer { add(hash: string, data: Buffer): Promise<void>; finish(): Promise<void>; drop(): Promise<void> }
