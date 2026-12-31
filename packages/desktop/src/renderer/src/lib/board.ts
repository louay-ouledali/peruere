import { LIVE_LIMITS, SIDE_LIMITS, type Here, type SidePart } from '@app/shared'
import { create } from 'zustand'
import { client } from './client.ts'
import { EVERYWHERE, filesOf, nameOf, pinned, retimed, thingsOf, unpinned, useShelf, wordsOf, type Is, type Thing } from './shelf.ts'
import { followLive } from './live.ts'
import { followRing } from './ring.ts'
import { hasSide, showSide } from './side.ts'
import { useNotes } from './notes.ts'
import { useApp } from './store.ts'
import { onWindowShown, windowShown } from './shown.ts'

/** What the AI can look at beside a chat. Each picture of a group counts by itself, so it can look at one of them. */
export function partsOf(t: Thing, note: string | null): SidePart[] {
  if (t.is.kind === 'live') {
    const { live } = t.is, name = (t.name ?? nameOf(t.is)).slice(0, live.kind === 'countdown' ? LIVE_LIMITS.countdownName : SIDE_LIMITS.name)
    return [{ id: t.id, kind: 'live', name, live }]
  }
  const name = (t.name ?? nameOf(t.is)).slice(0, SIDE_LIMITS.name) || 'Without a name', files = filesOf(t.is), text = (t.is.kind === 'note' ? note ?? '' : wordsOf(t.is)).slice(0, SIDE_LIMITS.text)
  if (files.length) return files.map((f) => ({ id: files.length === 1 ? t.id : `${t.id} ${f.id}`, kind: f.kind === 'picture' ? 'picture' as const : 'file' as const, name: (t.is.kind === 'drawing' ? name : t.name ?? f.name).slice(0, SIDE_LIMITS.name) || name, fileId: f.id }))
  if (t.is.kind === 'link') return [{ id: t.id, kind: 'link', name, url: t.is.url.slice(0, SIDE_LIMITS.url) }]
  return [{ id: t.id, kind: t.is.kind === 'plan' ? 'plan' : t.is.kind === 'note' ? 'note' : 'text', name, text }]
}
/** What the AI put there, as the side keeps it. */
async function isOf(p: SidePart): Promise<Is | null> {
  if (p.url) return { kind: 'link', url: p.url, title: p.name }
  if (p.fileId) { const { file } = await client.ask('files.look', { id: p.fileId }); return file.kind === 'picture' ? { kind: 'pictures', files: [file] } : { kind: 'file', file } }
  return p.text ? { kind: 'text', text: p.text } : null
}

export const useHere = create<Record<string, Here>>(() => ({}))

/** Tells the core what stands beside the open chat, keeps what the AI puts there, and hears what goes on in its folder. */
export function followBoard(): void {
  if (!hasSide()) return
  followLive(); followRing()
  // Only the chat that is open is told. Another one hears it when it is opened, so live parts, which stand beside all of them, make no work for the rest.
  let clock: ReturnType<typeof setTimeout> | undefined, told = '', newest = 0
  const tell = async (): Promise<void> => {
    const { open } = useApp.getState(), turn = ++newest
    if (!open) return
    const parts: SidePart[] = []
    for (const t of thingsOf(open)) { const note = t.is.kind === 'note' && t.is.id ? await client.ask('notes.get', { id: t.is.id }).then((n) => ({ title: n.title, text: n.text }), () => null) : null; parts.push(...partsOf(note ? { ...t, name: note.title } : t, note?.text ?? null)) }
    const now = JSON.stringify([open, parts])
    // Reading a note takes a moment, and what stands there may have changed meanwhile.
    if (now === told || turn !== newest || useApp.getState().open !== open) return
    await client.ask('side.tell', { sessionId: open, parts: parts.slice(0, SIDE_LIMITS.parts) })
    told = now
  }
  const soon = (): void => { clearTimeout(clock); clock = setTimeout(() => void tell().catch(() => {}), 250) }
  let watching: string | null = null, folder: string | null = null, turn = 0
  const look = (refresh = false): void => {
    const { connected, screen, open, sessions } = useApp.getState()
    const next = connected && screen === 'chat' && windowShown() ? sessions.find((s) => s.id === open) : undefined
    const id = next?.folder ? next.id : null, root = next?.folder ?? null
    if (id === watching && root === folder && !(id && refresh)) return
    watching = id; folder = root
    const mine = ++turn
    if (connected) void client.ask('work.watch', { sessionId: id }).then((h) => {
      if (id && h && mine === turn) useHere.setState({ [id]: h })
    }, () => {})
  }
  onWindowShown(() => look())
  useApp.subscribe((now, before) => {
    if (now.open !== before.open) soon()
    if (now.connected && !before.connected) { told = ''; soon() }
    if (now.open !== before.open || now.sessions !== before.sessions || now.screen !== before.screen || now.connected !== before.connected) {
      const refresh = now.sessions !== before.sessions && watching !== null && now.sessions.find((s) => s.id === watching)?.state !== before.sessions.find((s) => s.id === watching)?.state
      look(refresh)
    }
    // A reminder can be changed, paused or removed anywhere in the app. Its countdown follows it, and one that has rung stays as long as its reminder.
    if (now.schedules !== before.schedules) for (const t of useShelf.getState()[EVERYWHERE] ?? []) {
      if (t.is.kind !== 'live' || t.is.live.kind !== 'countdown') continue
      const { scheduleId, until, from } = t.is.live, s = now.schedules.find((x) => x.id === scheduleId), name = s?.task.slice(0, LIVE_LIMITS.countdownName) ?? ''
      const far = !!s?.next && (s.when.kind !== 'once' || Date.parse(s.next) - Date.now() > LIVE_LIMITS.countdown)
      if (!s || far || (!s.next && Date.parse(until) > Date.now() + 1_000)) unpinned(EVERYWHERE, t.id)
      else if (s.next && s.next !== until) retimed(t.id, { kind: 'countdown', scheduleId, from: new Date().toISOString(), until: s.next }, name)
      else if (name !== t.name) retimed(t.id, { kind: 'countdown', scheduleId, from, until }, name)
    }
  })
  useShelf.subscribe(soon); useNotes.subscribe(soon)
  client.on('work.here', ({ sessionId, ...here }) => { if (sessionId === watching && here.folder === folder) { turn++; useHere.setState({ [sessionId]: here }) } })
  client.on('event', (e) => {
    if (e.type === 'session.deleted') useHere.setState((s) => { const { [e.sessionId]: _, ...rest } = s; return rest }, true)
  })
  client.on('side.pin', ({ sessionId, part }) => {
    const keep = (is: Is | null): void => {
      if (is && pinned(sessionId, { id: part.id, place: 'side', is, by: 'ai', name: part.name })) showSide(sessionId, part.id)
    }
    if (part.kind === 'live') { if (part.live) keep({ kind: 'live', live: part.live }); return }
    void isOf(part).then(keep, () => {})
  })
  client.on('side.unpin', ({ sessionId, id }) => {
    const part = useShelf.getState()[EVERYWHERE]?.find((t) => t.id === id)
    // The core takes the old values away just before sending their replacement.
    if (part?.is.kind === 'live' && part.is.live.kind === 'values') setTimeout(() => unpinned(sessionId, id), 100)
    else unpinned(sessionId, id)
  })
  soon(); look()
}
