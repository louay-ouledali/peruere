import { inflateRawSync } from 'node:zlib'
import { Unfit } from './kinds.ts'

const MOST = { entries: 10_000, one: 150e6, all: 400e6 }
const broken = (): Unfit => new Unfit('This file is damaged, so get it again or save it anew in its program.')
/** Things in a document that can run or bring in something that does. */
const RUNS = /vbaproject|vbadata|activex|\.(bin|exe|dll|js|vbs|ps1|bat|cmd|scr|lnk|hta|jar)$/i
/** Printers and thumbnails of Office write such parts too, and they can't run. */
const HARMLESS = /printersettings\d*\.bin$/i

/**
 * Looks into a Word, Excel or PowerPoint file without unpacking it to the disk. Only what is asked for is unpacked, and never more than the limits:
 * the size a file states about itself can be a lie, so the unpacking itself stops there.
 */
export class Zip {
  #data: Buffer
  #at = new Map<string, { method: number; packed: number; size: number; start: number; link: boolean }>()
  #used = 0
  /** `plain`: no document, so nobody opens it with Office. Only its texts are read. */
  constructor(data: Buffer, plain = false) {
    this.#data = data
    const from = Math.max(0, data.length - 66_000)
    const end = data.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]))
    if (end < from || end + 22 > data.length) throw broken()
    const count = data.readUInt16LE(end + 10)
    let at = data.readUInt32LE(end + 16)
    if (count > MOST.entries || at === 0xffffffff) throw new Unfit('This file holds far more parts than a document needs.')
    for (let i = 0; i < count; i++) {
      if (at + 46 > data.length || data.readUInt32LE(at) !== 0x02014b50) throw broken()
      const nameLength = data.readUInt16LE(at + 28), name = data.toString('utf8', at + 46, at + 46 + nameLength).replaceAll('\\', '/').replace(/^\/+/, '')
      if (data.readUInt16LE(at + 8) & 1) throw new Unfit('This file is locked with a password. Save it without one first.')
      if (this.#at.has(name)) throw broken()
      this.#at.set(name, { method: data.readUInt16LE(at + 10), packed: data.readUInt32LE(at + 20), size: data.readUInt32LE(at + 24), start: data.readUInt32LE(at + 42), link: ((data.readUInt32LE(at + 38) >>> 16) & 0o170000) === 0o120000 })
      at += 46 + nameLength + data.readUInt16LE(at + 30) + data.readUInt16LE(at + 32)
    }
    if (!plain && this.names().some((n) => RUNS.test(n) && !HARMLESS.test(n))) throw new Unfit('This document holds a macro or another small program. Save it without them first.')
  }
  names(): string[] { return [...this.#at.keys()] }
  /** Parts that say of themselves that they only point somewhere else. */
  links(): string[] { return [...this.#at].filter(([, e]) => e.link).map(([n]) => n) }
  has(name: string): boolean { return this.#at.has(name) }
  get(name: string): Buffer | null {
    const e = this.#at.get(name), d = this.#data
    if (!e) return null
    if (e.start + 30 > d.length || d.readUInt32LE(e.start) !== 0x04034b50) throw broken()
    const from = e.start + 30 + d.readUInt16LE(e.start + 26) + d.readUInt16LE(e.start + 28), packed = d.subarray(from, from + e.packed)
    if (packed.length !== e.packed) throw broken()
    const room = Math.min(MOST.one, MOST.all - this.#used)
    let out: Buffer
    if (e.method === 0) out = packed
    else if (e.method === 8) {
      try { out = inflateRawSync(packed, { maxOutputLength: Math.max(1, room) }) } catch (x) { throw (x as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? new Unfit('This file unpacks to far more than a document needs, so the app stopped.') : broken() }
    } else throw broken()
    this.#used += out.length
    if (this.#used > MOST.all) throw new Unfit('This file unpacks to far more than a document needs, so the app stopped.')
    return out
  }
  text(name: string): string | null { const b = this.get(name); return b && (b[0] === 0xff && b[1] === 0xfe ? b.toString('utf16le') : b.toString('utf8')) }
}
