import type { Session } from '@app/shared'

/** A file that waits in the phone's vault. */
export interface Boxed { id: string; name: string; type: string; bytes: number; at: number }
export type LineState = 'off' | 'trying' | 'open' | 'gone' | 'foreign'
export interface Hello { paired: boolean; computer?: string; state: LineState; ring: boolean; lock: number; device: string; version: string; shared?: Shared; session?: string }
export interface Shared { files?: Boxed[]; text?: string; problem?: string }

/** What the page may ask the phone for. One name, one input, one output. The other side is Bridge.kt. */
interface Asks {
  hello: { in: object; out: Hello }
  owner: { in: { method: string; text: string }; out: string }
  sign: { in: { yes: string; number: string }; out: string }
  keep: { in: { name: string; value: string | null }; out: null }
  kept: { in: { name: string }; out: string | null }
  pick: { in: { what: 'camera' | 'gallery' | 'files' }; out: Boxed[] }
  unbox: { in: { file: string }; out: null }
  sweep: { in: { keep: string[] }; out: null }
  out: { in: { name: string; type: string; bytes: number }; out: string }
  piece: { in: { out: string; data: string }; out: null }
  hand: { in: { out: string; to: 'save' | 'share' | 'open' }; out: boolean }
  scan: { in: object; out: { moved: true } | Found | null }
  pair: { in: Found & { name: string }; out: boolean }
  near: { in: object; out: boolean }
  forget: { in: object; out: null }
  ring: { in: { on: boolean }; out: boolean }
  lock: { in: { minutes: number }; out: number }
  /** The screen stays on while somebody talks. */
  awake: { in: { on: boolean }; out: null }
  system: { in: { page: 'battery' | 'lock' | 'app' }; out: null }
}
export interface Found { host: string; port: number; pin: string; code: string }
interface Says { state: { state: LineState }; frame: { text: string }; back: object; number: { number: string }; shared: Shared; go: { session: string } }

interface Port { postMessage(text: string): void; onmessage: ((e: { data: string }) => void) | null }
declare global { interface Window { phone: Port } }

const open = new Map<number, { ok(v: unknown): void; no(e: Error): void }>()
const ears = new Map<string, Set<(d: never) => void>>()
let next = 1
window.phone.onmessage = ({ data }) => {
  const m = JSON.parse(data) as { say?: string; id?: number; ok?: boolean; result?: unknown; error?: string }
  if (m.say) { for (const e of ears.get(m.say) ?? []) e(m as never); return }
  const w = open.get(m.id!)
  open.delete(m.id!)
  if (m.ok) w?.ok(m.result); else w?.no(new Error(m.error))
}
export const native = {
  ask: <K extends keyof Asks>(what: K, more: Asks[K]['in'] = {} as Asks[K]['in']): Promise<Asks[K]['out']> => new Promise((ok, no) => { const id = next++; open.set(id, { ok: ok as (v: unknown) => void, no }); window.phone.postMessage(JSON.stringify({ ...more, id, do: what })) }),
  /** Said without waiting for an answer. */
  tell: (what: 'send' | 'renew' | 'back' | 'language', more: object = {}): void => window.phone.postMessage(JSON.stringify({ ...more, id: 0, do: what })),
  on: <K extends keyof Says>(what: K, run: (d: Says[K]) => void): void => { const s = ears.get(what) ?? new Set(); ears.set(what, s); s.add(run as (d: never) => void) },
}
/** Something the page keeps in the vault. What can't be read counts as nothing. */
export async function kept<T>(name: string): Promise<T | null> { try { const t = await native.ask('kept', { name }); return t === null ? null : JSON.parse(t) as T } catch { return null } }
export const keep = (name: string, value: unknown): void => void native.ask('keep', { name, value: value === null ? null : JSON.stringify(value) }).catch(() => {})
/** A waiting file, as the page can send it. */
export async function fileOf(b: Boxed): Promise<File> { const r = await fetch(`/box/${b.id}`); if (!r.ok) throw new Error('This file is no longer on the phone. Add it again.'); return new File([await r.blob()], b.name, { type: b.type }) }
/** A chat that was begun while the computer was away. It gets its real number when it arrives there. */
export const isNew = (id: string): boolean => id.startsWith('new-')
export type { Session }
