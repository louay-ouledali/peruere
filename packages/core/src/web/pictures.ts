import { createHash } from 'node:crypto'
import type { WebPicture } from '@app/shared'
import { FRESH, type Keep } from './keep.ts'
import type { Net } from './net.ts'
import { siteOf } from './page.ts'
import type { Shot } from './services.ts'

const MOST = 3 * 2 ** 20
/** What it really is and how large, read from its first bytes. A drawing (SVG) can hold programs, so it is not taken. */
export function look(b: Buffer): { type: string; width: number; height: number } | null {
  const is = (at: number, s: string): boolean => b.toString('latin1', at, at + s.length) === s
  const fits = (type: string, width: number, height: number): { type: string; width: number; height: number } | null => (width > 0 && height > 0 && width <= 16_384 && height <= 16_384 && width * height <= 60e6 ? { type, width, height } : null)
  if (b.length < 32) return null
  if (is(0, '\x89PNG\r\n\x1a\n') && is(12, 'IHDR')) return fits('image/png', b.readUInt32BE(16), b.readUInt32BE(20))
  if (is(0, 'GIF87a') || is(0, 'GIF89a')) return fits('image/gif', b.readUInt16LE(6), b.readUInt16LE(8))
  if (is(0, 'RIFF') && is(8, 'WEBP')) {
    if (is(12, 'VP8X')) return fits('image/webp', b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1)
    if (is(12, 'VP8L')) { const n = b.readUInt32LE(21); return fits('image/webp', (n & 0x3fff) + 1, ((n >>> 14) & 0x3fff) + 1) }
    return is(12, 'VP8 ') ? fits('image/webp', b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff) : null
  }
  if (is(4, 'ftyp') && (is(8, 'avif') || is(8, 'mif1'))) { const at = b.subarray(0, 4_096).indexOf('ispe'); return at > 0 && at + 16 <= b.length ? fits('image/avif', b.readUInt32BE(at + 8), b.readUInt32BE(at + 12)) : null }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length;) {
      if (b[i] !== 0xff) return null
      const m = b[i + 1]!
      if (m === 0xff) { i++; continue }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return fits('image/jpeg', b.readUInt16BE(i + 7), b.readUInt16BE(i + 5))
      if (m === 0xda || m === 0xd9) return null
      i += m === 0x01 || (m >= 0xd0 && m <= 0xd8) ? 2 : 2 + b.readUInt16BE(i + 2)
    }
  }
  return null
}

/** Pictures come through here and never straight from the web into the window. */
export class WebPictures {
  #net: Net
  #keep: Keep
  #coming = new Map<string, Promise<{ type: string; width: number; height: number } | null>>()
  constructor(net: Net, keep: Keep) { this.#net = net; this.#keep = keep }

  /** The same picture always has the same id, so it is fetched once. */
  static id(address: string): string { const h = createHash('sha256').update(address).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}` }

  /**
   * Begins to fetch it and waits a little. What takes longer goes on by itself, and the window gets it when it asks. null: it is no picture, or too small to be one worth showing.
   */
  async take(shot: Shot, wait: number, opened: (site: string) => void): Promise<WebPicture | null> {
    const id = WebPictures.id(shot.address), had = this.#keep.get('picture', id)
    const about = { id, page: shot.page, site: siteOf(shot.page), ...(shot.title ? { title: shot.title } : {}), ...(shot.by ? { by: shot.by } : {}), ...(shot.licence ? { licence: shot.licence } : {}) }
    const seen = had ? look(had.data) : await soon(this.#fetch(id, shot.address, opened), wait)
    if (seen === null) return null
    const { width = shot.width, height = shot.height } = seen ?? {}
    return { ...about, ...(width && height ? { width, height } : {}) }
  }
  #fetch(id: string, address: string, opened: (site: string) => void): Promise<{ type: string; width: number; height: number } | null> {
    const now = this.#coming.get(id)
    if (now) return now
    // Not tied to the answer: a stop may come after the card is there.
    const work = (async () => {
      opened(siteOf(address))
      const got = await this.#net.get(address, { most: MOST, whole: true, ms: 8_000, accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.1' })
      const seen = got.status === 200 ? look(got.data) : null
      // Counting pixels and little signs are no pictures.
      if (!seen || seen.width < 100 || seen.height < 80) return null
      this.#keep.put('picture', id, seen.type, got.data, FRESH.picture)
      return seen
    })().catch(() => null).finally(() => { this.#coming.delete(id) })
    this.#coming.set(id, work)
    return work
  }
  async get(id: string): Promise<{ type: string; data: Buffer } | null> { await this.#coming.get(id); return this.#keep.get('picture', id) }
}
/** The value, or undefined when it isn't there in time. */
export function soon<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: NodeJS.Timeout
  return Promise.race([work, new Promise<undefined>((r) => { timer = setTimeout(() => r(undefined), Math.max(0, ms)) })]).finally(() => clearTimeout(timer))
}
