import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { applyDelta, type AccountService, type Bot, applyEvent, type AppEvent, type BetterState, type Connected, type ContextUse, type ControlStatus, type Download, type EngineBuild, type EngineStatus, type Fact, type Hardware, type InstalledEngine, type InstalledModel, type LockGrid, type Message, type Meter, type PairInput, type ModelSpec, type PhoneStatus, type WaitingMessage, type Profiles, type Provider, type Schedule, type Session, type SessionKind, type Settings, type TeamView, type ResearchSize, type WebStatus } from '@app/shared'
import { client } from './client.ts'
import { keepLastChanges, keepPrompts } from './transcript.ts'
import { keepPages } from './web.ts'
import { forget as forgetChanging } from './changing.ts'
import { wrong } from './format.ts'
import { followLanguage, said } from './lang.ts'
import { useWords, writeWords } from './words.ts'

/** The chat, or one topic of the settings. `settings` is the first topic, General. */
export type Screen = 'chat' | 'look' | 'settings' | 'voice' | 'permissions' | 'models' | 'connections' | 'computer' | 'phone' | 'team' | 'schedules' | 'web' | 'services' | 'voices' | 'better' | 'memory' | 'bots' | 'programs' | 'store' | 'ready' | 'loras'
/** What the start page has chosen. It becomes a chat with the first message, so nothing empty is left in the list. */
export interface Start { kind: SessionKind; folder: string | null; /** Only for a chat without a folder: nothing of it is written down. */ unkept?: true; /** Who speaks. Missing: the first one. */ botId?: string; change: Partial<Pick<Session, 'modelId' | 'effort' | 'contextTokens' | 'permission' | 'web' | 'services'>> & { pair?: PairInput | null; planning?: boolean }; /** The first message is a task for a research. */ research?: ResearchSize }
interface State {
  ready: boolean
  connected: boolean
  problem: string | null
  notice: string | null
  /** One thing that can be done about it. */
  offer: { name: string; run: () => void } | null
  /** The notice says that something went wrong. */
  bad: boolean
  screen: Screen
  /** A page below a topic, such as the store below the models. */
  deep: string | null
  /** The menu with the ring is open. */
  menu: boolean
  /** The chats at the left are shown. */
  panel: boolean
  start: Start
  settings: Settings | null
  hardware: Hardware | null
  catalog: ModelSpec[]
  models: InstalledModel[]
  /** `installed` can run every model. `special` is ik_llama.cpp, which only runs what the user chose it for, so it never counts as the engine the app needs. */
  engines: { best: EngineBuild | null; installed: InstalledEngine[]; special: InstalledEngine[] }
  /** Models that don't run in the app's own engine, and where they come from. */
  outside: Connected
  providers: Provider[]
  downloads: Record<string, Download>
  engine: EngineStatus
  meter: Meter | null
  sessions: Session[]
  open: string | null
  messages: Record<string, Message[]>
  grids: Record<string, LockGrid>
  /** What fills the window of each session, as far as it is known. */
  context: Record<string, ContextUse>
  /** Output of commands that are running now. */
  live: Record<string, string>
  terminal: boolean
  /** The AI's browser, and what it does with pages and programs right now. */
  control: ControlStatus | null
  phones: PhoneStatus | null
  /** Teams by the top folder of their project, as far as somebody looked. */
  teams: Record<string, TeamView>
  /** Messages from phones that haven't reached a model yet. */
  waiting: WaitingMessage[]
  /** The tasks that run at set times. */
  schedules: Schedule[]
  /** Who the user can talk to. The first one is always there. */
  bots: Bot[]
  /** What the AI keeps across all chats, the newest first. */
  facts: Fact[] | null
  web: WebStatus | null
  profiles: Profiles | null
  /** Measurements, the trial and what was found. */
  better: BetterState | null
  /** The accounts at other services that the AI could use. */
  services: AccountService[]
}
const BLANK: Start = { kind: 'chat', folder: null, change: {} }
export const useApp = create<State>(() => ({
  ready: false, connected: false, problem: null, notice: null, offer: null, bad: false, screen: 'chat', deep: null, menu: false, panel: localStorage.getItem('panel') !== 'closed', start: BLANK, settings: null, hardware: null, catalog: [], models: [], engines: { best: null, installed: [], special: [] }, outside: { connections: [], models: [], groups: [] }, providers: [], downloads: {},
  engine: { state: 'stopped', modelId: null, contextTokens: null, backend: null, fit: null }, meter: null, sessions: [], open: null, messages: {}, grids: {}, context: {}, live: {}, terminal: false, control: null, phones: null, teams: {}, facts: null, web: null, services: [], profiles: null, better: null, waiting: [], schedules: [], bots: [],
}))
/** Only these parts of the state. A screen that listens to everything is drawn again with every word a model writes. */
export function useParts<K extends keyof State>(...keys: K[]): Pick<State, K> { return useApp(useShallow((s) => Object.fromEntries(keys.map((k) => [k, s[k]])) as unknown as Pick<State, K>)) }
/** Somebody else than the first one. */
export const useBot = (id: string | undefined): Bot | undefined => useApp((s) => (id ? s.bots.find((b) => b.id === id && b !== s.bots[0]) : undefined))
/** Whether the ring of the logo turns: the app starts, a model loads, or an answer is on its way. */
export const isLoading = (s: State): boolean => ((!s.ready || !s.connected) && !s.problem) || s.engine.state === 'starting' || s.sessions.some((x) => x.state === 'answering')
const set = useApp.setState
const get = useApp.getState

