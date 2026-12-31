import { useRef, useState, type ReactNode } from 'react'
import { BRAND, type ChatFile } from '@app/shared'
import { client } from '../lib/client.ts'
import { upload } from '../lib/files.ts'
import { firstDay, appointments, calendarFile } from '../lib/ics.ts'
import { showNote } from '../lib/notes.ts'
import { atDesk, hasSide } from '../lib/side.ts'
import { attempt, go, notify, useApp } from '../lib/store.ts'
import type { PlanRow } from '../lib/written.ts'
import { Button, Switch } from './basics.tsx'
import { hands, saveAs } from './Files.tsx'
import { TimeField } from './TimeField.tsx'

/** Makes a file out of words and opens it with the program that belongs to it. Where there is none, it can be saved. */
async function out(sessionId: string, name: string, text: string, how: 'open' | 'save'): Promise<void> {
  const f: ChatFile = await upload(sessionId, new File([text], name, { type: 'text/plain' }), () => {}, new AbortController().signal)
  const phone = hands.find((h) => h.name === (how === 'open' ? 'Open' : 'Save')) ?? hands[0]
  if (!atDesk() && phone) { await phone.go(f); return }
  if (how === 'save') { if (await saveAs(f)) notify('Saved.'); return }
  const problem = await window.bridge.openFile((await client.ask('files.open', { id: f.id })).path)
  if (problem) notify('No program on this computer opens this kind of file.', { name: 'Save it instead', run: () => void attempt(() => saveAs(f)) })
}
const fileName = (s: string): string => s.replace(/[\\/:*?"<>|\n]/g, ' ').trim().slice(0, 80) || 'Plan'

/** Where a plan or a text can go. It opens in the card itself, so nothing lies over it. */
export function SaveTo({ sessionId, title: name, text, rows, onDone }: { sessionId: string; title: string; text: string; rows?: PlanRow[]; onDone: () => void }): ReactNode {
  const services = useApp((s) => s.services), on = (id: string): boolean => services.some((x) => x.id === id && x.state === 'on'), [title, setTitle] = useState(name), heads = rows?.filter((r) => r.head).length ?? 0
  const [day, setDay] = useState<string | null>(null), [time, setTime] = useState(''), [days, setDays] = useState(heads > 1), [busy, setBusy] = useState(false)
  const saving = useRef(false), saved = useRef<{ plan: string; cursor: number } | null>(null)
  const run = (what: () => Promise<unknown>): void => {
    if (saving.current) return
    saving.current = true
    setBusy(true)
    void attempt(async () => { await what(); onDone() }).finally(() => { saving.current = false; setBusy(false) })
  }
  const all = (): ReturnType<typeof appointments> => appointments(rows ?? [], { title: title.trim() || name, day: day!, ...(time ? { time } : {}), days })
  const keep = (service: 'google-calendar' | 'outlook-calendar', where: string): void => run(async () => {
    const events = all(), plan = JSON.stringify([service, sessionId, rows, events])
    const batch = saved.current?.plan === plan ? saved.current : { plan, cursor: 0 }
    saved.current = batch
    while (batch.cursor < events.length) {
      const a = events[batch.cursor]!
      await client.ask('services.keep', { service, title: a.title, text: a.text, start: a.time ? `${a.day} ${a.time}` : a.day })
      batch.cursor++
    }
    notify(`It is in ${where}.`)
  })
  if (day !== null) return (
    <form className="save-to when" onSubmit={(e) => { e.preventDefault(); if (day) run(() => out(sessionId, `${fileName(title)}.ics`, calendarFile(all(), { now: new Date(), id: () => crypto.randomUUID(), from: BRAND.name }), 'open')) }}>
      <label><span>Name</span><input className="field" type="text" maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
      <label><span>{days && heads > 1 ? 'First day' : 'Day'}</span><input className="field" type="date" required value={day} onChange={(e) => setDay(e.target.value)} /></label>
      <label><span>Time</span><TimeField none label="Time" value={time} onChange={setTime} /></label>
      {heads > 1 && <div className="save-days"><span>A day for each heading</span><Switch label="A day for each heading" on={days} onChange={setDays} /></div>}
      <p>{!time && 'Without a time it is for the whole day. '}{days && heads > 1 && `${heads} days, one after the other.`}</p>
      <div><Button small look="main" type="submit" disabled={busy || !day}>Open in my calendar</Button>
        {([['google-calendar', 'Google Calendar'], ['outlook-calendar', 'Outlook Calendar']] as const).filter(([id]) => on(id)).map(([service, where]) => <Button key={service} small disabled={busy || !day} onClick={() => keep(service, where)}>{where}</Button>)}
        <Button small look="quiet" onClick={() => setDay(null)}>Back</Button></div>
    </form>
  )
  const to = (service: 'notion' | 'google-files', where: string): void => run(async () => { await client.ask('services.keep', { service, title: name, text }); notify(`It is in ${where}.`) })
  return (
    <div className="save-to" role="group" aria-label="Save to">
      {rows && <Button small disabled={busy} onClick={() => setDay(firstDay(rows, new Date()))}>Calendar</Button>}
      <Button small disabled={busy} onClick={() => run(async () => { const n = await client.ask('notes.write', { text: `${name}\n\n${text}` }); notify('It is in your notes.', hasSide() ? { name: 'Open it', run: () => showNote(n.id) } : null) })}>Notes</Button>
      {on('notion') && <Button small disabled={busy} onClick={() => to('notion', 'Notion')}>Notion</Button>}
      {on('google-files') && <Button small disabled={busy} onClick={() => to('google-files', 'Google Drive')}>Google Drive</Button>}
      <Button small disabled={busy} onClick={() => run(() => out(sessionId, `${fileName(name)}.txt`, text, 'open'))}>Text editor</Button>
      <Button small disabled={busy} onClick={() => run(() => out(sessionId, `${fileName(name)}.md`, text, 'save'))}>File</Button>
      {!(on('notion') && on('google-files') && on('google-calendar')) && atDesk() && <button type="button" className="link" onClick={() => go('services')}>Connect Google or Notion</button>}
    </div>
  )
}
