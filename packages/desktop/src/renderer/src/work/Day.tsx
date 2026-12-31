import { useEffect, useState, type ReactNode } from 'react'
import { DAY_LIMITS, type Day, type DayEvent, type DayWork } from '@app/shared'
import { client } from '../lib/client.ts'
import { atDesk } from '../lib/side.ts'
import { attempt, openSession, useApp } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import { IconButton } from '../ui/Icons.tsx'
import { Ring } from '../ui/Ring.tsx'
import './day.css'

/** Asking for it makes the app read what is old, so use this only where the page is shown. */
export function useDay(): Day | null {
  const [is, setIs] = useState<Day | null>(null), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!connected) return
    let on = true
    const ask = (): void => { client.ask('day.get', {}).then((d) => { if (on) setIs(d) }, () => {}) }, off = client.on('day', setIs)
    ask()
    // A page that stays open goes along with the day.
    const timer = setInterval(() => { if (document.visibilityState === 'visible') ask() }, 10 * 60_000)
    return () => { on = false; clearInterval(timer); off() }
  }, [connected])
  return is
}
const clock = (iso: string): string => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
const dayOf = (iso: string): string => new Date(iso).toDateString()
const named = (d: Date): string => { const n = Math.round((new Date(d).setHours(12, 0, 0, 0) - new Date().setHours(12, 0, 0, 0)) / 86_400_000); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : d.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' }) }
/** What began before today and still goes on stands under today. */
function byDay(events: DayEvent[]): { key: string; name: string; all: DayEvent[] }[] {
  const out = new Map<string, { key: string; name: string; all: DayEvent[] }>(), today = new Date()
  for (const e of events) { const at = new Date(e.at) < today ? today : new Date(e.at), key = at.toDateString(); out.set(key, { key, name: named(at), all: [...out.get(key)?.all ?? [], e] }) }
  return [...out.values()]
}
const time = (e: DayEvent): string => (e.allDay ? 'All day' : dayOf(e.at) !== new Date().toDateString() && new Date(e.at) < new Date() ? `Until ${e.until ? clock(e.until) : ''}` : clock(e.at))

/** The page of the day. `onAsk` gets it in words for the message field, and the user sends it or not. Without a heading of its own. */
export function DayView({ onAsk }: { onAsk?: (text: string) => void }): ReactNode {
  const d = useDay(), [setting, setSetting] = useState(false), desk = atDesk(), none = !!d && !d.sources.length && !d.place
  // With nothing there yet, adding something is all there is to do. It stays open after the first one.
  useEffect(() => { if (none) setSetting(true) }, [none])
  if (!d) return null
  const w = d.weather, now = w?.days.find((x) => x.date === d.date), days = byDay(d.events), calendars = d.sources.some((s) => s.kind === 'calendar'), work = (name: string, all: DayWork[]): ReactNode => all.length > 0 && <section><h3>{name}</h3>{all.map((x, i) => (x.sessionId ? <button key={i} type="button" className="day-row" onClick={() => void attempt(() => openSession(x.sessionId!))}>{all.some((y) => y.at) && <time>{x.at ? clock(x.at) : ''}</time>}<span>{x.title}</span></button> : <div key={i} className="day-row">{all.some((y) => y.at) && <time>{x.at ? clock(x.at) : ''}</time>}<span>{x.title}</span></div>))}</section>
  const empty = none, bad = d.sources.filter((s) => s.problem)
  return (
    <div className="day-page">
      {empty && <p className="soft">Here is your day at a glance: your dates, the weather and the headlines you want to read. {desk ? 'Add a calendar, a feed or a place to begin.' : 'Add them on your computer.'}</p>}
      {w ? <p className="day-sky">{w.place}: {w.now.sky ? `${w.now.sky}, ` : ''}{w.now.degrees} °C{now ? `, today ${now.low} to ${now.high} °C${now.rain >= 0.5 ? `, ${Math.round(now.rain)} mm of rain` : ''}` : ''}</p> : d.weatherProblem && <p className="day-sky">{d.weatherProblem}</p>}
      {work('Waits for you', d.waits)}
      {days.map((x) => <section key={x.key}><h3>{x.name}</h3>{x.all.map((e, i) => <div key={i} className="day-row"><time>{time(e)}</time><span>{e.title}{e.where && <small>{e.where}</small>}</span></div>)}</section>)}
      {calendars && !d.events.length && !d.loading && <p className="soft">Nothing in the next seven days.</p>}
      {work('Done for you', d.done)}
      {work('Comes today', d.comes)}
      {d.news.length > 0 && <section><h3>Headlines</h3>{d.news.map((n) => <a key={n.address} className="day-news" href={n.address} target="_blank" rel="noreferrer"><span>{n.title}</span><small>{n.from}</small></a>)}</section>}
      {bad.length > 0 && !d.loading && <p className="soft">{bad.map((s) => s.name).join(', ')} could not be read just now.</p>}
      <div className="day-foot">
        {onAsk && (d.events.length > 0 || d.news.length > 0 || w) && <Button small onClick={() => void attempt(async () => onAsk((await client.ask('day.words')).text))}>Ask about my day</Button>}
        {desk && !empty && <Button small look="quiet" aria-expanded={setting} onClick={() => setSetting(!setting)}>{setting ? 'Done' : 'What is shown'}</Button>}
        {!empty && (d.loading ? <Ring size={14} /> : <IconButton icon="again" look="small" tip="Read again" onClick={() => void attempt(() => client.ask('day.get', { fresh: true }))} />)}
      </div>
      {setting && desk && <Sources d={d} />}
    </div>
  )
}
function Sources({ d }: { d: Day }): ReactNode {
  const [address, setAddress] = useState(''), [name, setName] = useState(''), [place, setPlace] = useState(d.place ?? ''), [busy, setBusy] = useState(false)
  const act = (work: () => Promise<void>): void => { setBusy(true); void attempt(work).finally(() => setBusy(false)) }
  return (
    <div className="day-sources">
      {d.sources.map((s) => <div key={s.id} className="day-source"><span>{s.name}<small>{s.service ? 'Connected' : `${s.kind === 'calendar' ? 'Calendar' : 'Feed'} at ${s.site}`}{s.problem ? `. ${s.problem}` : ''}</small></span>{!s.service && <button type="button" className="link alone" disabled={busy} aria-label={`Remove ${s.name}`} onClick={() => act(async () => { await client.ask('day.remove', { id: s.id }) })}>Remove</button>}</div>)}
      <h3>A calendar or a feed</h3>
      <form onSubmit={(e) => { e.preventDefault(); if (address.trim() && !busy) act(async () => { await client.ask('day.add', { address: address.trim(), ...(name.trim() ? { name: name.trim() } : {}) }); setAddress(''); setName('') }) }}>
        <input className="field" aria-label="Address of a calendar or a feed" placeholder="https://" value={address} onChange={(e) => setAddress(e.target.value)} />
        <input className="field day-name" aria-label="Name" placeholder="Name, if you like" maxLength={DAY_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} />
        <Button type="submit" small disabled={busy || !address.trim()}>{busy ? 'One moment' : 'Add'}</Button>
      </form>
      <p className="soft">Google, Outlook and iCloud can give out a calendar at an address, often called iCal or ICS. Whoever has a private address can read the calendar, so the app keeps it on this computer.</p>
      <h3>The weather</h3>
      <form onSubmit={(e) => { e.preventDefault(); if (!busy) act(async () => { await client.ask('day.place', { place: place.trim() || null }) }) }}>
        <input className="field" aria-label="Place for the weather" placeholder="Your town" maxLength={DAY_LIMITS.place} value={place} onChange={(e) => setPlace(e.target.value)} />
        <Button type="submit" small disabled={busy || place.trim() === (d.place ?? '')}>{place.trim() || !d.place ? 'Use it' : 'No weather'}</Button>
      </form>
    </div>
  )
}