/** Runs something that may fail and shows the reason in the window instead of losing it. */
export async function attempt<T>(run: () => Promise<T>): Promise<T | undefined> {
  try { return await run() } catch (e) { notify(wrong(e), null, true); return undefined }
}
/** A few words about what was just done. `bad`: something went wrong, so it stays longer. Whoever shows it takes it away again. */
export function notify(text: string, offer: State['offer'] = null, bad = false): void { set({ notice: said(text), offer, bad }) }

/** What differs between the desk and the phone app. The phone brings its own. */
export const ways = {
  say: async (sessionId: string, text: string, files: string[] = []): Promise<void> => { await client.ask('chat.send', { sessionId, text, ...(files.length ? { files } : {}) }) },
  open: (id: string): Promise<void> => openSession(id),
  /** A new chat with one of the bots. null: the first one. */
  meet: (b: Bot | null): void => withBot(b),
  /** The words in the message box of a chat that are not sent yet. */
  draft: { read: (id: string): string => useWords.getState()[id] ?? '', write: (id: string, text: string): void => writeWords(id, text) },
  /** Something lies over everything until the returned function is called. The back button of a phone closes it. */
  over: (_close: () => void): (() => void) => () => {},
  /** Keeps the screen on, for as long as a talk needs it. */
  awake: (_on: boolean): void => {},
  /** Everything about the door for phones, which a phone may not see. */
  door: true,
}

