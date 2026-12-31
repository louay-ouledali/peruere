import { useMemo } from 'react'
import { create } from 'zustand'
import { BRAND, dayOf, timeOf, type ChatFile, type Live } from '@app/shared'
import { liveName, liveWords } from './live.ts'
import { client } from './client.ts'
import { foldPart, openSide, useSide, wantPart, type Place } from './side.ts'
import { notify, useApp } from './store.ts'
import { letterText, planText, type Letter, type PlanRow } from './written.ts'

/** What the user keeps in view beside a chat. It stays until they take it away. */
export type Is =
  | { kind: 'plan'; /** The card in the answer. Both show the same. */ at: string; rows: PlanRow[] } | { kind: 'letter'; at: string; letter: Letter }
  | { kind: 'pictures'; files: ChatFile[] } | { kind: 'file'; file: ChatFile } | { kind: 'link'; url: string; title: string } | { kind: 'text'; /** Markdown: words, a table or code. */ text: string }
  | { kind: 'note'; /** One of the user's own notes. null: a new one that has no words yet. */ id: string | null }
  | { kind: 'live'; live: Live }
  | { kind: 'drawing'; file: ChatFile; /** What it was drawn with, so somebody can go on. Empty: too much to keep. */ strokes: string }
export interface Thing { id: string; place: Place; is: Is; /** The AI put it there, and may take it away again. */ by?: 'ai'; name?: string }

export const PART = `application/x-${BRAND.id}-part`, GROUP = 9, MOST = 40, LONGEST = 200_000
export const EVERYWHERE = 'everywhere'
const NONE: Thing[] = []

function same(a: Is, b: Is): boolean {
  if (a.kind === 'live' && b.kind === 'live') {
    const x = a.live, y = b.live
    return x.kind === 'values' ? y.kind === 'values' && x.show[0] === y.show[0] : y.kind === 'countdown' && x.scheduleId === y.scheduleId
  }
  return a.kind === 'plan' || a.kind === 'letter' ? a.kind === b.kind && a.at === (b as typeof a).at : (a.kind === 'file' && b.kind === 'file') || (a.kind === 'drawing' && b.kind === 'drawing') ? a.file.id === b.file.id : JSON.stringify(a) === JSON.stringify(b)
}

/** Leaves out old drawing jobs and keeps live parts together. */
export function without(all: Record<string, Thing[]>): Record<string, Thing[]> {
  const chats: [string, Thing[]][] = [], live: Thing[] = []
  for (const [chat, things] of Object.entries(all)) {
    const kept: Thing[] = []
    for (const t of things) {
      if (t.is.kind === 'live') { if (!live.some((x) => same(x.is, t.is))) live.push(t) }
      else if (chat !== EVERYWHERE && (t.is.kind as string) !== 'draw') kept.push(t)
    }
    if (kept.length) chats.push([chat, kept])
  }
  return { ...Object.fromEntries(chats.slice(-60)), ...(live.length ? { [EVERYWHERE]: live } : {}) }
}

const read = (): Record<string, Thing[]> => { try { const v: unknown = JSON.parse(localStorage.getItem('shelf') ?? '{}'); return v && typeof v === 'object' ? without(v as Record<string, Thing[]>) : {} } catch { return {} } }
export const useShelf = create<Record<string, Thing[]>>(read)
useShelf.subscribe((all) => { try { localStorage.setItem('shelf', JSON.stringify(all)) } catch { /* no room: it stays until the window closes */ } })
export const thingsOf = (chat: string | null | undefined, all = useShelf.getState()): Thing[] => [...(all[EVERYWHERE] ?? NONE), ...(chat === EVERYWHERE ? NONE : all[chat ?? 'new'] ?? NONE)]
export function useThings(chat: string | null | undefined): Thing[] {
  const live = useShelf((s) => s[EVERYWHERE] ?? NONE), own = useShelf((s) => chat === EVERYWHERE ? NONE : s[chat ?? 'new'] ?? NONE)
  return useMemo(() => live.length ? [...live, ...own] : own, [live, own])
}
/** The chats used last stay, the oldest go. */
function set(key: string, things: Thing[], all = useShelf.getState()): void {
  const { [EVERYWHERE]: live, ...chats } = all
  if (key !== EVERYWHERE) {
    delete chats[key]
    if (things.length) chats[key] = things
  }
  const everywhere = key === EVERYWHERE ? things : live
  useShelf.setState({ ...Object.fromEntries(Object.entries(chats).slice(-60)), ...(everywhere?.length ? { [EVERYWHERE]: everywhere } : {}) }, true)
}
const keyOf = (chat: string | null, id: string): string => useShelf.getState()[EVERYWHERE]?.some((t) => t.id === id) ? EVERYWHERE : chat ?? 'new'

