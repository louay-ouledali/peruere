import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { can } from './can.ts'
import type { Pointed, SideFound, SidePages, SidePlace } from '@app/shared'

const side = {
  pages: (): Promise<SidePages> => ipcRenderer.invoke('side-pages'),
  /** Goes to an address, in this tab or a new one. False when it is no web address. */
  open: (text: string, id?: string): Promise<boolean> => ipcRenderer.invoke('side-open', text, id),
  /** null while something else lies there or nobody looks. */
  place: (place: SidePlace | null): void => ipcRenderer.send('side-place', place),
  press: (what: 'fresh' | 'choose' | 'close' | 'back' | 'forward' | 'reload' | 'yes' | 'no' | 'leave', id = ''): void => ipcRenderer.send('side-press', what, id),
  /** Waits until the user clicks on something in the page. `leave` ends it. */
  point: (id: string, picture: boolean): Promise<Pointed | null> => ipcRenderer.invoke('side-point', id, picture),
  /** A picture of the tab that shows this page of this computer. null: no tab shows it. */
  picture: (url: string): Promise<string | null> => ipcRenderer.invoke('side-picture', url),
  /** Looks for words in a page. Empty: the marks go away. */
  find: (id: string, words: string, how: 'first' | 'next' | 'before' = 'first'): void => ipcRenderer.send('side-find', id, words, how),
  onFound: (run: (what: SideFound) => void): (() => void) => { const hear = (_: unknown, what: SideFound): void => run(what); ipcRenderer.on('side-found', hear); return () => { ipcRenderer.off('side-found', hear) } },
  /** Ctrl F was pressed in the page. */
  onSeek: (run: () => void): void => { ipcRenderer.on('side-seek', () => run()) },
  onPages: (run: (pages: SidePages) => void): (() => void) => { const hear = (_: unknown, pages: SidePages): void => run(pages); ipcRenderer.on('side-pages', hear); return () => { ipcRenderer.off('side-pages', hear) } },
}
const name = {
  /** The sign beside the clock. null: the microphone is closed. */
  sign: (phrase: string | null): void => ipcRenderer.send('name-sign', phrase),
  /** It was called: the window comes to the front. */
  called: (): void => ipcRenderer.send('name-called'),
  onAway: (run: (away: boolean) => void): void => { ipcRenderer.on('name-away', (_, away: boolean) => run(away)) },
  onStop: (run: () => void): void => { ipcRenderer.on('name-stop', () => run()) },
}
const quick = {
  /** The key for the small window, or null for none. Says what is wrong with it, or nothing. */
  key: (key: string | null): Promise<string> => ipcRenderer.invoke('quick-key', key),
  onOpen: (run: (sessionId: string) => void): void => { ipcRenderer.on('quick-open', (_, id: string) => run(id)) },
}
/** Dictation in any program. The page has the microphone, so it listens, and says how it goes. */
/** Help with words in any program. `key` and `setKey` for the app's window, the rest for the small one. */
const rewrite = {
  key: (): Promise<string | null> => ipcRenderer.invoke('rewrite-key'),
  setKey: (key: string | null): Promise<string> => ipcRenderer.invoke('rewrite-set-key', key),
  state: (): Promise<{ text?: string; problem?: string; colours?: Record<string, string> }> => ipcRenderer.invoke('rewrite-state'),
  onState: (run: (state: { text?: string; problem?: string; colours?: Record<string, string> }) => void): void => { ipcRenderer.on('rewrite-state', (_, state: { text?: string; problem?: string; colours?: Record<string, string> }) => run(state)) },
  take: (text: string): void => ipcRenderer.send('rewrite-take', text),
  close: (): void => ipcRenderer.send('rewrite-close'),
}
/** Ask about what is on the screen. `key` and `setKey` for the app's window, the rest for the small one. */
const glance = {
  key: (): Promise<string | null> => ipcRenderer.invoke('glance-key'),
  setKey: (key: string | null): Promise<string> => ipcRenderer.invoke('glance-set-key', key),
  state: (): Promise<{ picture?: string; title?: string; region?: true; problem?: string; colours?: Record<string, string> }> => ipcRenderer.invoke('glance-state'),
  onState: (run: (state: { picture?: string; title?: string; region?: true; problem?: string; colours?: Record<string, string> }) => void): void => { ipcRenderer.on('glance-state', (_, state: { picture?: string; title?: string; region?: true; problem?: string; colours?: Record<string, string> }) => run(state)) },
  region: (): void => ipcRenderer.send('glance-region'),
  /** Shows the chat in the app. */
  open: (id: string): void => ipcRenderer.send('glance-open', id),
  close: (): void => ipcRenderer.send('glance-close'),
}
const dictate = {
  key: (key: string | null): Promise<string> => ipcRenderer.invoke('dictate-key', key),
  onPress: (run: (what: 'start' | 'finish' | 'drop') => void): void => { ipcRenderer.on('dictate', (_, what: 'start' | 'finish' | 'drop') => run(what)) },
  now: (now: { state: 'listening' | 'writing' | 'idle'; problem?: string }): void => ipcRenderer.send('dictate-now', now),
  loud: (loud: number): void => ipcRenderer.send('dictate-loud', loud),
  /** Writes the words where the cursor is. */
  put: (words: string): void => ipcRenderer.send('dictate-put', words),
}
/** A bot on the screen. The phone has none of this. */
const perch = {
  out: (botId: string): Promise<void> => ipcRenderer.invoke('perch-out', botId),
  back: (): Promise<void> => ipcRenderer.invoke('perch-back'),
  /** The bot that is out. */
  state: (): Promise<string | null> => ipcRenderer.invoke('perch-state'),
  onState: (run: (botId: string | null) => void): (() => void) => { const hear = (_: unknown, botId: string | null): void => run(botId); ipcRenderer.on('perch-is', hear); return () => { ipcRenderer.off('perch-is', hear) } },
  /** Something was pressed on the bot that lies in the app. */
  onGo: (run: (go: { to: string; id?: string }, botId: string) => void): void => { ipcRenderer.on('perch-go', (_, go: { to: string; id?: string }, botId: string) => run(go, botId)) },
}
export interface Look { colours: Record<string, string>; light: boolean; /** The colour of the logo, as #rrggbb. */ accent: string; /** Of the window, for the menus of Windows. */ language: 'en' | 'de' | 'fr' }
let shown = false
ipcRenderer.on('window-shown', (_, visible: boolean) => { shown = visible })
const seen = {
  now: (): boolean => shown,
  onChange: (run: () => void): (() => void) => { const hear = (): void => run(); ipcRenderer.on('window-shown', hear); return () => { ipcRenderer.off('window-shown', hear) } },
}
const may = can(process.platform, process.env)
const bridge = {
  /** Whether the window can be seen. A page on the phone knows that by itself. */
  shown: seen as typeof seen | undefined,
  service: (): Promise<{ port: number; key: string }> => ipcRenderer.invoke('service'),
  pick: (what: 'model' | 'folder' | 'profile' | 'bot' | 'chats' | 'whole' | 'document' | 'lora' | 'weights' | 'voice' | 'picture-part'): Promise<string | null> => ipcRenderer.invoke('pick', what),
  /** Where a file that was dropped onto the window lies. */
  pathOf: (file: File): string => webUtils.getPathForFile(file),
  /** Asks where a file should go. */
  saveAs: (name: string): Promise<string | null> => ipcRenderer.invoke('save-as', name),
  /** Opens a copy the service made. Says what went wrong, if something did. */
  openFile: (path: string): Promise<string> => ipcRenderer.invoke('open-file', path),
  /** Turns the ring of the logo in the taskbar. */
  loading: (on: boolean): void => ipcRenderer.send('loading', on),
  /** The colours of the theme, for what isn't part of the page: the frame of the window, the icon in the taskbar, the bar over other windows. */
  look: (look: Look): void => ipcRenderer.send('look', look),
  /** The pages beside the chat. The window draws them itself, over everything else, so it has to know where. */
  side: side as typeof side | null,
  /** Waiting for its name. The phone has none of this. */
  name: name as typeof name | null,
  /** A question from any program. The phone has none of this, and neither has a copy that only shows itself. */
  quick: (may.keys ? quick : undefined) as typeof quick | undefined,
  dictate: (may.keys ? dictate : undefined) as typeof dictate | undefined,
  // Both need the window in front, which the app can only find on Windows.
  rewrite: (process.platform === 'linux' ? undefined : rewrite) as typeof rewrite | undefined,
  glance: (process.platform === 'linux' ? undefined : glance) as typeof glance | undefined,
  perch: (may.perch ? perch : undefined) as typeof perch | undefined,
  onServiceRestart: (run: () => void): void => { ipcRenderer.on('service-restarted', () => run()) },
}
contextBridge.exposeInMainWorld('bridge', bridge)
export type Bridge = typeof bridge
