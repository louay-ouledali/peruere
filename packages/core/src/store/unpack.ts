import { createReadStream } from 'node:fs'
import { copyFile, mkdir, open, rm, stat, symlink, type FileHandle } from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { crc32, createGunzip, createInflateRaw } from 'node:zlib'
import { isSafeName } from './files.ts'

/** An archive that is damaged or tries something it shouldn't. */
export class UnpackError extends Error { override name = 'UnpackError' }

const LIMIT = { entries: 20_000, bytes: 12e9, depth: 12, list: 64 * 1024 ** 2 }
const damaged = (): UnpackError => new UnpackError('The downloaded archive is damaged.')
const unsafe = (name: string): UnpackError => new UnpackError(`The archive holds something that isn't safe to unpack: ${JSON.stringify(name.slice(0, 80))}.`)

interface Link { at: string[]; to: string; hard: boolean }

/**
 * Unpacks .zip and .tar.gz files into one new folder. A folder that wraps a whole archive is left out, so libraries from a second archive land next to the program.
 * Nothing is written outside the folder: every name is checked, and links are made last, so no file can be written through one.
 */
export async function unpack(archives: string[], folder: string, signal?: AbortSignal): Promise<void> {
  await mkdir(folder, { recursive: false })
  const total = { entries: 0, bytes: 0 }
  for (const archive of archives) {
    const out = new Output(folder, total, signal)
    if (/\.zip$/i.test(archive)) await unzip(archive, out)
    else if (/\.(tar\.gz|tgz)$/i.test(archive)) await untar(archive, out)
    else throw new UnpackError('This kind of archive is not known.')
    await out.finish()
  }
}

class Output {
  private readonly folder: string
  private readonly total: { entries: number; bytes: number }
  readonly signal: AbortSignal | undefined
  private readonly links: Link[] = []
  /** The folder around everything. undefined: not known yet, null: there is none. */
  private wrap: string | null
  constructor(folder: string, total: { entries: number; bytes: number }, signal?: AbortSignal) { this.folder = folder; this.total = total; this.signal = signal; this.wrap = null }

  /** Archives of the engine start with their wrapping folder, if they have one. */
  startsWith(name: string): void { this.wrap = /^(?:\.\/)?([^/]+)\/$/.exec(name.replaceAll('\\', '/'))?.[1] ?? null }

  private parts(name: string): string[] {
    const plain = name.replaceAll('\\', '/')
    if (plain.startsWith('/')) throw unsafe(name)
    const parts = plain.split('/').filter((p) => p !== '' && p !== '.')
    if (parts.length > LIMIT.depth || !parts.every(isSafeName)) throw unsafe(name)
    return this.wrap !== null && parts[0] === this.wrap ? parts.slice(1) : parts
  }

  private count(name: string, bytes: number): void {
    this.total.entries++
    this.addBytes(name, bytes)
  }

  private addBytes(name: string, bytes: number): void {
    this.signal?.throwIfAborted()
    this.total.bytes += bytes
    if (!Number.isSafeInteger(bytes) || bytes < 0) throw damaged()
    if (this.total.entries > LIMIT.entries || this.total.bytes > LIMIT.bytes) throw new UnpackError(`The archive unpacks to far more than an engine needs (${JSON.stringify(name.slice(0, 80))}).`)
  }

  metadata(bytes: number): void { this.count('tar metadata', bytes) }

  async directory(name: string): Promise<void> {
    this.count(name, 0)
    await mkdir(path.join(this.folder, ...this.parts(name)), { recursive: true })
  }

  /** Opens a new file. The caller writes exactly `bytes` and closes it. */
  async file(name: string, bytes: number, runs: boolean): Promise<FileHandle> {
    this.count(name, bytes)
    const parts = this.parts(name)
    if (!parts.length) throw unsafe(name)
    const target = path.join(this.folder, ...parts)
    await mkdir(path.dirname(target), { recursive: true })
    await rm(target, { force: true })
    return await open(target, 'wx', runs ? 0o755 : 0o644)
  }

  link(name: string, to: string, hard: boolean): void {
    this.count(name, 0)
    const at = this.parts(name)
    if (!at.length || /^([/\\]|[a-z]:)/i.test(to)) throw unsafe(`${name} -> ${to}`)
    // Followed step by step from where the link sits. It must stay inside at every step.
    const steps = hard ? [] : at.slice(0, -1)
    for (const step of (hard ? this.parts(to) : to.replaceAll('\\', '/').split('/'))) {
      if (step === '' || step === '.') continue
      if (step === '..') { if (!steps.length) throw unsafe(`${name} -> ${to}`); steps.pop() } else if (isSafeName(step)) steps.push(step)
      else throw unsafe(`${name} -> ${to}`)
    }
    this.links.push({ at, to: steps.join('/'), hard })
  }

