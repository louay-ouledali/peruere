import { create } from 'zustand'
import type { ChatFile, Half, Message, Offer, Session, WaitingMessage } from '@app/shared'
import { client, type Carrier } from '@desk/lib/client.ts'
import { attach, content, upload } from '@desk/lib/files.ts'
import { wrong } from '@desk/lib/format.ts'
import { tongue } from '@desk/lib/lang.ts'
import { attempt, listen, load, notify, useApp, ways } from '@desk/lib/store.ts'
import { hands } from '@desk/ui/Files.tsx'
import { fileOf, isNew, keep, kept, native, type Boxed, type Hello, type LineState, type Shared } from './native.ts'
import { nav } from './nav.ts'

/** Written on this phone and not yet at the computer. Files that are there already are named, the others wait in the vault. */
interface Unsent { id: string; sessionId: string; text: string; files: Pick<ChatFile, 'id' | 'name'>[]; boxes: Boxed[]; /** For a chat with two models: this one shall answer. */ to?: Half; problem?: string }
interface Pocket {
  begun: boolean; hello: Hello | null; line: LineState
  unsent: Unsent[]; waiting: WaitingMessage[]; offers: Offer[]
  /** Files for the next message of a chat that can't go to the computer yet. */
  boxes: Record<string, Boxed[]>; words: Record<string, string>
  /** What another app shared. The user picks the chat for it. */
  shared: Shared | null
  /** Chats of which this phone has a copy to read. */
  copies: Record<string, string>
}
export const usePocket = create<Pocket>(() => ({ begun: false, hello: null, line: 'trying', unsent: [], waiting: [], offers: [], boxes: {}, words: {}, shared: null, copies: {} }))
const set = usePocket.setState, get = usePocket.getState
const COPIES = 15

// The line. The phone's own side opens it, shows who it is and brings it back. The page only hears whether it is open.
let on: Parameters<Carrier>[0] | null = null, ready: (() => void) | null = null
const carrier: Carrier = (o) => new Promise((ok) => {
  ready = () => { ready = null; on = o; ok({ send: (text) => native.tell('send', { text }), close: () => native.tell('renew') }) }
  if (get().line === 'open') ready()
})
function line(state: LineState): void {
  set({ line: state })
  if (state === 'open') return ready?.()
  const was = on
  on = null
  was?.closed()
  if (state === 'gone') void forgotten()
}

const change = (how: (all: Unsent[]) => Unsent[]): void => { set((s) => ({ unsent: how(s.unsent) })); keep('unsent', get().unsent) }
const newId = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
export function send(sessionId: string, text: string, files: ChatFile[] = [], half: { to?: Half } = {}): void {
  const boxes = get().boxes[sessionId] ?? []
  setBoxes(sessionId, [])
  change((all) => [...all, { id: newId(), sessionId, text, files: files.map(({ id, name }) => ({ id, name })), boxes, ...half }])
  void deliver()
}
export function drop(m: Unsent): void { change((all) => all.filter((x) => x.id !== m.id)); for (const b of m.boxes) void native.ask('unbox', { file: b.id }).catch(() => {}) }
export function retry(id: string): void { change((all) => all.map(({ problem, ...m }) => (m.id === id || !problem ? m : { ...m, problem }))); void deliver() }
export function write(sessionId: string, text: string): void { set((s) => ({ words: { ...s.words, [sessionId]: text } })); clearTimeout(wordsLater); wordsLater = setTimeout(() => keep('words', get().words), 600) }
let wordsLater: ReturnType<typeof setTimeout> | undefined
function setBoxes(sessionId: string, all: Boxed[]): void { set((s) => ({ boxes: { ...s.boxes, [sessionId]: all } })); keep('boxes', get().boxes) }
export function unbox(sessionId: string, id: string): void { setBoxes(sessionId, (get().boxes[sessionId] ?? []).filter((b) => b.id !== id)); void native.ask('unbox', { file: id }).catch(() => {}) }

/** Files for a message. With the computer there they go at once, otherwise they wait in the vault. */
export async function add(sessionId: string, all: Boxed[]): Promise<void> {
  if (!all.length) return
  if (!useApp.getState().connected || isNew(sessionId)) return setBoxes(sessionId, [...(get().boxes[sessionId] ?? []), ...all].slice(0, 10))
  for (const b of all) await attempt(async () => { attach(sessionId, [await fileOf(b)]); await native.ask('unbox', { file: b.id }) })
}

