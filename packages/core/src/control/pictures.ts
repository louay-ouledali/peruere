import { randomUUID } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { ensure } from '../util/paths.ts'
import type { Picture } from './types.ts'

const ENDINGS = { 'image/png': 'png', 'image/jpeg': 'jpg' } as const
/** Pictures of pages and windows that a model looked at. They stay on this computer, next to the sessions. */
export class Pictures {
  #folder: string
  constructor(folder: string) { this.#folder = folder }
  keep(p: Picture): string { const id = randomUUID(); writeFileSync(path.join(ensure(this.#folder), `${id}.${ENDINGS[p.type]}`), p.data, { mode: 0o600 }); return id }
  get(id: string): Picture | null {
    if (!/^[0-9a-f-]{36}$/.test(id)) return null
    for (const [type, ending] of Object.entries(ENDINGS)) try { return { type: type as Picture['type'], data: readFileSync(path.join(this.#folder, `${id}.${ending}`)) } } catch { /* the other kind, or gone */ }
    return null
  }
  /** The same picture for another session, so each can go with its own. */
  copy(id: string): string | undefined { const p = this.get(id); return p ? this.keep(p) : undefined }
  remove(ids: string[]): void { for (const id of ids) if (/^[0-9a-f-]{36}$/.test(id)) for (const ending of Object.values(ENDINGS)) rmSync(path.join(this.#folder, `${id}.${ending}`), { force: true }) }
}
