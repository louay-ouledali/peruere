import { createContext, lazy, Suspense, useContext, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { client } from '../lib/client.ts'
import { fitting, isNarrow } from '../lib/beside.ts'
import { putPointed } from '../lib/point.ts'
import { useModels } from '../lib/models.ts'
import { useLift } from '../lib/shelf.ts'
import { closeSide, openUses, setWidth, showAdds, useSide, wholeSide, type SideKind } from '../lib/side.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { useTalk } from '../talk/state.ts'
import { Button } from './basics.tsx'
import { useTold } from '../lib/tell.ts'
import { Icon, IconButton, Tile, type IconName } from './Icons.tsx'
import { Inside } from './Inside.tsx'
import { Plan } from './Plan.tsx'
import { Ring } from './Ring.tsx'
import { Runs } from './Runs.tsx'
import { broken, Safe } from './Safe.tsx'
import { Carried, Space } from './Space.tsx'
import { DropSide } from './Things.tsx'
import './side.css'
import { History, LeftCopies, MadeView, Reader, RemoteView, Todos, Uses } from '../work/index.ts'

const TerminalPane = lazy(async () => ({ default: (await import('../terminal/TerminalPane.tsx')).TerminalPane }))
const KINDS: Record<SideKind, string> = { browser: 'Browser', terminal: 'Terminal', plan: 'Plan', made: 'Made for you', project: 'Files', past: 'History', todos: 'Left to do', uses: 'Where it is used' }
/** The line at the top of the side. What stands in it now puts its tabs there, so no second line of choices is needed. */
const Top = createContext<HTMLElement | null>(null)
function InTop({ children }: { children: ReactNode }): ReactNode { const at = useContext(Top); return at && createPortal(children, at) }

/** The chat, and to its right what the AI works with. In a narrow window it is one or the other. */
export function Beside({ children }: { children: ReactNode }): ReactNode {
  const open = useSide((s) => s.open), width = useSide((s) => (s.kind ? s.width : s.narrow)), kind = useSide((s) => s.kind), carries = useSide((s) => !!s.carry), lifts = useLift((s) => !!s.lift), [slot, setSlot] = useState<HTMLElement | null>(null), chat = useApp((s) => s.open)
  const [room, setRoom] = useState(() => innerWidth), [moving, setMoving] = useState(false), box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const sizes = new ResizeObserver(([e]) => setRoom(e!.contentRect.width))
    sizes.observe(box.current!)
    return () => sizes.disconnect()
  }, [])
  const narrow = isNarrow(innerWidth, room), wide = fitting(width, room)
  return (
    <div className={`beside ${open ? 'open' : ''} ${narrow ? 'narrow' : ''}`} ref={box} style={open && !narrow ? { gridTemplateColumns: `minmax(0, 1fr) ${wide}px` } : undefined}>
      {/* Only hidden, so nothing that was written in the chat is lost. */}
      <div className="beside-chat" hidden={open && narrow}>{children}</div>
      {open && (
        <aside className="side" aria-label="Beside the chat">
          {!narrow && <div className="side-edge" role="separator" aria-orientation="vertical" aria-label="Width of the side" aria-valuenow={wide} tabIndex={0}
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setMoving(true) }}
            onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) setWidth(fitting(box.current!.getBoundingClientRect().right - e.clientX, room)) }}
            onLostPointerCapture={() => setMoving(false)}
            onKeyDown={(e) => { if (e.key === 'ArrowLeft') setWidth(fitting(wide + 20, room)); if (e.key === 'ArrowRight') setWidth(fitting(wide - 20, room)) }} />}
          <SideTop narrow={narrow} slot={setSlot} />
          <Top value={slot}><Safe of={`${kind} ${chat}`} instead={broken}>{kind === 'browser' ? <Pages covered={moving || carries || lifts} /> : kind === 'terminal' ? <Terminals /> : kind === 'plan' ? <Plan /> : kind === 'made' ? <MadeHere /> : kind === 'project' ? <Reader /> : kind === 'past' ? <Past /> : kind === 'todos' ? <ToDo /> : kind === 'uses' ? <Names /> : <Space />}</Safe></Top>
          <DropSide />
          <Inside of="side" />
        </aside>
      )}
      {!open && <DropSide />}
      <Carried />
    </div>
  )
}

