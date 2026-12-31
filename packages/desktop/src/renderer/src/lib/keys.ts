import { create } from 'zustand'
import { client } from './client.ts'
import { copyText } from './copy.ts'
import { openFind } from './find.ts'
import { openInside } from './inside.ts'
import { closeSide, hasSide, openFile, openSide, useSide } from './side.ts'
import { attempt, go, newChat, notify, showPanel, useApp } from './store.ts'

/** The overview of the keys. */
export const useKeyList = create<{ open: boolean }>(() => ({ open: false }))
/** The message that is about to be changed, asked for from outside of it. */
export const useEditing = create<{ id: string | null }>(() => ({ id: null }))

type Press = Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'>
export interface Key { /** As it stands on the keyboard, parted by blanks. */ keys: string; says: string; /** Missing: something else listens to it, and it is only told here. */ run?: () => unknown }
const chat = (): boolean => useApp.getState().screen === 'chat'
/** The chat above or below in the list, as it stands there. */
function next(by: 1 | -1): void {
  const rows = [...document.querySelectorAll<HTMLElement>('.panel .session')], at = rows.findIndex((r) => r.classList.contains('on')), to = rows[at < 0 ? (by > 0 ? 0 : rows.length - 1) : at + by]
  if (!to) return
  to.querySelector<HTMLElement>('.session-open')?.click(); to.scrollIntoView({ block: 'nearest' })
}
/** The list of the files with the hand in its field. Without a project the search over everything opens. */
function findInProject(): void {
  const { open, sessions } = useApp.getState()
  if (!chat() || !hasSide() || !open || !sessions.find((s) => s.id === open)?.folder) return openFind()
  openFile(open, null); setTimeout(() => document.querySelector<HTMLInputElement>('.reader > .field')?.select(), 60)
}
const last = (role: 'user' | 'assistant'): { id: string; text: string } | undefined => { const { open, messages } = useApp.getState(); return open ? messages[open]?.findLast((m) => m.role === role && !!m.text) : undefined }
/** Opens the last message to be changed. false: there is none, or the AI still works. */
export function editLast(): boolean {
  const { open, sessions } = useApp.getState(), m = last('user')
  if (!m || sessions.find((s) => s.id === open)?.state !== 'idle') return false
  useEditing.setState({ id: m.id }); return true
}
/** Every key of the window, in the order of the overview. What stands here with `run` works, so the overview can't tell something else. */
export const KEYS: { name: string; keys: Key[] }[] = [
  { name: 'Everywhere', keys: [
    { keys: 'Ctrl K', says: 'Find anything', run: () => openFind() }, { keys: 'Ctrl F', says: 'Find in this chat, file or page', run: () => { if (chat()) openInside() } }, { keys: 'Ctrl Shift F', says: 'Find in the project', run: () => findInProject() }, { keys: 'Ctrl N', says: 'New chat', run: () => newChat() }, { keys: 'Ctrl Shift N', says: 'New work', run: () => newChat({ kind: 'work' }) },
    { keys: 'Tab', says: 'The menu' }, { keys: 'Ctrl ,', says: 'Settings', run: () => go('look') }, { keys: 'Escape', says: 'Back' }, { keys: 'F1', says: 'These keys', run: () => useKeyList.setState((s) => ({ open: !s.open })) },
  ] },
  { name: 'Chats', keys: [
    { keys: 'Alt ↑', says: 'The chat above', run: () => { if (chat()) next(-1) } }, { keys: 'Alt ↓', says: 'The chat below', run: () => { if (chat()) next(1) } },
    { keys: 'Ctrl B', says: 'Show or hide the chats', run: () => { if (chat()) showPanel(!useApp.getState().panel) } }, { keys: 'Ctrl J', says: 'Show or hide the side', run: () => { if (chat() && hasSide()) { if (useSide.getState().open) closeSide(); else openSide() } } },
    { keys: 'Ctrl .', says: 'Stop the answer', run: () => { const { open, sessions } = useApp.getState(); if (open && sessions.find((s) => s.id === open)?.state !== 'idle') void attempt(() => client.ask('chat.stop', { sessionId: open })) } },
    { keys: 'Ctrl Shift C', says: 'Copy the last answer', run: () => { const m = chat() && last('assistant'); if (m) void attempt(async () => { await copyText(m.text); notify('The last answer is copied.') }) } },
  ] },
  { name: 'Message', keys: [{ keys: 'Enter', says: 'Send' }, { keys: 'Shift Enter', says: 'New line' }, { keys: '↑', says: 'Change your last message' }, { keys: 'Ctrl Shift L', says: 'Clean up what is written' }, { keys: 'Ctrl Shift P', says: 'Make it a prompt' }, { keys: 'Ctrl Shift Z', says: 'Back to your own words' }, { keys: '/', says: 'Your prompts' }, { keys: '@', says: 'A file' }] },
]
const SIGN: Record<string, string> = { '↑': 'arrowup', '↓': 'arrowdown' }
/** Whether exactly these keys are held. A sign that needs Shift on some keyboards is still that sign. */
export function isPressed(keys: string, e: Press): boolean {
  const all = keys.split(' '), key = all.at(-1)!, want = (k: string): boolean => all.includes(k)
  return e.key.toLowerCase() === (SIGN[key] ?? key.toLowerCase()) && e.ctrlKey === want('Ctrl') && e.altKey === want('Alt') && !e.metaKey && (e.shiftKey === want('Shift') || /^[.,/]$/.test(key))
}
export const pressed = (e: Press): Key | undefined => KEYS.flatMap((g) => g.keys).find((k) => k.run && isPressed(k.keys, e))