let delivering = false
/** One after the other. A message leaves this list only when the computer said that it has it. */
async function deliver(): Promise<void> {
  if (delivering) return
  delivering = true
  try {
    for (let m; useApp.getState().connected && (m = get().unsent.find((x) => !x.problem));) {
      const { id } = m
      try {
        if (isNew(m.sessionId)) await arrive(m.sessionId)
        else if (m.boxes.length) {
          const b = m.boxes[0]!, f = await upload(m.sessionId, await fileOf(b), () => {}, new AbortController().signal)
          change((all) => all.map((x) => (x.id === id ? { ...x, files: [...x.files.filter((y) => y.id !== f.id), { id: f.id, name: f.name }], boxes: x.boxes.slice(1) } : x)))
          void native.ask('unbox', { file: b.id }).catch(() => {})
        } else { await client.ask('pocket.send', { id, sessionId: m.sessionId, text: m.text, ...(m.files.length ? { files: m.files.map((f) => f.id) } : {}), ...(m.to ? { to: m.to } : {}) }); change((all) => all.filter((x) => x.id !== id)) }
      } catch (e) {
        if (!useApp.getState().connected) return
        change((all) => all.map((x) => (x.id === id ? { ...x, problem: wrong(e) } : x)))
      }
    }
  } finally { delivering = false }
}
/** A chat that was begun here becomes a real one. Everything that belongs to it moves along. */
async function arrive(was: string): Promise<void> {
  const { id } = await client.ask('pocket.new', { from: null })
  const move = <T>(all: Record<string, T>): Record<string, T> => Object.fromEntries(Object.entries(all).map(([k, v]) => [k === was ? id : k, v]))
  change((all) => all.map((m) => (m.sessionId === was ? { ...m, sessionId: id } : m)))
  set((s) => ({ boxes: move(s.boxes), words: move(s.words) })); keep('boxes', get().boxes); keep('words', get().words)
  if (useApp.getState().open === was) await openChat(id)
}

export async function openChat(id: string): Promise<void> {
  useApp.setState({ open: id }); nav.chat()
  if (isNew(id)) return
  if (!useApp.getState().messages[id]) { const m = await kept<Message[]>(`chat ${id}`); if (m) useApp.setState((s) => ({ messages: { [id]: m, ...s.messages } })) }
  if (!useApp.getState().connected) return
  // The messages are put in place as soon as they are here: a piece that came between would be lost.
  const asked = client.ask('sessions.context', { id }), messages = await client.ask('sessions.messages', { id })
  useApp.setState((s) => ({ messages: { ...s.messages, [id]: messages } }))
  const use = await asked
  useApp.setState((s) => ({ messages: { ...s.messages, [id]: messages }, ...(use ? { context: { ...s.context, [id]: use } } : {}) }))
}
/** A new chat. While the computer is away it begins on the phone. */
export async function newChat(): Promise<string> {
  const id = useApp.getState().connected ? (await client.ask('pocket.new', { from: null })).id : `new-${newId()}`
  await openChat(id)
  return id
}

/** The newest chats are copied, so they can be read while the computer is away. Long output of tools stays there. */
let copying = false
async function copy(): Promise<void> {
  if (copying) return
  copying = true
  try {
    const list = useApp.getState().sessions, newest = list.slice(0, COPIES)
    keep('chats', list.slice(0, 100).map((s) => ({ ...s, state: 'idle' })))
    for (const s of newest) {
      if (!useApp.getState().connected) return
      if (s.state !== 'idle' || get().copies[s.id] === s.updatedAt) continue
      const all = await client.ask('sessions.messages', { id: s.id })
      keep(`chat ${s.id}`, all.map((m) => (m.steps ? { ...m, steps: m.steps.map((x) => ({ ...x, thinking: '', calls: x.calls.map((c) => ({ ...c, output: c.output.slice(0, 2_000) })) })) } : m)))
      set((p) => ({ copies: { ...p.copies, [s.id]: s.updatedAt } }))
    }
    const stay = new Set(newest.map((s) => s.id))
    for (const id of Object.keys(get().copies)) if (!stay.has(id)) keep(`chat ${id}`, null)
    set((p) => ({ copies: Object.fromEntries(Object.entries(p.copies).filter(([id]) => stay.has(id))) })); keep('copies', get().copies)
  } catch { /* The line was cut. The next time goes on. */ } finally { copying = false }
}
let copyLater: ReturnType<typeof setTimeout> | undefined

/** The computer removed this phone. The vault is empty already, so the screens forget as well. */
async function forgotten(): Promise<void> {
  useApp.setState({ connected: false, ready: false, sessions: [], messages: {}, open: null, live: {} })
  nav.home()
  // The language says nothing about the chats, so the way back in stays in it.
  localStorage.clear(); if (tongue() !== 'en') localStorage.setItem('language', tongue())
  set({ hello: await native.ask('hello'), line: 'off', unsent: [], waiting: [], offers: [], boxes: {}, words: {}, copies: {} })
}
export async function leave(): Promise<void> {
  await client.ask('pocket.leave').catch(() => {})
  await native.ask('forget')
  await forgotten()
}

