import type { StoreCard } from '@app/shared'
import { create } from 'zustand'
import { up as stepUp, useApp } from '@desk/lib/store.ts'
import { seek } from '@desk/lib/seek.ts'
import { native } from './native.ts'

export type Tab = 'chats' | 'models' | 'computer' | 'settings'
export type Page = { kind: 'store-offer'; card: StoreCard } | { kind: 'chat' } | { kind: 'terminal'; folder: string | null } | { kind: 'connections' | 'look' | 'team' | 'general' | 'voice' | 'permissions' | 'phone' | 'machine' | 'schedules' | 'store' | 'ready' | 'web' | 'services' | 'better' | 'memory' | 'bots' | 'news' }
interface Nav { tab: Tab; pages: Page[]; /** Which way the last step went, for the movement. */ way: 1 | -1 | 0 }
export const useNav = create<Nav>(() => ({ tab: 'chats', pages: [], way: 0 }))
/** Open sheets, the newest last. Back closes them before it leaves a page. */
const sheets: (() => void)[] = []
const tell = (): void => native.tell('back', { can: sheets.length > 0 || useNav.getState().pages.length > 0 || useNav.getState().tab !== 'chats' })
useNav.subscribe(tell)

export const nav = {
  tab: (tab: Tab): void => { if (tab === useNav.getState().tab || tab === 'chats') seek(''); useApp.setState({ deep: null }); useNav.setState({ tab, pages: [], way: 0 }) },
  home: (): void => { for (const s of [...sheets]) s(); useNav.setState({ tab: 'chats', pages: [], way: 0 }) },
  go: (p: Page): void => { useApp.setState({ deep: null }); useNav.setState((s) => ({ pages: [...s.pages, p], way: 1 })) },
  chat: (): void => { useApp.setState({ deep: null }); useNav.setState((s) => (s.pages.at(-1)?.kind === 'chat' ? s : { tab: 'chats', pages: [{ kind: 'chat' }], way: 1 })) },
  now: (): Page | undefined => useNav.getState().pages.at(-1),
  back: (): void => {
    // A large picture or map lies over everything, and only pages have them.
    const large = [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1)
    if (large) return large.close()
    const sheet = sheets.at(-1), { pages, tab } = useNav.getState()
    if (sheet) return sheet()
    if (pages.length) { if (pages.at(-1)!.kind === 'chat') useApp.setState({ open: null }); useNav.setState({ pages: pages.slice(0, -1), way: -1 }) }
    else if (tab !== 'chats') nav.tab('chats')
  },
  /** A sheet is open until the returned function is called. */
  sheet: (close: () => void): (() => void) => { sheets.push(close); tell(); return () => { const i = sheets.indexOf(close); if (i >= 0) sheets.splice(i, 1); tell() } },
}
// The desktop's screens name a place to go to. Here that is a tab or a page, and what lies below it closes with back like a sheet.
let up: (() => void) | null = null
useApp.subscribe((s, was) => {
  if (s.screen !== was.screen && s.screen !== 'chat') {
    const { screen, deep } = s
    if (screen === 'models' || screen === 'settings') nav.tab(screen)
    else if (screen === 'computer') { nav.tab(screen); if (deep) nav.go({ kind: 'machine' }) }
    else if (screen === 'programs' || screen === 'loras' || screen === 'voices') nav.tab('settings') // Kept programs run only at the computer, and pictures and voices are got there.
    else if (screen !== 'phone') { nav.tab('settings'); nav.go({ kind: screen }) }
    // The next one may be the same place again.
    return useApp.setState({ screen: 'chat', deep })
  }
  if (s.deep && !up) up = nav.sheet(stepUp)
  else if (!s.deep && up) { up(); up = null }
})
