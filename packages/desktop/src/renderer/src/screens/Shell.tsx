import { RehearseStage } from '../work/Rehearse.tsx'
import { memo, useEffect, useRef, useState, type ReactNode, useMemo } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { BRAND, marked, worldOf, type Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { byDay, groupsOf } from '../lib/days.ts'
import { mateOf } from '../lib/news.ts'
import { when } from '../lib/format.ts'
import { folderName } from '../lib/project.ts'
import { closeSide, hasSide, openSide, useSide } from '../lib/side.ts'
import { attempt, go, isLoading, newChat, openSession, showPanel, up, useApp, useParts } from '../lib/store.ts'
import { Gauge } from '../ui/Gauge.tsx'
import { Waiting } from '../talk/Waiting.tsx'
import { Icon, IconButton } from '../ui/Icons.tsx'
import { Logo } from '../ui/Logo.tsx'
import { broken, Safe } from '../ui/Safe.tsx'
import { Beside } from '../ui/Side.tsx'
import { Living } from '../ui/Living.tsx'
import { Wall } from '../ui/Wall.tsx'
import { stage } from '../lib/alive.ts'
import { Chat } from './Chat.tsx'
import { Talk } from '../talk/Talk.tsx'
import { useAway } from '../lib/away.ts'
import { LabelLine, MarkChoices, Private } from '../work/index.ts'
import { pressed } from '../lib/keys.ts'
import { Find } from '../ui/Find.tsx'
import { Keys } from '../ui/Keys.tsx'
import { News, Tells } from '../ui/Tell.tsx'
import { Ring } from './Ring.tsx'
import { Crew } from './Crew.tsx'
import { Place, placeOf } from './Places.tsx'
import { Topics } from './Topics.tsx'
import { fetchLater } from '../ui/onview.tsx'

const menu = (): void => useApp.setState({ menu: true })
/** Tab opens the menu unless it is needed to go on: in a field, in the terminal, and on what was reached with the keyboard. */
function tabIsFree(on: Element | null): boolean {
  if (!on || on === document.body || on.matches('.composer textarea')) return true
  return !on.matches('input, textarea, select, [contenteditable=true], :focus-visible') && !on.closest('.xterm')
}
function useKeys(): void {
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const { menu: open, screen, deep } = useApp.getState(), on = document.activeElement, plain = !e.ctrlKey && !e.altKey && !e.metaKey
      if (e.defaultPrevented) return
      // In the terminal the keys belong to the program that runs there, and over a dialog only that one counts.
      const known = on?.closest('.xterm') || document.querySelector('dialog[open]') ? undefined : pressed(e)
      if (known && (!open || known.keys === 'Ctrl K' || known.keys === 'F1')) { e.preventDefault(); known.run!(); return }
      if (open) return
      if (e.key === 'Tab' && plain && !e.shiftKey && tabIsFree(on)) { e.preventDefault(); menu() }
      else if (e.key === 'Escape' && plain && screen !== 'chat') { if (on?.matches('input, textarea, select')) (on as HTMLElement).blur(); else if (deep) up(); else go('chat') }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
}

export function Shell(): ReactNode {
  const { screen, connected, panel, menu: open } = useParts('screen', 'connected', 'panel', 'menu'), theme = useApp((s) => s.settings?.theme), own = useApp((s) => s.sessions.find((x) => x.id === s.open)?.wall), chat = useApp((s) => s.open)
  // One that lives always stands behind the whole window: it is one drawing, and it goes on while somebody walks through the app.
  const behind = (screen === 'chat' && own) || theme?.wall, lives = !!worldOf(behind?.art), wall = theme?.everywhere || lives ? behind : null, whole = !!wall && wall.art !== 'none'
  useEffect(() => { if (screen !== 'chat') stage({ at: 'page', heart: null }) }, [screen])
  useKeys()
  // Once the start is over, the pages that are not part of it are fetched.
  useEffect(() => { const t = setTimeout(fetchLater, 1_500); return () => clearTimeout(t) }, [])
  return (
    <motion.div className={`shell ${panel && screen === 'chat' ? '' : 'shut'} ${whole ? 'everywhere' : ''}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
      {whole && (lives ? <Living wall={wall} /> : <Wall wall={wall} />)}
      <Home />
      <Tells />
      <aside className="panel" aria-label="Chats" inert={!panel || screen !== 'chat'}><Safe instead={broken}><Sessions /></Safe></aside>
      <main className="stage">
        {!connected && <p className="cut" role="status">The background service stopped. Reconnecting.</p>}
        {screen === 'chat' ? (hasSide() ? <Beside><Safe of={chat} instead={broken}><Chat /></Safe></Beside> : <Safe of={chat} instead={broken}><Chat /></Safe>) : <Safe of={screen} instead={broken}>{placeOf(screen) ? <Place topic={screen} /> : <Topics topic={screen} />}</Safe>}
      </main>
      <Waiting />
      <Gauge />
      <Left />
      <Right />
      <AnimatePresence>{open && <Ring />}</AnimatePresence>
      <Find />
      <Keys />
      <Talk />
      <RehearseStage />
    </motion.div>
  )
}

/** Top left stands the logo and nothing else. It leads to the menu. */
function Home(): ReactNode {
  const busy = useApp(isLoading)
  return <button type="button" className="home" aria-label={`${BRAND.name}, menu`} onClick={menu}><Logo size={62} loading={busy} /><span>{BRAND.name}</span></button>
}
/** Lower left: the chats open and close here, or come back from the settings, and beside it the menu. */
function Left(): ReactNode {
  const settings = useApp((s) => s.screen !== 'chat'), panel = useApp((s) => s.panel)
  return (
    <div className="corner at-left">
      {settings ? <IconButton icon="chat" tip="Back to the chats" tipAt="above" onClick={() => go('chat')} /> : <IconButton icon="panel" tip={panel ? 'Put the chats away' : 'Show the chats'} tipAt="above" aria-expanded={panel} onClick={() => showPanel(!panel)} />}
      <ToMenu />
    </div>
  )
}
/** Lower right, its mirror: a chat that isn't kept, what came, and what stands beside the chat. */
function Right(): ReactNode {
  const chat = useApp((s) => s.screen === 'chat'), side = useSide((s) => s.open)
  return (
    <div className="corner at-right">
      {chat && <Private />}
      <News />
      {chat && hasSide() && <button type="button" className="corner-button" aria-label="Side view" title={side ? 'Put the side away' : 'Side view'} aria-pressed={side} onClick={() => (side ? closeSide() : openSide(null))}><Icon name="side" /></button>}
    </div>
  )
}

function ToMenu(): ReactNode {
  const asks = useApp((s) => !!s.phones?.asking), stops = useApp((s) => Object.values(s.teams).some((v) => v.team?.clashes.some((c) => c.kind === 'part' && !c.settled)))
  const trial = useApp((s) => s.better?.trial?.state === 'ready')
  const hint = asks ? 'A phone wants in' : stops ? 'Team work stopped' : trial ? 'A trial is ready' : null
  return <button type="button" className={`to-menu ${hint ? 'now' : ''}`} title={hint ?? undefined} onClick={menu}>Menu{hint ? <em>{hint}</em> : <kbd>Tab</kbd>}</button>
}

/** How many chats are in the list at first, and how many more come when somebody scrolls down. */
const MOST = 50
function Sessions(): ReactNode {
  const { screen, sessions, open, bots, schedules } = useParts('screen', 'sessions', 'open', 'bots', 'schedules')
  // What is said with a bot stands under that bot. The search finds everything.
  const own = useMemo(() => sessions.filter((s) => !mateOf(s, bots, schedules)), [sessions, bots, schedules])
  const [label, setLabel] = useState<string | null>(null), [most, setMost] = useState(MOST), [text, setText] = useState<string | null>(null), [found, setFound] = useState<Map<string, string> | null>(null)
  const field = useRef<HTMLInputElement>(null), words = text?.trim() ?? ''
  // The service looks through every word of every chat. An answer that comes after the next question is dropped.
  useEffect(() => {
    if (!words) { setFound(null); return }
    let here = true
    const t = setTimeout(() => void client.ask('sessions.search', { text: words }).then((all) => { if (here) setFound(new Map(all.map((x) => [x.id, x.piece]))) }, () => {}), 140)
    return () => { here = false; clearTimeout(t) }
  }, [words, sessions.length])
  const close = (): void => { setText(null); setFound(null); setLabel(null) }
  const [away, setAway] = useState(false)
  // A label that no chat has any more shows all of them again.
  const only = label && sessions.some((s) => s.labels?.includes(label)) ? label : null, archived = marked(own, { archived: true, ...(only ? { label: only } : {}) })
  const groups = found ? byDay(sessions.filter((s) => found.has(s.id) && (!only || s.labels?.includes(only))).slice(0, most)) : groupsOf(own, open, most, only ?? undefined), none = !groups.length, full = groups.reduce((n, g) => n + (g.day === 'Pinned' ? 0 : g.all.length), 0) >= most
  const row = (s: Session): ReactNode => <SessionRow key={s.id} id={s.id} title={s.title} hint={[bots.find((b) => b.id === s.botId)?.name, s.folder && folderName(s.folder), when(s.updatedAt), s.labels?.join(', ')].filter(Boolean).join(', ')} note={s.state === 'needs-you' ? 'Needs your answer' : s.waits ? 'Waits its turn' : s.state === 'answering' ? 'Answering' : found?.get(s.id) ?? (s.unkept ? 'Not kept' : '')} loose={!!s.unkept} pinned={!!s.pinned} now={s.state === 'needs-you'} on={screen === 'chat' && open === s.id} />
  return (
    <div className="panel-in">
      <div className={`sessions ${text === null ? '' : 'searching'}`} onScroll={(e) => { const b = e.currentTarget; if (full && b.scrollHeight - b.scrollTop - b.clientHeight < 600) setMost(most + MOST) }}>
        {text === null && <Crew row={row} />}
        <header className="list-head chats">
          {text !== null ? <input ref={field} type="text" autoFocus maxLength={200} spellCheck={false} placeholder="Search in all chats" aria-label="Search in all chats" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); close() } }} /> : <h2>Chats</h2>}
          <IconButton icon={text === null ? 'search' : 'close'} look="small" tip={text === null ? 'Search' : 'Close the search'} aria-pressed={text !== null} onClick={() => (text === null ? setText('') : close())} />
          <IconButton icon="write" look="small" tip="New chat, Ctrl N" tipAt="to-left" onClick={() => newChat()} />
        </header>
        {text !== null && <LabelLine value={only} onChange={setLabel} />}
        {groups.map((g) => <section key={g.day} aria-label={g.day}>{g.day !== 'Today' && g.day !== 'Pinned' && <h3>{g.day}</h3>}<AnimatePresence initial={false}>{g.all.map(row)}</AnimatePresence></section>)}
        {!found && archived.length > 0 && !full && <section aria-label="Archived"><button type="button" className="sessions-away" aria-expanded={away} onClick={() => setAway(!away)}>{away ? 'Hide the archived ones' : `${archived.length} archived`}</button>{away && archived.map(row)}</section>}
        {found && none && <p className="soft">Nothing found.</p>}
        {!found && own.length === 0 && <p className="soft">Your chats will appear here. They are saved on this computer.</p>}
      </div>
    </div>
  )
}

const SessionRow = memo(function SessionRow({ id, title, hint, note, now, on, loose, pinned }: { pinned: boolean; /** It isn't kept anyway, so it goes without a question. */ loose: boolean; id: string; title: string; hint: string; note: string; now: boolean; on: boolean }): ReactNode {
  const [name, setName] = useState<string | null>(null), [asking, setAsking] = useState(false), [more, setMore] = useState(false), box = useRef<HTMLDivElement>(null)
  useAway(box, more, () => setMore(false))
  const save = (): void => { if (name?.trim() && name.trim() !== title) void attempt(() => client.ask('sessions.update', { id, title: name.trim() })); setName(null) }
  return (
    <motion.div ref={box} className={`session ${on ? 'on' : ''}`} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }} onMouseLeave={() => setAsking(false)}>
      {name !== null ? <input autoFocus className="session-name" maxLength={200} value={name} aria-label={`New name for ${title}`} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.currentTarget.select()} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { e.preventDefault(); setName(null) } }} />
        : <button type="button" className="session-open" title={`${title}\n${hint}`} onClick={() => void attempt(() => openSession(id))}><b>{pinned && <Icon name="tack" />}{title}</b>{note && <span className={now ? 'now' : ''}>{note}</span>}</button>}
      {name === null && <div className={`session-acts ${asking ? 'sure' : ''}`}>
        {asking ? <button type="button" className="session-sure" autoFocus onBlur={() => setAsking(false)} onClick={() => void attempt(() => client.ask('sessions.delete', { id }))}>Delete for good?</button>
          : <><button type="button" className="icon-button small" aria-label={`Rename ${title}`} title="Rename" onClick={() => setName(title)}><Icon name="rename" /></button><button type="button" className="icon-button small" aria-label={`Delete ${title}`} title="Delete" onClick={() => { if (loose) void attempt(() => client.ask('sessions.delete', { id })); else setAsking(true) }}><Icon name="remove" /></button>{!loose && <button type="button" className="icon-button small" aria-label={`More for ${title}`} title="Pin, label, archive" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" /></button>}</>}
      </div>}
      {more && <div className="session-more"><MarkChoices sessionId={id} onDone={() => setMore(false)} /></div>}
    </motion.div>
  )
})
