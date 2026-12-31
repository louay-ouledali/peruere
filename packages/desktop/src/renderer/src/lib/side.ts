import { create } from 'zustand'
import type { Running, SidePages } from '@app/shared'
import { opensBySelf } from './beside.ts'
import { client } from './client.ts'
import { notify, useApp } from './store.ts'

export type SideKind = 'browser' | 'terminal' | 'plan' | 'made' | 'project' | 'past' | 'todos' | 'uses'
/** A file of the project, and the lines or the name in it that are meant. */
export interface Reading { path: string; from?: number; to?: number; find?: string }
/** The parts of the free space. Each can stand at the side or in the middle. */
export type PartId = 'conflicts' | 'tasks' | 'failed' | 'faults' | 'tries' | 'changes' | 'files' | 'sources' | 'collection' | 'page'
export type Place = 'side' | 'middle'
interface UsesOf { sessionId: string; name: string; path?: string; line?: number }
interface Carry { id: PartId; name: string; from: Place; over: Place; x: number; y: number }
interface State {
  open: boolean
  /** What has the whole side. null: the free space, where everything stands that a chat has to show. */
  kind: SideKind | null
  /** It has the whole side because the AI did something there, not because the user wanted it. */
  bySelf: boolean
  /** Where the user put a part. Missing: at the side. */
  places: Partial<Record<PartId, Place>>
  folded: PartId[]
  /** What the user opened by hand, the last one first. It comes before the rest when there is little room. */
  wanted: string[]
  /** The one part that has the whole height, to read it. */
  large: string | null
  /** By chat and part: up to which message the user has put it away, or wants to keep it. */
  away: Record<string, number>
  stays: Record<string, number>
  /** What is being carried right now. */
  carry: Carry | null
  /** What can be put here is shown. */
  adds: boolean
  pages: SidePages
  /** Commands that ask something, and servers, of the chats that were looked at. */
  runs: Record<string, Running>
  /** The Markdown file that is open in each chat. */
  plans: Record<string, string>
  /** The file of the project that is read in each chat. Missing: the list of all. */
  reading: Record<string, Reading>
  /** What of the things the AI made is looked at. */
  made: string | null
  /** What the user works on over the chat: their notes, or a drawing. */
  paper: 'notes' | 'sheet' | null
  /** The drawing the sheet goes on with. null: a new one. */
  sheet: string | null
  /** The name in the code whose places are shown. */
  uses: UsesOf | null
  /** What the user wrote and has not saved yet, by chat and file, and the mark of the text it began with. */
  drafts: Record<string, { text: string; mark: string }>
  /** How wide the user made it, for pages and the like, and for the free space, which needs less. */
  width: number
  narrow: number
}
const NONE: SidePages = { tabs: [], on: null, shown: 0 }
const kept = (): Record<string, string> => { try { const v: unknown = JSON.parse(localStorage.getItem('side-plans') ?? '{}'); return typeof v === 'object' && v !== null && Object.values(v).every((x) => typeof x === 'string') ? (v as Record<string, string>) : {} } catch { return {} } }
const list = (name: string): unknown => { try { return JSON.parse(localStorage.getItem(name) ?? 'null') } catch { return null } }
export const useSide = create<State>(() => ({ paper: null, open: false, kind: null, bySelf: false, places: { ...(list('side-places') as State['places'] | null) }, folded: Array.isArray(list('side-folded')) ? (list('side-folded') as PartId[]) : [], wanted: [], large: null, away: {}, stays: {}, carry: null, adds: false, pages: NONE, runs: {}, plans: kept(), reading: {}, made: null, sheet: null, uses: null, drafts: {}, width: Number(localStorage.getItem('side-width')) || 620, narrow: Number(localStorage.getItem('side-narrow')) || 400 }))
const set = useSide.setState
/** Chats in which the user closed the side. There it doesn't open by itself any more. */
const closedIn = new Set<string>()

