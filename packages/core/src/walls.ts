import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { WALL_LIMITS, type WallPicture } from '@app/shared'

const KINDS = [
  { ending: 'webp', type: 'image/webp', is: (b: Buffer) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP' },
  { ending: 'jpg', type: 'image/jpeg', is: (b: Buffer) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ending: 'png', type: 'image/png', is: (b: Buffer) => b.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n' },
] as const
const NAME = /^([0-9a-f]{32})\.(webp|jpg|png)$/

/** The user's own pictures for the background of chats. The same picture is kept once. */
export class Walls {
  #folder: string
  constructor(folder: string) { this.#folder = folder }
  #files(): { id: string; file: string; at: number }[] {
    let names: string[] = []
    try { names = readdirSync(this.#folder) } catch { return [] }
    return names.flatMap((n) => { const id = NAME.exec(n)?.[1]; if (!id) return []; try { return [{ id, file: join(this.#folder, n), at: statSync(join(this.#folder, n)).mtimeMs }] } catch { return [] } }).sort((a, b) => b.at - a.at)
  }
  list(): WallPicture[] { return this.#files().map(({ id, at }) => ({ id, at: new Date(at).toISOString() })) }
  read(id: string): { type: string; data: string } {
    const f = this.#files().find((x) => x.id === id)
    if (!f) throw new Error('This picture is gone.')
    return { type: KINDS.find((k) => f.file.endsWith(k.ending))!.type, data: readFileSync(f.file).toString('base64') }
  }
  /** `used` are the ones that stand behind a chat now. They stay when room is made. */
  add(data: string, used: Set<string>): WallPicture {
    const bytes = Buffer.from(data, 'base64')
    if (bytes.length > WALL_LIMITS.bytes) throw new Error('This picture is too large.')
    const kind = KINDS.find((k) => k.is(bytes))
    if (!kind) throw new Error('This is not a picture that can be shown here.')
    const id = createHash('sha256').update(bytes).digest('hex').slice(0, 32), there = this.#files().find((f) => f.id === id), now = new Date()
    mkdirSync(this.#folder, { recursive: true, mode: 0o700 })
    if (there) utimesSync(there.file, now, now); else writeFileSync(join(this.#folder, `${id}.${kind.ending}`), bytes, { mode: 0o600 })
    for (const old of this.#files().slice(WALL_LIMITS.pictures)) if (!used.has(old.id) && old.id !== id) rmSync(old.file, { force: true })
    return { id, at: now.toISOString() }
  }
  remove(id: string): WallPicture[] {
    for (const f of this.#files()) if (f.id === id) rmSync(f.file, { force: true })
    return this.list()
  }
}