/** Puts something on top. Pictures join the group that is there already, and nothing stands there twice. */
export function laid(all: Thing[], is: Is, place: Place, id: string): Thing[] {
  const old = all.find((t) => same(t.is, is))
  if (is.kind === 'live') return old ? all.map((t) => t === old ? { ...t, is, place } : t) : [{ id, place, is, name: liveName(is.live) }, ...all]
  if (old) return [{ ...old, place }, ...all.filter((t) => t !== old)]
  if (is.kind === 'pictures') {
    const known = new Set(all.flatMap((t) => (t.is.kind === 'pictures' ? t.is.files.map((f) => f.id) : []))), fresh = is.files.filter((f) => !known.has(f.id)), group = all.find((t) => t.place === place && !t.by && t.is.kind === 'pictures' && t.is.files.length < GROUP)
    if (!fresh.length) return all
    if (group?.is.kind === 'pictures') { const room = GROUP - group.is.files.length, rest = fresh.slice(room), next = all.map((t) => (t === group ? { ...t, is: { kind: 'pictures' as const, files: [...(group.is as { files: ChatFile[] }).files, ...fresh.slice(0, room)] } } : t)); return rest.length ? [{ id, place, is: { kind: 'pictures', files: rest } }, ...next] : next }
    return [{ id, place, is: { kind: 'pictures', files: fresh } }, ...all]
  }
  return [{ id, place, is }, ...all]
}
const hold = (is: Is, on: boolean): void => { for (const f of filesOf(is)) void client.ask('files.hold', { id: f.id, on }).catch(() => {}) }
export function put(chat: string | null, is: Is, place: Place = 'side'): boolean {
  const key = is.kind === 'live' ? EVERYWHERE : chat ?? 'new', all = useShelf.getState()[key] ?? NONE
  if (is.kind === 'text' && is.text.length > LONGEST) { notify('This is too long to keep here. Put it into a file.'); return false }
  const next = laid(all, is, place, crypto.randomUUID())
  if (next.length > MOST) { notify(`${MOST} things are the most for one chat. Take something away first.`); return false }
  hold(is, true); set(key, next)
  return true
}
/** From the AI. It keeps its own name and never joins the pictures of the user. */
export function pinned(chat: string, t: Thing): boolean {
  const key = t.is.kind === 'live' ? EVERYWHERE : chat, all = useShelf.getState()[key] ?? NONE
  if (all.some((x) => x.id === t.id)) return false
  const old = all.find((x) => same(x.is, t.is))
  if (old && t.is.kind === 'live') {
    set(key, all.map((x) => x === old ? { ...t, place: old.place } : x))
    if (useSide.getState().folded.includes(old.id as never)) { foldPart(t.id as never, true); foldPart(old.id as never, false) }
    return true
  }
  if (all.length >= MOST || old) return false
  hold(t.is, true); set(key, [t, ...all])
  return true
}

const removing = new Set<string>()
export function unpinned(chat: string, id: string): void {
  const key = keyOf(chat, id), all = useShelf.getState()[key] ?? NONE
  const was = all.find((t) => t.id === id && (t.by || t.is.kind === 'live'))
  if (was && !removing.has(id)) { set(key, all.filter((t) => t !== was)); hold(was.is, false) }
}
/** A new drawing, or `id` as it is now. */
export function keepDrawing(chat: string, id: string | null, file: ChatFile, strokes: string): void {
  const all = useShelf.getState()[chat] ?? NONE, was = all.find((t) => t.id === id), is: Is = { kind: 'drawing', file, strokes: strokes.length > LONGEST ? '' : strokes }
  if (!was) return void put(chat, is)
  // The same file again stays held.
  if (was.is.kind !== 'drawing' || was.is.file.id !== file.id) { hold(is, true); hold(was.is, false) }
  set(chat, all.map((t) => (t === was ? { ...t, is } : t)))
}
/** Puts a new part on top of the side and opens it there. */
export function addBeside(chat: string | null, is: Is): void {
  if (!put(chat, is)) return
  const t = thingsOf(chat).find((x) => same(x.is, is))
  openSide(null)
  if (t) { foldPart(t.id as never, false); wantPart(t.id) }
}
/** Whether a card of an answer stands beside the chat now. Then it needs no room in the answer. */
export const useMoved = (chat: string, at: string): Thing | undefined => useShelf((s) => (s[chat] ?? NONE).find((t) => (t.is.kind === 'plan' || t.is.kind === 'letter') && t.is.at === at))
/** Back into the answer it came from, without asking. */
export function backToAnswer(chat: string, id: string): void { set(chat, (useShelf.getState()[chat] ?? NONE).filter((t) => t.id !== id)) }
export function moveThing(chat: string | null, id: string, place: Place): void {
  const key = keyOf(chat, id), all = useShelf.getState()[key] ?? NONE
  if (all.some((t) => t.id === id)) set(key, all.map((t) => t.id === id ? { ...t, place } : t))
}