/** Only the window at the computer has a side. */
export const hasSide = (): boolean => !!window.bridge.side
/** A phone shows the same pages, but some things are done only at the computer. */
export const atDesk = (): boolean => !!window.bridge.name
export function openSide(kind: SideKind | null = useSide.getState().kind, bySelf = false): void { set({ open: true, kind, bySelf, ...(kind ? { adds: false } : {}) }) }
/** A sheet to draw on. */
export function openSheet(sheet: string | null): void { set({ sheet, paper: 'sheet' }) }
export function closePaper(): void { set({ paper: null }) }
export function openNotes(): void { set({ paper: 'notes' }) }
/** The AI put something there. Where the user closed the side it says so instead. */
export function showSide(chat: string, id: string): void {
  if (useApp.getState().open !== chat) return
  const { open, kind } = useSide.getState()
  if (!open && closedIn.has(chat)) return notify('Something new stands beside the chat.', { name: 'Show it', run: () => openSide(null) })
  if (!open || kind === null) openSide(null, true)
  wantPart(id)
}
export function showAdds(adds: boolean): void { set({ adds }) }
/** One thing the AI made, with its versions. */
export function openMade(id: string): void { set({ made: id }); openSide('made') }
/** All places of a name in the project. `path` and `line`: where the user saw it. */
export function openUses(uses: UsesOf): void { set({ uses }); openSide('uses') }
/** A file of the project beside the chat. null: all of them. */
export function openFile(sessionId: string, at: Reading | null): void { set((s) => { const { [sessionId]: _, ...rest } = s.reading; return { reading: at ? { ...rest, [sessionId]: at } : rest } }); openSide('project') }
/** Back to everything at once. What had the whole side goes on. */
export function wholeSide(): void { set({ kind: null, bySelf: false }) }
export function movePart(id: PartId, to: Place): void { set((s) => { const places = { ...s.places, [id]: to }; localStorage.setItem('side-places', JSON.stringify(places)); return { places, ...(to === 'side' ? { open: true, kind: null, bySelf: false } : {}) } }) }
export function foldPart(id: PartId, folded: boolean): void { set((s) => { const all = [...s.folded.filter((x) => x !== id), ...(folded ? [id] : [])]; localStorage.setItem('side-folded', JSON.stringify(all)); return { folded: all } }) }
export function wantPart(id: string): void { set((s) => ({ wanted: [id, ...s.wanted.filter((x) => x !== id)].slice(0, 6) })) }
export function largePart(id: string | null): void { set({ large: id }) }
export function putAway(key: string, turn: number): void { set((s) => { const { [key]: _, ...stays } = s.stays; return { away: { ...s.away, [key]: turn }, stays } }) }
export function takeBack(key: string, turn: number): void { set((s) => { const { [key]: _, ...away } = s.away; return { away, stays: { ...s.stays, [key]: turn } } }) }

/** Follows the hand. Over the chat it would go into the middle, everywhere else to the side. While the side is closed, the right edge of the chat stands for it. */
export function carryTo(c: Omit<Carry, 'over'> | null): void {
  if (!c) return set({ carry: null })
  const chat = document.querySelector('.beside-chat')?.getBoundingClientRect(), right = chat ? (useSide.getState().open ? chat.right : chat.right - Math.min(220, chat.width * 0.25)) : 0
  set({ carry: { ...c, over: chat && c.x >= chat.left && c.x <= right ? 'middle' : 'side' } })
}
/** Nothing in it ends: pages stay open and go on. */
export function closeSide(): void { const { open } = useApp.getState(); if (open) closedIn.add(open); set({ open: false, adds: false }) }
/** Remembered for the last hundred chats. */
export function choosePlan(sessionId: string, path: string): void { set((s) => { const { [sessionId]: _, ...rest } = s.plans, plans = { ...Object.fromEntries(Object.entries(rest).slice(-99)), [sessionId]: path }; localStorage.setItem('side-plans', JSON.stringify(plans)); return { plans } }) }
/** Opens a plan beside the chat. By itself it doesn't where the user closed the side. */
export function showPlan(sessionId: string, path: string, wanted = false): void { choosePlan(sessionId, path); if (hasSide() && (wanted || !closedIn.has(sessionId))) openSide('plan') }
export function setDraft(key: string, draft: { text: string; mark: string } | null): void { set((s) => { const { [key]: _, ...rest } = s.drafts; return { drafts: draft ? { ...rest, [key]: draft } : rest } }) }
export function setWidth(width: number): void { const free = useSide.getState().kind === null; set(free ? { narrow: width } : { width }); localStorage.setItem(free ? 'side-narrow' : 'side-width', String(width)) }