function Past(): ReactNode { const id = useApp((s) => s.open); return id ? <div className="space"><RemoteView key={`to ${id}`} sessionId={id} /><LeftCopies key={`left ${id}`} sessionId={id} /><History key={id} sessionId={id} /></div> : null }
function ToDo(): ReactNode { const id = useApp((s) => s.open); return id ? <div className="space"><Todos sessionId={id} /></div> : null }
function Names(): ReactNode {
  const id = useApp((s) => s.open), of = useSide((s) => s.uses), open = useSide((s) => Object.keys(s.drafts).some((k) => k.startsWith(`file ${id} `)))
  if (!of || of.sessionId !== id) return <div className="space"><p className="soft">Mark a name in a file, and it shows here where it is used.</p></div>
  return <div className="space">{open && <p className="soft">A file has changes of yours that aren’t saved. Save them before you give this a new name.</p>}<Uses {...of} onDone={(name) => openUses({ ...of, name })} /></div>
}
function MadeHere(): ReactNode { const open = useApp((s) => s.open), id = useSide((s) => s.made); return open && id ? <div className="space"><MadeView sessionId={open} id={id} /></div> : null }

/** What has the whole side, with a way back to everything else. In front of everything else only what can be added. */
function SideTop({ narrow, slot }: { narrow: boolean; slot: (el: HTMLElement | null) => void }): ReactNode {
  const kind = useSide((s) => s.kind), adds = useSide((s) => s.adds), many = useSide((s) => s.pages.tabs.length > 1), waits = useApp((s) => s.sessions.some((x) => x.id === s.open && x.state === 'needs-you'))
  return (
    <header className="side-top" data-kind={kind ?? 'all'}>
      <div>
        {narrow ? <Button small look="quiet" onClick={closeSide}>{waits ? 'Chat, a question waits' : 'Chat'}</Button> : <IconButton icon="right" tip="Close the side. What is open here stays open" tipAt="right" onClick={closeSide} />}
        {kind ? <IconButton icon="grid" className="icon-button side-back" tip="Back to everything beside the chat" tipAt="right" onClick={wholeSide} /> : <button type="button" className="side-add" aria-expanded={adds} onClick={() => showAdds(!adds)}><Icon name={adds ? 'close' : 'plus'} />{adds ? 'Close' : 'Add'}</button>}
        {kind && kind !== 'terminal' && !(kind === 'browser' && many) && <h2 className="side-name">{KINDS[kind]}</h2>}
        <div className="side-slot" ref={slot} />
      </div>
    </header>
  )
}

/** The user's own terminals. When the AI runs something, that is one more tab, and so is each server. Where it needs an answer or a server just began, its tab comes first. */
function Terminals(): ReactNode {
  const open = useApp((s) => s.open), folder = useApp((s) => s.sessions.find((x) => x.id === s.open)?.folder ?? null), runs = useSide((s) => s.runs), top = useContext(Top)
  const ran = useApp((s) => !!(s.open && s.messages[s.open]?.some((m) => m.steps?.some((x) => x.calls.some((c) => c.tool === 'run_command')))))
  const mine = Object.values(runs).filter((r) => r.sessionId === open), servers = mine.filter((r) => r.kind === 'stays'), up = mine.filter((r) => r.state !== 'ended'), waits = mine.some((r) => r.state === 'waits')
  const first = (): string | null => (waits ? 'ai' : up.findLast((r) => r.kind === 'stays')?.id ?? servers.at(-1)?.id ?? null), [on, setOn] = useState<string | null>(first)
  useEffect(() => { const f = first(); if (up.length && f) setOn(f) }, [open, up.map((r) => r.id).join(), waits])
  const more = [...(ran || mine.some((r) => r.kind === 'asks') ? [{ id: 'ai', name: 'The AI', note: waits ? 'waits' : undefined }] : []), ...servers.map((r) => ({ id: r.id, name: r.name, note: r.state === 'ended' ? 'ended' : undefined }))], other = more.some((m) => m.id === on) ? on : null
  return <div className="terminals"><Suspense fallback={null}><TerminalPane key={folder ?? ''} folder={folder} draft={open ?? 'new'} begins={!other} top={top} more={more} other={other} onOther={setOn}>{other && <Runs of={other === 'ai' ? null : other} />}</TerminalPane></Suspense></div>
}