  async finish(): Promise<void> {
    // A link may point to another link: go round until no more can be made.
    let left = this.links
    while (left.length) {
      const later: Link[] = []
      for (const l of left) {
        const target = path.join(this.folder, ...l.at)
        const source = path.join(this.folder, ...l.to.split('/'))
        const info = await stat(source).catch(() => null)
        if (!info?.isFile()) { later.push(l); continue }
        await mkdir(path.dirname(target), { recursive: true })
        await rm(target, { force: true })
        // Windows wants special rights for links, so it gets a copy.
        if (l.hard || process.platform === 'win32') {
          this.addBytes(l.at.join('/'), info.size)
          await copyFile(source, target)
        }
        else await symlink(path.relative(path.dirname(target), source), target)
      }
      if (later.length === left.length) throw damaged()
      left = later
    }
  }
}

async function unzip(archive: string, out: Output): Promise<void> {
  const zip = await open(archive, 'r')
  try {
    const { size } = await zip.stat()
    const read = async (at: number, length: number): Promise<Buffer> => {
      if (at < 0 || length < 0 || at + length > size) throw damaged()
      const b = Buffer.alloc(length)
      for (let done = 0; done < length;) {
        const { bytesRead } = await zip.read(b, done, length - done, at + done)
        if (!bytesRead) throw damaged()
        done += bytesRead
      }
      return b
    }
    const tail = await read(Math.max(0, size - 65_557), Math.min(size, 65_557))
    const end = tail.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'))
    if (end < 0 || end + 22 > tail.length) throw damaged()
    const count = tail.readUInt16LE(end + 10)
    const length = tail.readUInt32LE(end + 12)
    const start = tail.readUInt32LE(end + 16)
    if (count === 0xffff || start === 0xffffffff || length > LIMIT.list) throw new UnpackError('This archive is larger than the app can unpack.')
    const index = await read(start, length)

    const entries: { name: string; packed: number; bytes: number; crc: number; method: number; at: number; mode: number }[] = []
    for (let i = 0, at = 0; i < count; i++) {
      if (at + 46 > index.length || index.readUInt32LE(at) !== 0x02014b50) throw damaged()
      const [nameLength, extra, comment] = [index.readUInt16LE(at + 28), index.readUInt16LE(at + 30), index.readUInt16LE(at + 32)]
      const name = index.subarray(at + 46, at + 46 + nameLength).toString('utf8')
      if (index.readUInt16LE(at + 8) & 1) throw unsafe(name)
      // The upper half holds the Unix mode only when the archive was made on Unix or a Mac.
      const mode = [3, 19].includes(index.readUInt8(at + 5)) ? index.readUInt16LE(at + 40) : 0
      if (![0, 0o100000, 0o040000].includes(mode & 0o170000)) throw unsafe(name)
      entries.push({ name, packed: index.readUInt32LE(at + 20), bytes: index.readUInt32LE(at + 24), crc: index.readUInt32LE(at + 16), method: index.readUInt16LE(at + 10), at: index.readUInt32LE(at + 42), mode })
      at += 46 + nameLength + extra + comment
    }
    const first = entries[0]?.name.replaceAll('\\', '/').split('/')[0]
    if (first && entries.every((e) => e.name.replaceAll('\\', '/').startsWith(`${first}/`))) out.startsWith(`${first}/`)

    for (const e of entries) {
      if (/[/\\]$/.test(e.name)) { await out.directory(e.name); continue }
      if (e.method !== 0 && e.method !== 8) throw new UnpackError('This archive is packed in a way the app does not know.')
      const local = await read(e.at, 30)
      if (local.readUInt32LE(0) !== 0x04034b50) throw damaged()
      const from = e.at + 30 + local.readUInt16LE(26) + local.readUInt16LE(28)
      if (from + e.packed > size) throw damaged()
      const file = await out.file(e.name, e.bytes, (e.mode & 0o111) !== 0)
      try {
        const packed = e.packed ? createReadStream(archive, { start: from, end: from + e.packed - 1 }) : Readable.from([])
        let done = 0
        let crc = 0
        for await (const chunk of streamed(packed, e.method === 8 ? createInflateRaw() : null)) {
          out.signal?.throwIfAborted()
          done += chunk.length
          if (done > e.bytes) throw damaged()
          crc = crc32(chunk, crc)
          await file.writeFile(chunk)
        }
        if (done !== e.bytes || crc !== e.crc) throw damaged()
      } finally { await file.close() }
    }
  } finally { await zip.close() }
}

