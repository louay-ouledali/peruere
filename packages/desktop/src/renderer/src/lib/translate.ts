import { create } from 'zustand'
import { client } from './client.ts'
import { attempt } from './store.ts'

/** A translation below an answer. It belongs to the window and not to the chat, so the model never reads it again and the chat gets no longer. */
export interface Translated { /** null: nobody has said yet into which language. */ to: string | null; texts: string[]; /** How many pieces there will be. null: not known yet. */ of: number | null; busy: boolean }
export const useTranslated = create<{ all: Record<string, Translated> }>(() => ({ all: {} }))
const KEY = 'translate-to', MOST = 40
/** The language that was chosen last. */
const lastLanguage = (): string | null => { try { return localStorage.getItem(KEY) } catch { return null } }

function put(id: string, t: Translated | null): void {
  useTranslated.setState((s) => { const { [id]: _, ...rest } = s.all; return { all: t ? { ...Object.fromEntries(Object.entries(rest).slice(-MOST)), [id]: t } : rest } })
}
export const closeTranslation = (messageId: string): void => put(messageId, null)

/** From the menu. One that is there already stays, and the language is changed at its own place. */
export const beginTranslation = (sessionId: string, messageId: string): void => { if (!useTranslated.getState().all[messageId]) void translate(sessionId, messageId, lastLanguage()) }

/** Piece by piece, so the first words are there soon. Closing it or another language ends it before the next piece. */
export async function translate(sessionId: string, messageId: string, to: string | null, before: string[] = []): Promise<void> {
  if (!to) { put(messageId, { to, texts: [], of: null, busy: false }); return }
  try { localStorage.setItem(KEY, to) } catch { /* Then it is asked again next time. */ }
  let now: Translated = { to, texts: before, of: useTranslated.getState().all[messageId]?.of ?? null, busy: true }
  const step = (next: Partial<Translated>): void => { const t = { ...now, ...next }; put(messageId, t); now = t }, stands = (): boolean => useTranslated.getState().all[messageId] === now
  step({})
  await attempt(async () => {
    for (let part = before.length; now.of === null || part < now.of; part++) {
      const r = await client.ask('chats.translate', { sessionId, messageId, to, part })
      if (!stands()) return
      step({ texts: [...now.texts, r.text], of: r.parts })
    }
  })
  if (stands()) step({ busy: false })
}