/** The pages. The window draws them over everything else, so here is only the hole they lie in. */
function Pages({ covered }: { covered: boolean }): ReactNode {
  const pages = useSide((s) => s.pages), control = useApp((s) => s.control), tab = pages.tabs.find((t) => t.id === pages.on), blank = !!tab && (!tab.url || tab.url === 'about:blank')
  const press = window.bridge.side!.press, asker = tab?.asks ? tab : pages.tabs.find((t) => t.asks)
  const works = control?.state !== 'idle' && control?.sessionId && control.browser.open && control.browser.beside ? control.sessionId : null
  const { found = [], chosen = null } = control?.browser ?? {}, other = found.find((b) => b.id === chosen)?.name
  const session = useApp((s) => s.sessions.find((x) => x.id === s.open)), sees = useModels().some((m) => m.id === session?.modelId && m.sees), [points, setPoints] = useState<string | null>(null), pointing = !!points && points === tab?.id
  // What is clicked on goes into the message, with a picture where the model can see one. Nothing is sent.
  const point = (): void => { const id = tab!.id; setPoints(id); void attempt(async () => { const p = await window.bridge.side!.point(id, sees && !!session && !session.unkept); if (p) putPointed(p, { sessionId: session?.id ?? null, folder: session?.folder ?? null }) }).finally(() => setPoints(null)) }
  useEffect(() => { if (!points) return; const key = (e: globalThis.KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); press('leave', points) } }; addEventListener('keydown', key, true); return () => { removeEventListener('keydown', key, true); press('leave', points) } }, [points])
  const outside = (): void => void attempt(async () => useApp.setState({ control: await client.ask('control.browser.outside', tab && /^https?:/.test(tab.url) ? { url: tab.url } : {}) }))
  const arrows = (e: KeyboardEvent): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step || !tab) return
    e.preventDefault()
    press('choose', pages.tabs[(pages.tabs.indexOf(tab) + step + pages.tabs.length) % pages.tabs.length]!.id)
  }
  return (
    <section className="pages" aria-label="Browser">
      {pages.tabs.length > 1 && <InTop><div className="side-tablist" role="tablist" aria-label="Pages" onKeyDown={arrows}>
        {pages.tabs.map((t) => <span key={t.id} className={`tab ${t === tab ? 'on' : ''}`}>
          <button type="button" role="tab" aria-selected={t === tab} tabIndex={t === tab ? 0 : -1} title={t.title || t.url} onClick={() => press('choose', t.id)} onAuxClick={(e) => { if (e.button === 1) press('close', t.id) }}>{t.loading ? <Ring size={16} /> : t.sign ? <img src={t.sign} alt="" width="16" height="16" /> : null}<b>{nameOf(t)}</b></button>
          <button type="button" className="tab-close" aria-label={`Close ${nameOf(t)}`} onClick={() => press('close', t.id)}><Icon name="close" /></button>
        </span>)}
      </div></InTop>}
      <div className="pages-bar">
        <IconButton icon="left" look="small" tip="Back" tipAt="right" disabled={!tab?.back} onClick={() => tab && press('back', tab.id)} />
        {tab?.forward && <IconButton icon="right" look="small" tip="Forward" onClick={() => press('forward', tab.id)} />}
        <IconButton icon={tab?.loading ? 'close' : 'again'} look="small" tip={tab?.loading ? 'Stop' : 'Load it again'} disabled={!tab} onClick={() => tab && press('reload', tab.id)} />
        <IconButton icon="plus" look="small" tip="New tab" onClick={() => press('fresh')} />
        <Address key={tab?.id ?? 'none'} id={tab?.id} url={tab?.url ?? ''} />
        {tab && /^https?:/.test(tab.url) && !works && <IconButton icon="point" look="small" tip="Point at something on the page" tipAt="to-left" aria-pressed={pointing} onClick={() => (pointing ? press('leave', tab.id) : point())} />}
        {other && <IconButton icon="globe" look="small" tip={`Open in ${other.replace(/^(Google|Microsoft) /, '')}. Some sites refuse a sign-in here`} tipAt="to-left" disabled={!!works} onClick={outside} />}
      </div>
      {pointing && <div className="pages-works" role="status"><span>Click on what you mean. It goes into your message.</span><button type="button" className="link alone" onClick={() => press('leave', tab.id)}>Cancel</button></div>}
      {works && <div className="pages-works" role="status"><span>The AI is working here</span><button type="button" className="link" onClick={() => void attempt(() => client.ask('chat.stop', { sessionId: works }))}>Take over</button></div>}
      {asker && <div className="pages-works" role="alert"><p>{asker.title || 'The page'} {asker.asks!.kind === 'says' ? 'says' : 'asks'}: {asker.asks!.text}</p><Button small onClick={() => press('yes', asker.id)}>OK</Button>{asker.asks!.kind === 'asks' && <Button small look="quiet" onClick={() => press('no', asker.id)}>Cancel</Button>}</div>}
      <Hole covered={covered} empty={!tab || blank} begins={!tab || (blank && !tab.loading)} />
    </section>
  )
}

