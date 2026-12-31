/** Pictures of the page of a work from before and after an answer that changed files. They are kept only while the app is open. */
import { create } from 'zustand'
import { localPlace, type Here, type Session } from '@app/shared'

/** For each chat. The oldest go first. */
export const PAIRS = 20
/** A server that builds the page again needs a moment after the last change. */
const SETTLE = 1_200

export interface Pair { url: string; before: string; after: string }
export interface Sight {
  here(chat: string): Promise<Here>
  /** A picture of the page at this address, or null. */
  take(url: string): Promise<string | null>
  wait(ms: number): Promise<void>
}

/** The address of the first page of this work that runs on this computer. */
export const pageOf = (here: Here): string | null => here.running.find((r) => r.url && localPlace(r.url))?.url ?? null
const filesOf = (here: Here): string => JSON.stringify(here.changed.map((f) => [f.path, f.at, f.how]))

export const useChanging = create<Record<string, Pair[]>>(() => ({}))
const held = new Map<string, Promise<{ url: string; files: string; before: string } | null>>()

/** An answer begins. The picture is taken now, so it is from before the first change. */
export function begin(chat: string, sight: Sight): void {
  held.set(chat, (async () => {
    const here = await sight.here(chat), url = pageOf(here), before = url ? await sight.take(url) : null
    return url && before ? { url, files: filesOf(here), before } : null
  })().catch(() => null))
}

/** The answer is over. Two pictures count when files changed in between and the page looks different. */
export async function end(chat: string, sight: Sight): Promise<void> {
  const mine = held.get(chat)
  if (!mine) return
  // Forgotten meanwhile, or the next answer has begun.
  const gone = (): boolean => held.get(chat) !== mine
  try {
    const was = await mine
    if (!was || gone()) return
    if (filesOf(await sight.here(chat)) === was.files) return
    if (gone()) return
    await sight.wait(SETTLE)
    if (gone()) return
    const after = await sight.take(was.url)
    if (!after || after === was.before || gone()) return
    useChanging.setState((s) => ({ [chat]: [...(s[chat] ?? []), { url: was.url, before: was.before, after }].slice(-PAIRS) }))
  } catch { /* without a picture there is nothing to show */ } finally { if (!gone()) held.delete(chat) }
}

export function dropCaptures(): void { held.clear() }

export function forget(chat: string): void {
  held.delete(chat)
  useChanging.setState((s) => { const { [chat]: _, ...rest } = s; return rest }, true)
}

/** Captures start on the open chat and can finish after the reader leaves. */
export function follow(now: { sessions: Session[]; open: string | null }, before: { sessions: Session[] }, sight: Sight): void {
  if (now.sessions === before.sessions) return
  const had = new Map(before.sessions.map((s) => [s.id, s])), has = new Set(now.sessions.map((s) => s.id))
  for (const s of before.sessions) if (!has.has(s.id)) forget(s.id)
  for (const s of now.sessions) {
    const old = had.get(s.id)
    if (!old || s.kind !== 'work' || (old.state === 'idle') === (s.state === 'idle')) continue
    if (s.state === 'idle') void end(s.id, sight); else if (s.id === now.open) begin(s.id, sight)
  }
}