/** Reads a stream through an optional unpacker. Errors of both ends come out as "damaged". */
async function* streamed(source: Readable, through: NodeJS.ReadWriteStream & Readable | null): AsyncGenerator<Buffer> {
  try {
    if (through) source.on('error', (e) => through.destroy(e)).pipe(through)
    for await (const chunk of through ?? source) yield chunk as Buffer
  } catch (e) {
    if (e instanceof Error && 'code' in e && String(e.code).startsWith('Z_')) throw damaged()
    throw e
  } finally { source.destroy(); through?.destroy() }
}

async function untar(archive: string, out: Output): Promise<void> {
  const stream = streamed(createReadStream(archive), createGunzip())
  let rest: Buffer = Buffer.alloc(0)
  /** Hands over the next bytes piece by piece. */
  async function* take(length: number): AsyncGenerator<Buffer> {
    while (length > 0) {
      out.signal?.throwIfAborted()
      if (!rest.length) {
        const next = await stream.next()
        if (next.done) throw damaged()
        rest = next.value
        continue
      }
      const piece = rest.subarray(0, length)
      rest = rest.subarray(piece.length)
      length -= piece.length
      yield piece
    }
  }
  const whole = async (length: number): Promise<Buffer> => { const all: Buffer[] = []; for await (const b of take(length)) all.push(b); return Buffer.concat(all) }
  const text = (b: Buffer): string => { const end = b.indexOf(0); return b.subarray(0, end < 0 ? b.length : end).toString('utf8') }
  const number = (b: Buffer): number => {
    if (b[0]! & 0x80) { const n = b.subarray(1).reduce((a, x) => a * 256 + x, b[0]! & 0x7f); if (!Number.isSafeInteger(n)) throw damaged(); return n }
    const s = text(b).trim()
    if (!/^[0-7]*$/.test(s)) throw damaged()
    return s ? parseInt(s, 8) : 0
  }

  try {
    let longName: string | null = null
    let longLink: string | null = null
    let longSize: number | null = null
    let first = true
    for (;;) {
      const h = await whole(512)
      if (h.every((b) => b === 0)) return
      const sum = h.reduce((a, b, i) => a + (i >= 148 && i < 156 ? 32 : b), 0)
      if (sum !== number(h.subarray(148, 156))) throw damaged()
      const type = String.fromCharCode(h[156] || 48)
      const ownSize = number(h.subarray(124, 136))
      const padding = (n: number) => (512 - (n % 512)) % 512
      if ('LKxg'.includes(type)) {
        if (ownSize > 1024 ** 2) throw damaged()
        out.metadata(ownSize)
        const body = await whole(ownSize)
        await whole(padding(ownSize))
        if (type === 'L') longName = text(body)
        else if (type === 'K') longLink = text(body)
        else if (type === 'x') {
          for (let at = 0; at < body.length;) {
            const space = body.indexOf(32, at)
            const length = Number(body.subarray(at, space).toString('latin1'))
            if (space < 0 || !Number.isInteger(length) || length < 5 || at + length > body.length) throw damaged()
            const [, key, value] = /^([^=]+)=(.*)\n$/s.exec(body.subarray(space + 1, at + length).toString('utf8')) ?? []
            if (key === 'path') longName = value!
            else if (key === 'linkpath') longLink = value!
            else if (key === 'size') longSize = Number(value)
            at += length
          }
        }
        continue
      }
      const prefix = h.subarray(257, 262).toString('latin1') === 'ustar' && h[262] === 0 ? text(h.subarray(345, 500)) : ''
      const name = longName ?? (prefix ? `${prefix}/` : '') + text(h.subarray(0, 100))
      const link = longLink ?? text(h.subarray(157, 257))
      const size = longSize ?? ownSize
      longName = longLink = longSize = null
      if (first) { out.startsWith(name); first = false }

      if (type === '5') await out.directory(name)
      else if (type === '1' || type === '2') out.link(name, link, type === '1')
      else if (type === '0' || type === '7') {
        const file = await out.file(name, size, (number(h.subarray(100, 108)) & 0o111) !== 0)
        try { for await (const piece of take(size)) { out.signal?.throwIfAborted(); await file.writeFile(piece) } } finally { await file.close() }
        await whole(padding(size))
      } else throw unsafe(name)
    }
  } finally { await stream.return(undefined) }
}
