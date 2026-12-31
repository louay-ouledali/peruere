import { create } from 'zustand'
import { FILE_LIMITS, type ChatFile } from '@app/shared'
import { client } from './client.ts'
import { wrong } from './format.ts'
import { notify, useApp } from './store.ts'

/** A file that was added to a message and not sent yet. */
export interface Draft { key: string; name: string; bytes: number; /** From 0 to 1. */ sent: number; file?: ChatFile; thumb?: string; problem?: string; stop: AbortController }
export const useDrafts = create<Record<string, Draft[]>>(() => ({}))
const NONE: Draft[] = []
export const useDraftsOf = (sessionId: string | undefined): Draft[] => useDrafts((s) => (sessionId && s[sessionId]) || NONE)
const change = (id: string, how: (all: Draft[]) => Draft[]): void => useDrafts.setState((s) => ({ [id]: how(s[id] ?? []) }))

export const fileSize = (n: number): string => (n < 1_000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1_000)} KB` : `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`)
export const isShown = (f: ChatFile): boolean => f.kind === 'picture' || f.type === 'image/svg+xml'

const MB = Math.round(FILE_LIMITS.bytes / 2 ** 20)
export function attach(sessionId: string, files: File[]): void {
  const room = FILE_LIMITS.perMessage - (useDrafts.getState()[sessionId]?.length ?? 0)
  if (files.length > room) notify(`A message can hold ${FILE_LIMITS.perMessage} files at most.`)
  for (const f of files.slice(0, room)) {
    const d: Draft = { key: crypto.randomUUID(), name: f.name || 'Picture', bytes: f.size, sent: 0, stop: new AbortController() }
    change(sessionId, (all) => [...all, d])
    const tell = (more: Partial<Draft>): void => change(sessionId, (all) => all.map((x) => (x.key === d.key ? { ...x, ...more } : x)))
    line = line.then(() => upload(sessionId, f, tell, d.stop.signal)).then((file) => {
      if (d.stop.signal.aborted) return void client.ask('files.drop', { id: file.id }).catch(() => {})
      // The same file twice is one file.
      if (useDrafts.getState()[sessionId]?.some((x) => x.file?.id === file.id)) return change(sessionId, (all) => all.filter((x) => x.key !== d.key))
      tell({ file, sent: 1 })
    }).catch((e: unknown) => tell({ problem: wrong(e) }))
  }
}
/** One file after the other, so a phone doesn't hold ten of them in memory. */
let line: Promise<unknown> = Promise.resolve()

export function detach(sessionId: string, key: string): void {
  const d = useDrafts.getState()[sessionId]?.find((x) => x.key === key)
  d?.stop.abort()
  if (d?.file) void client.ask('files.drop', { id: d.file.id }).catch(() => {})
  change(sessionId, (all) => all.filter((x) => x.key !== key))
}
/** Files of a message that comes back into the message box. They are on the computer already. */
export function putBack(sessionId: string, files: ChatFile[]): void {
  if (files.length) change(sessionId, (all) => [...files.filter((f) => !all.some((d) => d.file?.id === f.id)).map((f): Draft => ({ key: crypto.randomUUID(), name: f.name, bytes: f.bytes, sent: 1, file: f, stop: new AbortController() })), ...all])
  // What it looks like comes a moment later.
  for (const f of files) if (isShown(f)) void pictureOf(f).then((thumb) => change(sessionId, (all) => all.map((d) => (d.file?.id === f.id && !d.thumb ? { ...d, thumb } : d))), () => {})
}
export function takeOut(sessionId: string, ids: string[]): void { if (ids.length) change(sessionId, (all) => all.filter((d) => !d.file || !ids.includes(d.file.id))) }
/** Takes the files out for a message. `put` brings them back when it couldn't be sent. */
export function take(sessionId: string): { ids: string[]; files: ChatFile[]; put: () => void } {
  const all = useDrafts.getState()[sessionId] ?? []
  change(sessionId, () => [])
  const files = all.flatMap((d) => d.file ?? [])
  return { files, ids: files.map((f) => f.id), put: () => change(sessionId, (now) => [...all, ...now]) }
}

export async function upload(sessionId: string, f: File, tell: (d: Partial<Draft>) => void, signal: AbortSignal): Promise<ChatFile> {
  signal.throwIfAborted()
  if (f.size > FILE_LIMITS.bytes) throw new Error(`This file is too large. ${MB} MB is the most.`)
  const data = await f.arrayBuffer().catch(() => { throw new Error('This can’t be read. A folder can’t be sent.') })
  const small = await smaller(f).catch(() => null)
  if (small) tell({ thumb: small.thumb })
  const file = await push(sessionId, f.name || 'Picture', data, (sent) => tell({ sent: sent * 0.98 }), signal)
  return small && file.kind === 'picture' && file.note ? push(sessionId, 'small.jpg', small.data, () => {}, signal, file.id) : file
}

/** Sends the pieces. After a break it asks how much is there and goes on from that place. */
async function push(sessionId: string, name: string, data: ArrayBuffer, tell: (sent: number) => void, signal: AbortSignal, smallOf?: string): Promise<ChatFile> {
  const sha256 = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((b) => b.toString(16).padStart(2, '0')).join('')
  for (;;) {
    try {
      const begun = await client.ask('files.begin', { sessionId, name: name.slice(-300), bytes: data.byteLength, sha256, ...(smallOf ? { smallOf } : {}) })
      if (begun.file) return begun.file
      for (let at = begun.have; at < data.byteLength;) {
        if (signal.aborted) { void client.ask('files.drop', { id: begun.id }).catch(() => {}); signal.throwIfAborted() }
        at = (await client.ask('files.piece', { id: begun.id, at, data: await base64(data.slice(at, at + FILE_LIMITS.piece)) })).have
        tell(at / data.byteLength)
      }
      return await client.ask('files.end', { id: begun.id })
    } catch (e) {
      // A cut line comes back by itself. Everything else is an answer.
      if (signal.aborted || useApp.getState().connected) throw e
      await back(signal)
    }
  }
}
const back = (signal: AbortSignal): Promise<void> => new Promise((ok, no) => {
  const end = (run: () => void) => (): void => { off(); clearTimeout(late); signal.removeEventListener('abort', stop); run() }
  const stop = end(() => no(new Error('Stopped.'))), good = end(ok)
  const off = useApp.subscribe((s) => { if (s.connected) good() }), late = setTimeout(end(() => no(new Error('Your computer was away for too long. Add the file again.'))), 10 * 60_000)
  signal.addEventListener('abort', stop)
})
const base64 = (b: ArrayBuffer): Promise<string> => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => no(new Error('This file can’t be read.')); r.readAsDataURL(new Blob([b])) })

/** The copy for models: at most 1,280 dots, turned the right way, and without the place where the photo was taken. */
async function smaller(f: File): Promise<{ data: ArrayBuffer; thumb: string } | null> {
  if (!/^image\//.test(f.type) && !/\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(f.name)) return null
  const p = await createImageBitmap(f)
  const draw = (most: number): HTMLCanvasElement => {
    const k = Math.min(1, most / Math.max(p.width, p.height)), c = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(p.width * k)), height: Math.max(1, Math.round(p.height * k)) }), g = c.getContext('2d')!
    // What is clear in a picture would turn black in a JPEG.
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(p, 0, 0, c.width, c.height)
    return c
  }
  try {
    const blob = await new Promise<Blob | null>((r) => draw(FILE_LIMITS.longestSide).toBlob(r, 'image/jpeg', 0.88))
    return blob && { data: await blob.arrayBuffer(), thumb: draw(160).toDataURL('image/jpeg', 0.8) }
  } finally { p.close() }
}

/** The whole content of a file, or of its small copy. */
export async function content(id: string, small = false): Promise<Uint8Array<ArrayBuffer>> {
  let all: Uint8Array<ArrayBuffer> | null = null, at = 0
  do {
    const { data, bytes } = await client.ask('files.read', { id, at, ...(small ? { small: true as const } : {}) }), piece = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
    all ??= new Uint8Array(bytes)
    if (!piece.length || at + piece.length > all.length) break
    all.set(piece, at); at += piece.length
  } while (at < all.length)
  if (at < all.length) throw new Error('This file can’t be read completely.')
  return all
}
const pictures = new Map<string, Promise<string>>()
/** A picture as an address for the page. The last ones are kept, so scrolling doesn't load them again. */
export function pictureOf(f: ChatFile, whole = false): Promise<string> {
  const key = `${f.id}${whole ? ' whole' : ''}`
  let p = pictures.get(key)
  if (!p) {
    p = content(f.id, !whole).then(async (b) => `data:${f.type === 'image/svg+xml' ? f.type : typeOf(b)};base64,${await base64(b.buffer)}`)
    p.catch(() => pictures.delete(key))
    if (pictures.size >= 40) pictures.delete(pictures.keys().next().value!)
    pictures.set(key, p)
  }
  return p
}
const typeOf = (b: Uint8Array): string => (b[0] === 0xff ? 'image/jpeg' : b[0] === 0x89 ? 'image/png' : b[0] === 0x47 ? 'image/gif' : b[0] === 0x42 ? 'image/bmp' : b[0] === 0x52 ? 'image/webp' : 'image/avif')