/** Hears of the pages from the start on. */
export function followSide(): void {
  const { side } = window.bridge
  if (!side) return
  // What was made belongs to one chat.
  useApp.subscribe((now, before) => { if (now.open !== before.open && useSide.getState().kind === 'made') wholeSide() })
  /** The last time that was dealt with. The word that the AI works can come a moment after the page. */
  let seen: number | null = null
  const look = (): void => {
    const { open, control } = useApp.getState(), { shown } = useSide.getState().pages, works = control?.sessionId ?? null
    if (seen === null || shown === seen || !works) return
    const opens = opensBySelf({ was: seen, now: shown, works, open, closed: !!open && closedIn.has(open) })
    seen = shown
    if (opens) openSide('browser', true)
  }
  side.onPages((pages) => { seen ??= pages.shown; set({ pages }); look() })
  // The pages came by themselves. When the AI has gone on to something else, the free space with the tasks comes back. After the answer they stay, because then somebody reads them.
  let rest: ReturnType<typeof setTimeout> | undefined
  const idle = (): boolean => { const { control, sessions, open } = useApp.getState(); return control?.state === 'idle' && sessions.find((s) => s.id === open)?.state === 'answering' }
  useApp.subscribe((now, before) => {
    if (now.control === before.control) return
    look()
    clearTimeout(rest)
    if (idle()) rest = setTimeout(() => { const s = useSide.getState(); if (s.bySelf && s.kind === 'browser' && idle()) wholeSide() }, 9_000)
  })
  void side.pages().then((pages) => { if (seen === null && pages) { seen = pages.shown; set({ pages }) } }, () => {})
}

/** When a chat begins with a list of tasks, the free space opens for it, but not where the user closed the side or put the tasks into the middle. */
export function followWork(): void {
  const begun = new Set<string>()
  client.on('work', ({ sessionId, list }) => {
    if (!list?.runs) { if (!list) begun.delete(sessionId); return }
    if (begun.has(sessionId)) return
    begun.add(sessionId)
    const { open: shown, places } = useSide.getState()
    if (hasSide() && !shown && list.tasks.length > 1 && useApp.getState().open === sessionId && !closedIn.has(sessionId) && places.tasks !== 'middle') openSide(null, true)
  })
}

/** Commands the user can answer, and servers. A command that waits brings its terminal to the front, or says so where the side was closed. */
export function followRuns(): void {
  const told = new Set<string>()
  const put = (r: Running): void => set((s) => { const { [r.id]: _, ...rest } = s.runs; return { runs: r.gone ? rest : { ...rest, [r.id]: r } } })
  client.on('run', (r) => {
    put(r)
    if (r.gone) { told.delete(r.id); return }
    if (r.state !== 'waits' || told.has(r.id)) return
    told.add(r.id)
    const { open } = useApp.getState()
    if (r.sessionId === open && hasSide() && !closedIn.has(open)) openSide('terminal', true)
    else if (hasSide()) notify(r.sessionId === open ? 'A command waits for your answer in the terminal beside the chat.' : 'A command in another chat waits for your answer.')
  })
  let last: string | null = null
  const look = (): void => {
    const { open } = useApp.getState()
    if (open === last) return
    last = open
    if (open) void client.ask('runs.list', { sessionId: open }).then((all) => all.forEach(put), () => {})
  }
  useApp.subscribe(look)
  look()
}