export async function load(): Promise<void> {
  const [settings, sessions, models, catalog, engine, downloads, outside, providers, control] = await Promise.all([client.ask('settings.get'), client.ask('sessions.list'), client.ask('models.installed'), client.ask('catalog.list'), client.ask('engine.status'), client.ask('downloads.list'), client.ask('connections.list'), client.ask('connections.providers'), client.ask('control.status')])
  followLanguage(settings.language)
  set({ settings, sessions, models, catalog, engine, outside, providers, control, downloads: Object.fromEntries(downloads.map((d) => [d.id, d])), ready: true, problem: null })
  void client.ask('hardware.get').then((hardware) => set({ hardware })).catch((e: unknown) => notify(wrong(e), null, true))
  void refreshEngines()
  void client.ask('web.status').then((web) => set({ web }), () => {})
  void client.ask('services.list').then((services) => set({ services }), () => {})
  void refreshBetter()
  void client.ask('schedules.list').then((schedules) => set({ schedules }), () => {})
  void client.ask('bots.list').then((bots) => set({ bots }), () => {})
  void client.ask('memory.list').then((facts) => set({ facts }), () => {})
  void client.ask('phones.waiting').then((waiting) => set({ waiting }), () => {})
  if (ways.door) void client.ask('phones.status').then((phones) => set({ phones })).catch((e: unknown) => notify(wrong(e), null, true))
  const open = get().open
  if (open && ways.door) await openSession(open)
}
export async function refreshEngines(): Promise<void> {
  const { best, installed } = await client.ask('engines.available')
  const special = (e: InstalledEngine): boolean => e.engine === 'ik_llama.cpp'
  set({ engines: { best, installed: installed.filter((e) => !special(e)), special: installed.filter(special) } })
}
/** What is on this computer decides what a profile misses and what a suggestion still has to fetch. */
async function refreshBetter(): Promise<void> { await Promise.all([client.ask('profiles.list').then((profiles) => set({ profiles }), () => {}), client.ask('better.get').then((better) => set({ better }), () => {})]) }
export async function refreshModels(): Promise<void> {
  set({ models: await client.ask('models.installed') })
}
export async function refreshGrid(modelId: string): Promise<void> {
  const grid = await client.ask('tuning.locks', { modelId })
  set((s) => ({ grids: { ...s.grids, [modelId]: grid } }))
}

/** What was known about windows and prices of the models outside is no longer true. */
export function forgetGrids(): void { set((s) => ({ grids: Object.fromEntries(Object.entries(s.grids).filter(([id]) => !id.startsWith('@'))) })) }

/** How many chats besides the open one stay at hand. */
const KEPT = 5
const opening = new Map<string, object>()
export async function openSession(id: string): Promise<void> {
  set({ open: id, screen: 'chat', deep: null, menu: false })
  // The messages are put in place as soon as they are here: a piece that came between would be lost.
  const turn = {}
  opening.set(id, turn)
  try {
    const [messages, use] = await Promise.all([
      client.ask('sessions.messages', { id }).then((all) => {
        if (opening.get(id) === turn) set((s) => ({ messages: { ...s.messages, [id]: all } }))
        return all
      }),
      client.ask('sessions.context', { id }),
    ])
    if (opening.get(id) !== turn) return
    // Chats that were looked at a while ago are asked for again, so a long day doesn't fill the memory. One that is answering stays.
    const old = ways.door ? Object.keys(get().messages).filter((x) => x !== get().open && x !== id && !get().sessions.some((s) => s.id === x && s.state !== 'idle')).slice(0, -KEPT) : []
    set((s) => ({ messages: { ...Object.fromEntries(Object.entries(s.messages).filter(([x]) => x !== id && !old.includes(x))), [id]: s.messages[id] ?? messages }, ...(use ? { context: { ...s.context, [id]: use } } : {}) }))
  } finally { if (opening.get(id) === turn) opening.delete(id) }
}
/** Goes to the chat or to a topic of the settings, and there to a page below it. */
/** What went wrong belongs to the page it happened on, and goes when one leaves. */
const left = (bad: boolean): { notice?: null; bad?: false } => (bad ? { notice: null, bad: false } : {})
export const go = (screen: Screen, deep: string | null = null): void => set((s) => ({ screen, deep, menu: false, ...left(s.bad) }))
/** To a page below the topic that is open, and back. */
export const into = (deep: string): void => set((s) => ({ deep, ...left(s.bad) }))
/** One step back: from a service to the list of services, and from there to the topic. */
export const up = (): void => set(({ deep, bad }) => ({ deep: deep?.includes('/') ? deep.slice(0, deep.lastIndexOf('/')) : null, ...left(bad) }))
export function showPanel(panel: boolean): void { set({ panel }); localStorage.setItem('panel', panel ? 'open' : 'closed') }