const nameOf = (t: { title: string; url: string }): string => (t.title && t.title !== 'about:blank' ? t.title : t.url && t.url !== 'about:blank' ? t.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') : 'New tab')

/** Where many people go. Nothing is asked for before somebody clicks. */
const PLACES: { name: string; url: string; icon: IconName }[] = [
  { name: 'Wikipedia', url: 'https://www.wikipedia.org', icon: 'book' }, { name: 'YouTube', url: 'https://www.youtube.com', icon: 'play' }, { name: 'Maps', url: 'https://www.openstreetmap.org', icon: 'pin' }, { name: 'GitHub', url: 'https://github.com', icon: 'fork' },
  { name: 'Translate', url: 'https://www.deepl.com/translator', icon: 'text' }, { name: 'News', url: 'https://www.reuters.com', icon: 'list' }, { name: 'Weather', url: 'https://www.windy.com', icon: 'cloud' }, { name: 'Your own server', url: 'http://localhost:3000', icon: 'code' },
]
/** An empty tab: one field for words and addresses, and a few places to go. */
function Begin({ id }: { id: string | undefined }): ReactNode {
  const [text, setText] = useState(''), go = (to: string): void => { if (to.trim()) void attempt(async () => { if (!(await window.bridge.side!.open(to, id))) notify('This could not be opened.') }) }
  return (
    <div className="pages-begin">
      <form className="pages-search" role="search" onSubmit={(e) => { e.preventDefault(); go(text) }}><Icon name="search" /><input type="text" autoFocus spellCheck={false} aria-label="Search the web or type an address" placeholder="Search the web or type an address" value={text} onChange={(e) => setText(e.target.value)} /></form>
      <div className="pages-places">{PLACES.map((p) => <button key={p.name} type="button" title={p.url} onClick={() => go(p.url)}><Tile icon={p.icon} /><span>{p.name}</span></button>)}</div>
      <p>Words go to DuckDuckGo. When the AI opens a page, it shows up here too.</p>
    </div>
  )
}

function Address({ id, url }: { id: string | undefined; url: string }): ReactNode {
  const [text, setText] = useState<string | null>(null), shown = url === 'about:blank' ? '' : url
  const go = async (): Promise<void> => { if (!text?.trim()) return; if (await window.bridge.side!.open(text, id)) setText(null); else notify('This could not be opened.') }
  return <input type="text" className="field" spellCheck={false} aria-label="Address" placeholder="Search or type an address" value={text ?? shown} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setText(e.target.value)} onBlur={() => { if (text === shown) setText(null) }} onKeyDown={(e) => { if (e.key === 'Enter') void attempt(go); if (e.key === 'Escape') { e.preventDefault(); setText(null); e.currentTarget.blur() } }} />
}

/** Tells the window where the page lies. While something of the app lies over this place, the page goes away. */
function Hole({ covered, empty, begins }: { covered: boolean; empty: boolean; begins: boolean }): ReactNode {
  const hole = useRef<HTMLDivElement>(null), on = useSide((s) => s.pages.on) ?? undefined, menu = useApp((s) => s.menu), talk = useTalk((s) => s.big && !!s.live), told = useTold((s) => s.open), away = covered || told || menu || talk || empty
  useLayoutEffect(() => {
    const { place } = window.bridge.side!
    if (away) { place(null); return }
    const tell = (): void => { const { x, y, width, height } = hole.current!.getBoundingClientRect(); place(width > 0 && height > 0 ? { x, y, width, height } : null) }
    const sizes = new ResizeObserver(tell)
    sizes.observe(hole.current!)
    addEventListener('resize', tell)
    tell()
    return () => { sizes.disconnect(); removeEventListener('resize', tell) }
  }, [away])
  useEffect(() => () => window.bridge.side!.place(null), [])
  return <div className="hole" ref={hole}>{begins && <Begin id={on} />}</div>
}