/** A reminder without a model, to the second. Gives back its id. */
async function remindAt(task: string, at: Date): Promise<string> {
  const { id } = await client.ask('schedules.add', {
    title: task.length > 70 ? `${task.slice(0, 69).trimEnd()}…` : task, task, when: { kind: 'once', day: dayOf(at), time: timeOf(at), ...(at.getSeconds() ? { second: at.getSeconds() } : {}) },
    remind: true, kind: 'chat', folder: null, modelId: 'none', effort: 'off', permission: 'read-only', web: false, into: 'new', missed: 'run',
  })
  return id
}
/** The timer this notice is about, once it has rung. */
export function rung(scheduleId: string | undefined): Thing | undefined {
  if (!scheduleId) return
  return (useShelf.getState()[EVERYWHERE] ?? NONE).find((t) => t.is.kind === 'live' && t.is.live.kind === 'countdown' && t.is.live.scheduleId === scheduleId && Date.parse(t.is.live.until) <= Date.now())
}

const addingTime = new Set<string>()
/** The same timer once more, where it stands. */
export async function moreTime(t: Thing, minutes: number): Promise<boolean> {
  if (t.is.kind !== 'live' || t.is.live.kind !== 'countdown' || addingTime.has(t.id)) return false
  const { scheduleId } = t.is.live
  if (rung(scheduleId)?.id !== t.id) return false
  addingTime.add(t.id)
  try {
    const schedule = (await client.ask('schedules.list')).find((s) => s.id === scheduleId)
    if (rung(scheduleId)?.id !== t.id) return false
    // It is taken off the list after a day. Its card still has the words.
    const task = schedule?.task ?? t.name ?? nameOf(t.is)
    const from = new Date(), until = new Date(Math.floor(from.getTime() / 1_000) * 1_000 + minutes * 60_000)
    const id = await remindAt(task, until)
    if (rung(scheduleId)?.id !== t.id) {
      await client.ask('schedules.remove', { id })
      return false
    }
    retimed(t.id, { kind: 'countdown', scheduleId: id, from: from.toISOString(), until: until.toISOString() }, t.name ?? task)
    return true
  } finally { addingTime.delete(t.id) }
}

export async function takeAway(chat: string | null, id: string): Promise<void> {
  const key = keyOf(chat, id), all = useShelf.getState()[key] ?? NONE, at = all.findIndex((t) => t.id === id), was = all[at]
  if (!was || removing.has(id)) return
  const live = was.is.kind === 'live' ? was.is.live : undefined
  const cancel = live?.kind === 'countdown' && Date.parse(live.until) > Date.now() ? live : null
  if (cancel) {
    removing.add(id)
    try { await client.ask('schedules.remove', { id: cancel.scheduleId }) }
    catch { notify("The reminder couldn't be removed.", null, true); return }
    finally { removing.delete(id) }
  }
  const current = useShelf.getState()[key] ?? NONE
  const taken = current.find((t) => t.id === id) ?? was
  set(key, current.filter((t) => t.id !== id)); hold(taken.is, false)
  const back = async (): Promise<void> => {
    let t = taken
    if (cancel) {
      // Its reminder is gone, and nothing is left to count.
      if (Date.parse(cancel.until) <= Date.now()) { notify('This timer is already over.'); return }
      const task = taken.name ?? nameOf(taken.is), at = new Date(cancel.until)
      try {
        t = { ...taken, is: { kind: 'live', live: { ...cancel, scheduleId: await remindAt(task, at) } } }
      } catch { notify("The reminder couldn't be put back.", null, true); return }
    }
    const now = useShelf.getState()[key] ?? NONE
    if (t.is.kind === 'live' && now.some((x) => same(x.is, t.is) || x.id === t.id)) return
    hold(t.is, true); set(key, [...now.slice(0, at), t, ...now.slice(at)])
  }
  notify('Taken away.', { name: 'Put it back', run: () => void back() })
}
/** The reminder of a countdown was given another time or other words. */
export function retimed(id: string, live: Live, name: string): void {
  const all = useShelf.getState()[EVERYWHERE] ?? NONE
  if (all.some((t) => t.id === id)) set(EVERYWHERE, all.map((t) => t.id === id ? { ...t, name, is: { kind: 'live', live } } : t))
}
/** One picture out of a group. */
export function takePicture(chat: string | null, id: string, file: string): void {
  const key = chat ?? 'new', all = useShelf.getState()[key] ?? NONE, t = all.find((x) => x.id === id)
  if (t?.is.kind !== 'pictures') return
  if (t.is.files.length === 1) return void takeAway(chat, id)
  const files = t.is.files.filter((f) => f.id !== file)
  set(key, all.map((x) => (x === t ? { ...t, is: { kind: 'pictures', files } } : x)))
}
/** What was put beside an empty new chat goes along when it begins. */
export function followShelf(): void {
  useApp.subscribe((now, before) => {
    if (before.open || !now.open || now.open === before.open) return
    const things = useShelf.getState()['new'], s = now.sessions.find((x) => x.id === now.open) ?? null
    if (!things?.length || (s && (Date.now() - Date.parse(s.createdAt) > 15_000 || (now.messages[now.open]?.length ?? 0) > 2))) return
    const { new: _, ...rest } = useShelf.getState()
    set(now.open, [...things, ...(rest[now.open] ?? [])], rest)
  })
}