/** The start page. Nothing is saved until something is sent. */
export const newChat = (start: Partial<Start> = {}): void => set({ open: null, screen: 'chat', deep: null, menu: false, start: { ...BLANK, ...start } })
/** The same start page with somebody else. What the bot has set, such as its model, stands there and can still be changed. */
export function withBot(b: Bot | null, kind: SessionKind = 'chat', folder: string | null = null): void {
  const unkept = get().start.unkept && kind === 'chat' ? { unkept: true as const } : {}
  if (!b) return newChat({ kind, folder, ...unkept })
  const model = b.modelId && [...get().models.map((m) => m.id), ...get().outside.models.map((m) => m.id)].includes(b.modelId) ? b.modelId : null
  newChat({ kind, folder, ...unkept, botId: b.id, change: { ...(model ? { modelId: model } : {}), ...(b.effort ? { effort: b.effort } : {}), ...(b.tools.includes('web') ? {} : { web: false }) } })
}
/** Makes the chat that the start page describes, and opens it. */
export async function beginSession(): Promise<Session | undefined> {
  const { kind, folder, botId, change: { modelId, ...all } } = get().start, unkept = get().start.unkept && kind === 'chat' && !folder
  // Accounts and plans need what such a chat doesn't have.
  const { services: _, planning: __, permission: ___, ...words } = all, rest = unkept ? words : all
  return attempt(async () => {
    let session = await client.ask('sessions.create', { kind, ...(folder ? { folder } : {}), ...(modelId ? { modelId } : {}), ...(botId ? { botId } : {}), ...(unkept ? { unkept } : {}) })
    // Only what the user picked is no longer picked by the app.
    if (modelId && rest.effort === undefined && !rest.pair) session = await client.ask('sessions.update', { id: session.id, auto: { effort: true } })
    if (Object.keys(rest).length) session = await client.ask('sessions.update', { id: session.id, ...rest })
    await openSession(session.id)
    set({ start: BLANK })
    return session
  })
}
/** Asks for a folder and begins with work in it. */
export async function openFolder(): Promise<void> {
  await attempt(async () => { const folder = await window.bridge.pick('folder'); if (folder) newChat({ kind: 'work', folder }) })
}
export async function saveSettings(change: Partial<Settings>): Promise<void> {
  await attempt(async () => {
    const settings = await client.ask('settings.set', change)
    set({ settings, grids: {} })
  })
}

function change(sessionId: string, how: (list: Message[]) => Message[]): void {
  set((s) => {
    const list = s.messages[sessionId]
    return list ? { messages: { ...s.messages, [sessionId]: how(list) } } : s
  })
}
function onEvent(e: AppEvent): void {
  change(e.sessionId, (list) => {
    const now = applyEvent(list, e)
    if (now.length === list.length && e.type !== 'answer.started') {
      keepPrompts(list, now)
      if (e.type !== 'answer.changed') keepLastChanges(list, now)
      if (!((e.type === 'tool.done' || e.type === 'answer.done') && e.web)) keepPages(list, now)
    }
    return now
  })
  if (e.type === 'tool.done') set((s) => { const { [e.callId]: _, ...live } = s.live; return { live } })
  // What comes back is not in the event, so it is asked for.
  if ((e.type === 'session.returned' || e.type === 'answer.picked') && get().messages[e.sessionId]) void attempt(async () => { const messages = await client.ask('sessions.messages', { id: e.sessionId }); set((s) => s.messages[e.sessionId] ? { messages: { ...s.messages, [e.sessionId]: messages } } : s) })
  if (e.type === 'session.deleted') {
    const id = e.sessionId
    opening.delete(id)
    forgetChanging(id)
    set((s) => {
      const { [id]: _, ...messages } = s.messages, { [id]: __, ...context } = s.context
      return { messages, context, open: s.open === id ? null : s.open }
    })
  }
}