/** Gives a file of a chat to the phone, piece by piece, and then to the place the user picks. */
async function hand(f: ChatFile, to: 'save' | 'share' | 'open'): Promise<void> {
  const all = await content(f.id), out = await native.ask('out', { name: f.name, type: f.opens ? f.type : 'application/octet-stream', bytes: all.length })
  for (let at = 0; at < all.length; at += 393_216) await native.ask('piece', { out, data: btoa(Array.from(all.subarray(at, at + 393_216), (b) => String.fromCharCode(b)).join('')) })
  if (await native.ask('hand', { out, to }) && to === 'save') notify('Saved.')
}
export const save = (f: ChatFile): Promise<void> => hand(f, 'save')

export async function begin(): Promise<void> {
  native.on('state', ({ state }) => line(state))
  native.on('frame', ({ text }) => on?.text(text))
  native.on('back', () => nav.back())
  native.on('shared', (s) => set({ shared: s }))
  native.on('go', ({ session }) => void attempt(() => openChat(session)))
  hands.push({ name: 'Open', go: (f) => hand(f, 'open') }, { name: 'Save', go: (f) => hand(f, 'save') }, { name: 'Share', go: (f) => hand(f, 'share') })
  ways.door = false; ways.open = openChat; ways.over = nav.sheet; ways.awake = (on) => void native.ask('awake', { on }).catch(() => {}); ways.draft = { read: (id) => get().words[id] ?? '', write }
  ways.say = async (sessionId, text) => send(sessionId, text)
  ways.meet = (b) => void attempt(async () => openChat((await client.ask('sessions.create', { kind: 'chat', ...(b ? { botId: b.id } : {}) })).id))
  client.carrier = carrier
  client.owner = async (method, text) => {
    const yes = await native.ask('owner', { method, text })
    // The number is asked for after the finger, because it is good for one minute only.
    const { number } = await client.ask('pocket.number')
    return { number, text, by: await native.ask('sign', { yes, number }) }
  }
  listen()
  client.on('waiting', (waiting) => set({ waiting }))
  client.on('offers', (offers) => set({ offers }))
  client.on('schedule.news', (n) => { if (n.says) notify(n.says) })
  client.on('sessions', () => { clearTimeout(copyLater); copyLater = setTimeout(() => void copy(), 1_500) })
  client.on('event', (e) => { if (e.type === 'session.deleted' && nav.now()?.kind === 'chat' && !useApp.getState().open) nav.back() })
  client.onState = (connected) => {
    useApp.setState({ connected })
    if (connected) void (async () => {
      // A computer with an older version doesn't know this question, and has no new words either.
      await client.ask('pocket.knows', { words: ['short'] }).catch(() => {})
      await load()
      const { open } = useApp.getState()
      if (open && nav.now()?.kind === 'chat') await openChat(open)
      const [waiting, offers] = await Promise.all([client.ask('pocket.waiting'), client.ask('pocket.offers')])
      set({ waiting, offers })
      await deliver(); await copy()
    })().catch((e: unknown) => { if (useApp.getState().connected) notify(wrong(e)) })
  }
  const hello = await native.ask('hello')
  const [chats, unsent, boxes, words, copies] = await Promise.all([kept<Session[]>('chats'), kept<Unsent[]>('unsent'), kept<Record<string, Boxed[]>>('boxes'), kept<Record<string, string>>('words'), kept<Record<string, string>>('copies')])
  useApp.setState((s) => ({ sessions: s.connected ? s.sessions : chats ?? [] }))
  set((s) => ({ begun: true, hello, line: s.line === 'open' ? 'open' : hello.state === 'open' ? 'trying' : hello.state, unsent: unsent ?? [], boxes: boxes ?? {}, words: words ?? {}, copies: copies ?? {}, shared: hello.shared && (hello.shared.files?.length || hello.shared.text || hello.shared.problem) ? hello.shared : null }))
  void native.ask('sweep', { keep: [...(unsent ?? []).flatMap((m) => m.boxes), ...Object.values(boxes ?? {}).flat(), ...(hello.shared?.files ?? [])].map((b) => b.id) }).catch(() => {})
  if (hello.paired) void native.ask('near').catch(() => {})
  void client.connect().catch(() => {})
  if (hello.session) await attempt(() => openChat(hello.session!))
  // A phone that slept may hold a line that is long dead.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !useApp.getState().connected) return
    const late = setTimeout(() => client.drop(), 4_000)
    client.ask('sessions.list').then((sessions) => { clearTimeout(late); useApp.setState({ sessions }) }, () => clearTimeout(late))
  })
}