export const nameOf = (is: Is): string => (is.kind === 'plan' ? 'Plan' : is.kind === 'letter' ? is.letter.subject || 'Letter' : is.kind === 'pictures' ? (is.files.length === 1 ? is.files[0]!.name : 'Pictures') : is.kind === 'file' ? is.file.name : is.kind === 'drawing' ? 'Drawing' : is.kind === 'link' ? is.title : is.kind === 'note' ? 'Note' : is.kind === 'live' ? liveName(is.live) : /^\s*\|.*\|\s*\n\s*\|?[ :|-]+\|/.test(is.text) ? 'Table' : /^\s*(```|~~~)/.test(is.text) ? 'Code' : (is.text.split('\n').find((l) => /[\p{L}\d]/u.test(l)) ?? 'Text').replace(/^[#>*\-\s]+/, '').replace(/[*_`]/g, '').slice(0, 70))
/** The same as plain words, for the message box and for other programs. */
export const wordsOf = (is: Is, name?: string): string => (is.kind === 'live' ? liveWords(is.live, name) : is.kind === 'plan' ? planText(is.rows) : is.kind === 'letter' ? letterText(is.letter) : is.kind === 'pictures' ? is.files.map((f) => f.name).join('\n') : is.kind === 'file' || is.kind === 'drawing' ? is.file.name : is.kind === 'link' ? is.url : is.kind === 'text' ? is.text : '')
export const filesOf = (is: Is): ChatFile[] => (is.kind === 'pictures' ? is.files : is.kind === 'file' || is.kind === 'drawing' ? [is.file] : [])