/** Takes in what the service tells by itself. */
export function listen(): void {
  // Words arrive many times per second. They are gathered and shown at most 20 times per second: the eye sees no difference, and the computer has more left for the model.
  const waiting = new Map<string, { sessionId: string; messageId: string; text: string; thinking: string; again?: boolean; held?: 'checking' | 'anew'; at?: number | undefined; thoughtAt?: number | undefined }>()
  let frame: ReturnType<typeof setTimeout> | undefined
  const flush = (): void => {
    clearTimeout(frame); frame = undefined
    for (const d of waiting.values()) change(d.sessionId, (list) => {
      const now = list.map((m) => (m.id === d.messageId && m.state === 'streaming' ? applyDelta(m, d) : m))
      keepPrompts(list, now); keepPages(list, now); keepLastChanges(list, now)
      return now
    })
    waiting.clear()
  }
  client.on('answer.delta', (d) => {
    const w = waiting.get(d.messageId) ?? { sessionId: d.sessionId, messageId: d.messageId, text: '', thinking: '' }
    // Another model of the group begins this step from the start. What the first one wrote no longer counts, also not what still waits here.
    if (d.again) { w.again = true; w.text = ''; w.thinking = '' }
    w.at = d.at; w.thoughtAt = d.thoughtAt
    w.text += d.text ?? ''
    w.thinking += d.thinking ?? ''
    if (d.held) w.held = d.held
    waiting.set(d.messageId, w)
    frame ??= setTimeout(flush, 50)
  })
  client.on('event', (e) => {
    if (e.type.startsWith('answer.') && e.type !== 'answer.started') flush()
    if (e.type === 'session.deleted') for (const [id, d] of waiting) if (d.sessionId === e.sessionId) waiting.delete(id)
    onEvent(e)
  })
  client.on('context', ({ sessionId, ...use }) => set((s) => ({ context: { ...s.context, [sessionId]: use } })))
  client.on('tool.output', (o) => set((s) => ({ live: { ...s.live, [o.callId]: ((s.live[o.callId] ?? '') + o.text).slice(-8_000) } })))
  // One that didn't change stays the same object, so nothing that shows it is drawn again.
  client.on('sessions', (now) => set((s) => { const had = new Map(s.sessions.map((x) => [x.id, x])); return { sessions: now.map((x) => { const old = had.get(x.id); return old && JSON.stringify(old) === JSON.stringify(x) ? old : x }) } }))
  client.on('engine', (engine) => set({ engine }))
  client.on('settings', (settings) => { followLanguage(settings.language); set({ settings }) })
  client.on('connections', (outside) => set({ outside }))
  client.on('control', (control) => set({ control }))
  client.on('meter', (meter) => set({ meter }))
  client.on('download', (d) => {
    set((s) => { const { [d.id]: _, ...others } = s.downloads; return { downloads: d.state === 'cancelled' ? others : { ...others, [d.id]: d } } })
    if (d.state === 'done') { void refreshModels(); void refreshEngines(); void refreshBetter() }
  })
  client.on('team', (v) => set((s) => ({ teams: { ...s.teams, [v.folder]: v } })))
  client.on('phones', (phones) => set({ phones }))
  client.on('waiting', (waiting) => set({ waiting }))
  client.on('schedules', (schedules) => set({ schedules }))
  client.on('bots', (bots) => set({ bots }))
  client.on('memory', (facts) => set({ facts }))
  client.on('web', (web) => set({ web }))
  client.on('services', (services) => set({ services }))
  client.on('profiles', (profiles) => set({ profiles }))
  client.on('better', (better) => set({ better }))
}

export function begin(): void {
  listen()
  client.onState = (connected) => { set({ connected }); if (connected) load().catch((e: unknown) => set({ problem: wrong(e) })) }
  client.connect().catch((e: unknown) => set({ problem: wrong(e) }))
  window.bridge.onServiceRestart(() => { client.connect().catch(() => {}) })
}
