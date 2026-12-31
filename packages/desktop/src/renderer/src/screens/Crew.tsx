import { useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@app/shared'
import { when } from '../lib/format.ts'
import { crewOf, sawIt, useSeen, type Mate } from '../lib/news.ts'
import { attempt, go, openSession, useParts, withBot } from '../lib/store.ts'
import { BotFace } from '../ui/BotFace.tsx'
import { Icon, IconButton } from '../ui/Icons.tsx'
import { useFollowed } from '../work/Follow.tsx'

/** So many bots stand there at first, and so many chats under an open one. */
const FIRST = 5, CHATS = 4
/** The bots, above the chats. One that is pressed shows its last chat, and all its chats right under it. */
export function Crew({ row }: { row: (s: Session) => ReactNode }): ReactNode {
  const { bots, schedules, sessions, open, screen, start } = useParts('bots', 'schedules', 'sessions', 'open', 'screen', 'start'), seen = useSeen(), [whole, setWhole] = useState(false)
  const crew = crewOf(bots, schedules, sessions, seen), here = screen !== 'chat' ? undefined : crew.find((m) => (open ? m.chats.some((s) => s.id === open) : start.botId === m.bot.id))
  const [shown, setShown] = useState<string | null>(null), now = sessions.find((s) => s.id === open)
  useEffect(() => { if (here) setShown(here.bot.id) }, [here?.bot.id, open])
  // Whoever has the chat in front has read what is in it.
  useEffect(() => { if (here && now?.state !== 'answering') sawIt(here.bot.id) }, [here?.bot.id, now?.updatedAt, now?.state])
  const press = (m: Mate): void => {
    if (here === m && shown === m.bot.id) return setShown(null)
    setShown(m.bot.id); sawIt(m.bot.id)
    const to = m.news ?? m.chats[0]?.id
    if (to) void attempt(() => openSession(to)); else withBot(m.bot)
  }
  const lacks: Record<string, number> = {}
  for (const f of useFollowed()) { const n = f.state === 'on' && !f.quiet ? f.points.filter((p) => p.state === 'missing').length : 0; if (n) lacks[f.botId] = (lacks[f.botId] ?? 0) + n }
  const list = whole ? crew : crew.filter((m, i) => i < FIRST || m === here)
  return (
    <section className="crew" aria-label="Bots">
      <header className="list-head"><h2>Bots</h2><IconButton icon="plus" look="small" tip="New bot" tipAt="to-left" onClick={() => go('bots', 'add')} /></header>
      {list.map((m) => <div key={m.bot.id} className={`mate ${shown === m.bot.id ? 'open' : ''}`}>
        <div className={`mate-row ${here === m ? 'here' : ''}`}>
          <button type="button" aria-expanded={shown === m.bot.id} title={m.bot.line || m.bot.name} onClick={() => press(m)}><BotFace of={m.bot} size={26} /><b>{m.bot.name}</b>{m.note === 'Needs you' ? <span className="now">Needs you</span> : m.note === 'At work' ? <span>At work</span> : m.note || lacks[m.bot.id] ? lacks[m.bot.id] ? <span className="now">{lacks[m.bot.id]} missing</span> : <i role="img" aria-label="Something new" /> : null}</button>
          <div className="mate-acts"><IconButton icon="tune" look="small" tip={`About ${m.bot.name}`} tipAt="to-left" onClick={() => go('bots', m.bot.id)} /><IconButton icon="write" look="small" tip="New chat with it" tipAt="to-left" onClick={() => { setShown(m.bot.id); withBot(m.bot) }} /></div>
        </div>
        {shown === m.bot.id && m.chats.length > 0 && <Chats all={m.chats.map((s) => ({ ...s, title: short(s, m) }))} open={open} row={row} />}
      </div>)}
      {crew.length > list.length && <button type="button" className="sessions-away" onClick={() => setWhole(true)}>{crew.length - list.length} more</button>}
      {whole && crew.length > FIRST && <button type="button" className="sessions-away" onClick={() => setWhole(false)}>Show fewer</button>}
      {!crew.length && <button type="button" className="mate-first" onClick={() => go('bots', 'add')}><Icon name="plus" /><span>Your first bot</span></button>}
    </section>
  )
}
/** A chat that a job began has the name of the job in front. Under its bot only the rest of it says something: the day. */
function short(s: Session, m: Mate): string {
  const name = [m.bot.name, ...m.jobs.map((j) => j.title)].find((n) => s.title === n || s.title.startsWith(`${n}, `)), rest = name ? s.title.slice(name.length + 2) : s.title
  return rest || when(s.updatedAt)
}
function Chats({ all, open, row }: { all: Session[]; open: string | null; row: (s: Session) => ReactNode }): ReactNode {
  const [whole, setWhole] = useState(false), some = whole ? all : all.filter((s, i) => i < CHATS || s.id === open)
  return <div className="mate-chats">{some.map(row)}{all.length > some.length && <button type="button" className="sessions-away" onClick={() => setWhole(true)}>{all.length - some.length} older</button>}</div>
}
