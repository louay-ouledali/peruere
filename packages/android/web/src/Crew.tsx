import { useState, type ReactNode } from 'react'
import type { Session } from '@app/shared'
import { crewOf, sawIt, useSeen, type Mate } from '@desk/lib/news.ts'
import { attempt, go, useParts, ways } from '@desk/lib/store.ts'
import { BotFace } from '@desk/ui/BotFace.tsx'
import { openChat } from './link.ts'
import { Item, Sheet } from './ui.tsx'

/** The bots above the chats, as faces in one row. A press opens the last chat with one, a long press everything else about it. */
export function Crew({ row }: { row: (s: Session) => ReactNode }): ReactNode {
  const { bots, schedules, sessions, connected } = useParts('bots', 'schedules', 'sessions', 'connected'), seen = useSeen(), [held, setHeld] = useState<string | null>(null)
  const crew = crewOf(bots, schedules, sessions, seen), one = crew.find((m) => m.bot.id === held)
  if (!crew.length) return null
  const press = (m: Mate): void => {
    sawIt(m.bot.id)
    const to = m.news ?? m.chats[0]?.id
    if (to) void attempt(() => openChat(to)); else if (connected) ways.meet(m.bot); else setHeld(m.bot.id)
  }
  const leave = (then: () => void) => (): void => { setHeld(null); then() }
  return (
    <section className="mates" aria-label="Bots">
      {crew.map((m) => (
        <button key={m.bot.id} type="button" onClick={() => press(m)} onContextMenu={(e) => { e.preventDefault(); setHeld(m.bot.id) }}>
          <span><BotFace of={m.bot} size={54} />{m.note && m.note !== 'At work' && <i role="img" aria-label="Something new" />}</span><b>{m.bot.name}</b>{m.note && <small className={m.note === 'Needs you' ? 'failed' : ''}>{m.note === 'Wrote to you' ? 'Wrote' : m.note}</small>}
        </button>
      ))}
      <Sheet open={!!one} title={one?.bot.name ?? ''} onClose={() => setHeld(null)}>
        {one && <>
          {one.bot.line && <p className="soft">{one.bot.line}</p>}
          <Item title={`New chat with ${one.bot.name}`} disabled={!connected} onClick={leave(() => ways.meet(one.bot))} />
          <Item leads title={`About ${one.bot.name}`} text="What it follows, what it does and what it may use" disabled={!connected} onClick={leave(() => go('bots', one.bot.id))} />
          {one.chats.length > 0 && <h3 className="soft">Your chats</h3>}
          {one.chats.slice(0, 8).map(row)}
        </>}
      </Sheet>
    </section>
  )
}