/** A table of a web page or of an answer, as Markdown. */
export function tableOf(rows: string[][]): string {
  const wide = Math.max(0, ...rows.map((r) => r.length)), line = (r: string[]): string => `| ${Array.from({ length: wide }, (_, i) => (r[i] ?? '').replace(/\s+/g, ' ').trim().replaceAll('|', '\\|')).join(' | ')} |`
  return rows.length ? [line(rows[0]!), `|${' --- |'.repeat(wide)}`, ...rows.slice(1).map(line)].join('\n') : ''
}
/** What was let go here, from this window or from anywhere else. Files come on their own. */
export function dropped(get: (type: string) => string, page: (html: string) => Document = (html) => new DOMParser().parseFromString(html, 'text/html')): Is | null {
  const html = get('text/html'), text = get('text/plain').replace(/\r/g, ''), url = get('text/uri-list').split(/\r?\n/).find((l) => /^https?:\/\//i.test(l))
  if (url && url.length < 4_000) { const name = html ? page(html).querySelector('a')?.textContent?.replace(/\s+/g, ' ').trim() : ''; return { kind: 'link', url, title: (name || url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')).slice(0, 200) } }
  if (html.includes('<t')) { const t = page(html).querySelector('table'); if (t) { const rows = [...t.rows].map((r) => [...r.cells].map((c) => c.textContent ?? '')); if (rows.length > 1) return { kind: 'text', text: tableOf(rows) } } }
  if (/^https?:\/\/\S+$/i.test(text.trim())) return { kind: 'link', url: text.trim(), title: text.trim().replace(/^https?:\/\/(www\.)?/, '').slice(0, 200) }
  return text.trim() ? { kind: 'text', text } : null
}

/** What is in the air right now, so the places where it can be let go show themselves. `from`: the thing of this side that is pulled. */
export const useLift = create<{ lift: { from?: Thing } | null }>(() => ({ lift: null }))
let pulls: { id: string; is: Is; from?: Thing } | undefined
export const pulledPart = (d: DataTransfer, dropping = false): typeof pulls => pulls && d.types.includes(PART) && (!dropping || d.getData(PART) === pulls.id) ? pulls : undefined
export function taken(d: DataTransfer): { files: File[]; is: Is | null } {
  const own = pulledPart(d, true)
  if (own) return { files: [], is: own.is }
  const files = [...d.files]
  return { files, is: files.length ? null : dropped((t) => d.getData(t)) }
}
/** Makes something pull along what it is. The words go with it, so other programs take it too. */
export const pulled = (is: Is, from?: Thing): { draggable: true; onDragStart: (e: { dataTransfer: DataTransfer; stopPropagation: () => void }) => void } => ({ draggable: true, onDragStart: (e) => { e.stopPropagation(); const id = crypto.randomUUID(); e.dataTransfer.setData(PART, id); e.dataTransfer.setData('text/plain', wordsOf(is, from?.name)); if (is.kind === 'link') e.dataTransfer.setData('text/uri-list', is.url); e.dataTransfer.effectAllowed = 'copyMove'; pulls = from ? { id, is, from } : { id, is }; lift() } })
const lift = (): void => { const from = pulls?.from; setTimeout(() => { if (!useLift.getState().lift) useLift.setState({ lift: from ? { from } : {} }) }, 0) }
const TAKES = ['Files', 'text/plain', 'text/uri-list', PART]
export const takes = (d: DataTransfer | null): boolean => !!d && TAKES.some((t) => d.types.includes(t))
export function followLift(): void {
  let inside = false
  const end = (): void => { pulls = undefined; inside = false; useLift.setState({ lift: null }) }
  // Words marked inside a field are moved about there and mean nothing else.
  addEventListener('dragstart', (e) => { if (e.target instanceof Element && e.target.closest('input, textarea')) inside = true; else if (takes(e.dataTransfer)) lift() })
  addEventListener('dragenter', (e) => { if (!e.relatedTarget && !inside && takes(e.dataTransfer)) lift() })
  addEventListener('dragleave', (e) => { if (!e.relatedTarget && !pulls) setTimeout(() => { if (!pulls) end() }, 60) })
  addEventListener('dragend', end); addEventListener('drop', () => setTimeout(end, 0), true)
}

/** Shares the room between open parts: small ones take what they need, large ones the rest in equal parts. The last ones close when it gets too little. `first` were opened by hand. */
export function fit(parts: { id: string; tall: number }[], room: number, first: string[] = [], least = 96, head = 42): { open: Set<string>; most: number } {
  const order = [...parts].sort((a, b) => (first.includes(b.id) ? first.length - first.indexOf(b.id) : 0) - (first.includes(a.id) ? first.length - first.indexOf(a.id) : 0)), open = [...order], left = room - head * parts.length
  for (;;) {
    let most = left, rest = left, n = open.length
    for (const t of open.map((p) => p.tall).sort((a, b) => a - b)) { if (t * n <= rest) { rest -= t; n-- } else { most = rest / n; break } }
    if (open.length <= 1 || open.every((p) => p.tall <= Math.max(most, least)) && open.reduce((s, p) => s + Math.min(p.tall, most), 0) <= left || most >= least) return { open: new Set(open.map((p) => p.id)), most: Math.max(least, Math.floor(most)) }
    open.pop()
  }
}
/** Whether something the app put there has had its time. `turn`: the message it belongs to, `now`: the last one. */
export const past = (p: { turn?: number }, o: { now: number; idle: boolean; /** The last message has brought something of its own. */ fresh: boolean; touched?: number; gone?: number }): boolean => {
  if (o.gone !== undefined && o.gone >= (p.turn ?? o.now)) return true
  return p.turn !== undefined && p.turn < o.now && o.touched !== o.now && (o.idle || o.fresh || o.now - p.turn >= 2)
}
