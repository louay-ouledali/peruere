import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { addressIn, failedName, mendTests, type ChatFile, type FileChange, type Made, type Message, type Running, type Session } from '@app/shared'
import { useHere } from '../lib/board.ts'
import { useChanging } from '../lib/changing.ts'
import { showLiveBody } from '../lib/live.ts'
import { client } from '../lib/client.ts'
import { putToChat } from '../lib/put.ts'
import { mendWords } from '../lib/faults.ts'
import { useNotes } from '../lib/notes.ts'
import { fit, moveThing, nameOf, past, pulled, takeAway, useThings, type Thing } from '../lib/shelf.ts'
import { carryTo, foldPart, largePart, movePart, openMade, openSheet, openSide, putAway, takeBack, useSide, wantPart, type PartId, type Place } from '../lib/side.ts'
import { openRun, startProject, useStarts } from '../lib/start.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { sourcesOf } from '../lib/web.ts'
import { Changes, CollectionView, Conflicts, FailedTests, MadeList, SaveProject, TriesView, useChanges, useCollections, useConflicts, useMade, useTests, useTries, useWork, WorkList } from '../work/index.ts'
import { Changing } from './Changing.tsx'
import { Diff, readDiff } from './Diff.tsx'
import { Faults, lookOf, useFaultsLeft } from './Faults.tsx'
import { Files } from './Files.tsx'
import { AddBeside } from './AddBeside.tsx'
import { Icon, IconButton } from './Icons.tsx'
import { useNoteName } from './MyNotes.tsx'
import { Ring } from './Ring.tsx'
import { askAbout, ThingView } from './Things.tsx'
import { SourceRow } from './Web.tsx'

/**
 * The free space beside the chat. It looks after itself: what the user put here stays, what the app shows by itself belongs to one message and is put away when the next one is under way. All of it shares the height, so nothing has to be looked for by scrolling.
 * Each part can be carried by its heading into the middle, above the message box, and back.
 */
interface Part { id: PartId; /** The message it belongs to. Missing: it is still needed. */ turn?: number; name: string; /** A few words beside the name: how many, how far. */ note?: string; /** One thing to do with all of it, as a quiet word in the line of the heading. It opens above the part, or is done at once. */ act?: { name: string; body: (close: () => void) => ReactNode } | { name: string; run: () => void }; body: ReactNode }
const NONE: Message[] = [], FEW = 6

/** Says that a commit is saved. Where the project has another place, the same line leads to sending it. Nothing goes out by that click alone. */
async function saidSaved(sessionId: string, files: number): Promise<void> {
  const far = await client.ask('project.remote', { sessionId }).then((r) => !!r?.remote && !!r.branch, () => false)
  notify(files === 1 ? 'One file is saved.' : `${files} files are saved.`, far ? { name: 'Send it on', run: () => openSide('past') } : null)
}
/** Everything the open chat has to show at this place. The order is the order on the screen. What stands at the other place isn't asked for here. */
function useParts(session: Session | undefined, place: Place): { parts: Part[]; old: Part[]; turn: number } {
  const places = useSide((s) => s.places), here = (id: PartId): boolean => (places[id] ?? 'side') === place, id = session?.id ?? null, folder = !!session?.folder
  /** A text of the project stands among the changed files already. */
  const looks = (m: Made): boolean => m.from !== 'folder' || m.kind !== 'text'
  const work = useWork(id), clash = useConflicts(folder && here('conflicts') ? id : null), project = useChanges(folder && here('changes') ? id : null), tests = useTests(folder && here('failed') ? id : null), tries = useTries(folder && here('tries') ? id : null), things = useMade(here('files') ? id : null).filter(looks), collection = useCollections()?.find((c) => c.id === session?.collection)
  const messages = useApp((s) => (session ? s.messages[session.id] : undefined) ?? NONE)
  const found = useMemo(() => {
    const changed = new Map<string, Omit<FileChange, 'diff'> & { messageId: string }>(), made: ChatFile[] = [], at = { turn: 0, work: 0, changes: 0, files: 0, sources: 0 }
    for (const m of messages) {
      if (m.role === 'user') at.turn++
      if (m.changes?.length) at.changes = at.turn
      if (m.role === 'assistant' && m.files?.length) at.files = at.turn
      if (sourcesOf([m]).size) at.sources = at.turn
      for (const c of m.changes ?? []) if (!m.undone?.restored.includes(c.path)) { const was = changed.get(c.path); changed.set(c.path, { ...c, addedLines: c.addedLines + (was?.addedLines ?? 0), removedLines: c.removedLines + (was?.removedLines ?? 0), messageId: m.id }) }
      if (m.role === 'assistant') made.push(...(m.files ?? []))
    }
    return { changed: [...changed.values()].reverse(), made: made.reverse(), at, sources: [...sourcesOf(messages).values()].reverse() }
  }, [messages])
  const page = useChanging((s) => !!(id && s[id]?.length))
  const look = useMemo(() => lookOf(messages), [messages]), faults = useFaultsLeft(look)
  const done = work?.state === 'done', ended = useRef<{ id: string; turn: number } | null>(null), away = useSide((s) => s.away), stays = useSide((s) => s.stays), { at } = found
  if (work && !done) ended.current = null; else if (work && ended.current?.id !== session?.id) ended.current = { id: session!.id, turn: at.turn }
  if (!session) return { parts: [], old: [], turn: 0 }
  // In a project the difference to the last commit counts, or to the beginning of the chat. Without either, what the answers changed.
  const whole = folder && project !== null, count = project ? project.files.length + project.more : 0, names = new Set(things.map((m) => m.name.split('/').at(-1))), files = found.made.filter((f) => !names.has(f.name)), n = things.length + files.length, made = Math.max(at.files, things.length ? at.changes : 0)
  const all: Part[] = [
    ...(clash ? [{ id: 'conflicts' as const, name: 'Conflicts', ...(clash.files.length ? { note: String(clash.files.length) } : {}), body: <Conflicts sessionId={session.id} /> }] : []),
    ...(work ? [{ id: 'tasks' as const, name: 'Tasks', ...(done ? { turn: ended.current!.turn } : {}), note: `${work.done} of ${work.of}`, body: <WorkList sessionId={session.id} /> }] : []),
    ...(tests?.failed.length ? [{ id: 'failed' as const, name: failedName(tests.kind ?? 'tests', tests.failed.length), note: tests.more ? 'or more' : '', ...(tests.failed.length > 1 ? { act: { name: 'Mend all', run: () => putToChat(session.id, mendTests(tests.failed, tests.kind)) } } : {}), body: <FailedTests sessionId={session.id} is={tests} /> }] : []),
    ...(faults.left.length ? [{ id: 'faults' as const, name: 'Faults', note: String(faults.left.length), ...(faults.left.length > 1 ? { act: { name: 'Mend all', run: () => { putToChat(session.id, mendWords(faults.left.map((x) => x.fault))); faults.done(faults.left.map((x) => x.i)) } } } : {}), body: <Faults session={session} {...faults} /> }] : []),
    ...(tries ? [{ id: 'tries' as const, name: 'Both try', body: <TriesView sessionId={session.id} /> }] : []),
    ...(page ? [{ id: 'page' as const, turn: at.changes || at.turn, name: 'The page', note: 'before and after', body: <Changing chat={session.id} /> }] : []),
    ...(whole ? (count ? [{ id: 'changes' as const, ...(at.changes ? { turn: at.changes } : {}), name: 'Changed files', note: String(count), ...(project?.from === 'git' ? { act: { name: 'Save', body: (close: () => void) => <SaveProject sessionId={session.id} onClose={close} onDone={(s) => { close(); void saidSaved(session.id, s.files) }} /> } } : {}), body: <Changes sessionId={session.id} /> }] : []) : found.changed.length ? [{ id: 'changes' as const, turn: at.changes, name: 'Changed files', note: String(found.changed.length), body: <Changed session={session} files={found.changed} /> }] : []),
    ...(n ? [{ id: 'files' as const, ...(made ? { turn: made } : {}), name: 'Made for you', note: String(n), body: <>{things.length > 0 && <Some all={things} show={(some) => <MadeList all={some} onOpen={openMade} />} />}{files.length > 0 && <Some all={files} show={(some) => <Files files={some} />} most={3} />}</> }] : []),
    ...(found.sources.length ? [{ id: 'sources' as const, turn: at.sources, name: 'Pages it read', note: String(found.sources.length), body: <Some all={found.sources} show={(all) => <div className="sources one">{all.map((s) => <SourceRow key={s.n} s={s} />)}</div>} /> }] : []),
    ...(collection ? [{ id: 'collection' as const, name: 'Collection', note: collection.name, body: <CollectionView id={collection.id} onGone={() => {}} /> }] : []),
  ]
  const mine = all.filter((p) => here(p.id)), idle = session.state !== 'answering', fresh = all.some((p) => p.turn === at.turn), key = (p: Part): string => `${session.id} ${p.id}`
  const over = (p: Part): boolean => past(p, { now: at.turn, idle, fresh, ...(stays[key(p)] !== undefined ? { touched: stays[key(p)] } : {}), ...(away[key(p)] !== undefined ? { gone: away[key(p)] } : {}) })
  return { parts: mine.filter((p) => !over(p)), old: mine.filter(over), turn: at.turn }
}
function Some<T>({ all, show, most = FEW }: { all: T[]; show: (some: T[]) => ReactNode; most?: number }): ReactNode {
  const [open, setOpen] = useState(false)
  return <>{show(open ? all : all.slice(0, most))}{!open && all.length > most && <button type="button" className="link" onClick={() => setOpen(true)}>All {all.length}</button>}</>
}
function Changed({ session, files }: { session: Session; files: (Omit<FileChange, 'diff'> & { messageId: string })[] }): ReactNode {
  const [open, setOpen] = useState<string | null>(null), [diffs, setDiffs] = useState<Record<string, FileChange[]>>({})
  const look = (path: string, messageId: string): void => {
    setOpen(open === path ? null : path)
    if (!diffs[messageId]) void attempt(async () => { const all = await client.ask('changes.list', { sessionId: session.id, messageId }); setDiffs((d) => ({ ...d, [messageId]: all })) })
  }
  return <Some all={files} most={8} show={(some) => <div className="space-files">{some.map((f) => {
    const cut = f.path.lastIndexOf('/') + 1, diff = diffs[f.messageId]?.find((x) => x.path === f.path)?.diff
    return (
      <div key={f.path}>
        <button type="button" title={f.path} aria-expanded={open === f.path} onClick={() => look(f.path, f.messageId)}><b>{f.path.slice(cut)}</b><span>{f.path.slice(0, Math.max(0, cut - 1))}</span><em>{f.kind === 'deleted' ? 'gone' : <>{f.addedLines > 0 && `+${f.addedLines}`}{f.removedLines > 0 && <i>−{f.removedLines}</i>}</>}</em></button>
        {open === f.path && diffs[f.messageId] && (diff ? <Diff lines={readDiff(diff)} file={f.path} /> : <p className="soft">This file isn’t text, or it is too large to compare.</p>)}
      </div>
    )
  })}</div>} />
}

/** One part. The heading folds it with a click and carries it when it is pulled. What the user put here is pulled like anything else, so it can go into the message or into another program too. */
function Shown({ part, thing, place, session, turn, open, most, onTall, onFold }: { part?: Part; thing?: Thing; place: Place; session: Session | undefined; turn: number; open: boolean; /** How tall it may be. */ most?: number | undefined; /** Says how tall it would like to be. */ onTall?: (id: string, tall: number) => void; onFold: () => void }): ReactNode {
  const id = part?.id ?? thing!.id, note = useNoteName(thing?.is.kind === 'note' ? thing.is.id : null), name = part?.name ?? (thing!.is.kind === 'note' ? note : thing!.name ?? nameOf(thing!.is)), bare = open && !!thing && BARE.has(thing.is.kind), chat = session?.id ?? null, carried = useSide((s) => s.carry?.id === id), large = useSide((s) => s.large === id), other: Place = place === 'side' ? 'middle' : 'side'
  const [from, setFrom] = useState<{ x: number; y: number } | null>(null), was = useRef(false), [acts, setActs] = useState(false), inner = useRef<HTMLDivElement>(null), [cut, setCut] = useState(false)
  const live = thing?.is.kind === 'live' ? thing.is.live : undefined
  useLayoutEffect(() => {
    if (open && live && inner.current) return showLiveBody(id, live, inner.current)
  }, [open, live, id])
  const move = (e: PointerEvent<HTMLButtonElement>): void => { if (part && from && (carried || Math.hypot(e.clientX - from.x, e.clientY - from.y) > 6)) { was.current = true; carryTo({ id: part.id, name, from: place, x: e.clientX, y: e.clientY }) } }
  const end = (): void => { setFrom(null); const { carry } = useSide.getState(); if (!carry || !part) return; carryTo(null); if (carry.over !== place) movePart(part.id, carry.over) }
  useEffect(() => {
    if (!carried) return
    const stop = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setFrom(null); carryTo(null) } }
    addEventListener('keydown', stop, true)
    return () => removeEventListener('keydown', stop, true)
  }, [carried])
  // It can have nothing to say any more while it is carried. Then nobody would let it go.
  useEffect(() => () => { const s = useSide.getState(); if (s.carry?.id === id) carryTo(null); if (s.large === id) largePart(null) }, [id])
  useLayoutEffect(() => {
    const el = inner.current
    if (!el || !open) return
    const look = (): void => { onTall?.(id, el.offsetHeight); setCut(most !== undefined && el.offsetHeight > most + 4) }, sizes = new ResizeObserver(look)
    sizes.observe(el); look()
    return () => sizes.disconnect()
  }, [id, open, most])
  const hold = part ? { onPointerDown: (e: PointerEvent<HTMLButtonElement>) => { if (e.button) return; /* At once, or a quick hand is gone before the first move is heard. */ e.currentTarget.setPointerCapture(e.pointerId); was.current = false; setFrom({ x: e.clientX, y: e.clientY }) }, onPointerMove: move, onPointerUp: end, onPointerCancel: () => { setFrom(null); carryTo(null) } } : {}
  return (
    <section className={`part-of ${bare ? 'bare' : ''} ${carried ? 'carried' : ''} ${open ? 'open' : ''}`} aria-label={name} data-part={id} data-kind={thing?.is.kind}>
      <header {...(thing ? pulled(thing.is, thing) : {})}>
        {bare ? <span className="part-grip" title="Pull it to another place"><Icon name="grip" /></span> : <button type="button" aria-expanded={open} title={name} {...hold} onClick={(e) => { /* After it was carried, letting go counts as a click too. A key never does. */ if (e.detail && was.current) { was.current = false; return } onFold() }}><h3>{name}</h3>{(part?.note || (thing?.by && !live)) && <span>{part?.note ?? 'from the AI'}</span>}</button>}
        {part?.act && open && <button type="button" className="link" aria-expanded={'body' in part.act ? acts : undefined} onClick={() => { if (part.act && 'run' in part.act) part.act.run(); else setActs(!acts) }}>{acts && 'body' in part.act ? 'Cancel' : part.act.name}</button>}
        {((cut && open) || large) && place === 'side' && <button type="button" className="link" onClick={() => largePart(large ? null : id)}>{large ? 'Smaller' : 'Read it large'}</button>}
        {thing?.is.kind === 'drawing' && thing.is.strokes && <IconButton icon="write" look="small" tip="Go on drawing" tipAt="to-left" onClick={() => openSheet(id)} />}
        {thing && thing.is.kind !== 'note' && <IconButton icon="asks" look="small" tip="Ask about it" tipAt="to-left" onClick={() => askAbout(thing.is, chat, thing.name)} />}
        <IconButton icon={other === 'middle' ? 'chat' : 'side'} look="small" tip={other === 'middle' ? 'Move it into the chat' : 'Move it to the side'} tipAt="to-left" onClick={() => { if (part) movePart(part.id, other); else { moveThing(chat, id, other); if (other === 'side') openSide(null) } }} />
        <IconButton icon="close" look="small" tip={part ? 'Put it away' : 'Take it away'} tipAt="to-left" onClick={() => (part ? putAway(`${chat} ${id}`, turn) : void takeAway(chat, id))} />
      </header>
      {open && <div className={`part-body ${cut ? 'goes-on' : ''}`} style={most === undefined ? undefined : { maxHeight: most }}><div ref={inner}>{acts && part?.act && 'body' in part.act && <div className="part-act">{part.act.body(() => setActs(false))}</div>}{part ? part.body : <ThingView t={thing!} sessionId={chat} />}</div></div>}
    </section>
  )
}
/** They speak for themselves, so nothing is around them. What can be done with one shows when the hand is there. */
const BARE = new Set<Thing['is']['kind']>(['pictures', 'drawing', 'note'])
const Here = (): ReactNode => <p className="drop-part" role="status">Let go to put it here</p>

/** Starts the project with one click and shows it. While it runs, the same line leads to it. */
function Start({ session, up }: { session: Session | undefined; up: Running[] }): ReactNode {
  const ways = useStarts(session), [begins, setBegins] = useState(false), way = ways[0], runs = up.find((r) => ways.some((w) => w.command === r.command)) ?? up.find((r) => addressIn(r.text)), at = runs && addressIn(runs.text)
  if (!session || (!way && !runs)) return null
  if (runs) return <div className="door-runs"><button type="button" onClick={() => openRun(runs)}><b>{at ? 'Open' : 'Runs'}</b><span>{at?.replace(/^https?:\/\//, '').replace(/\/$/, '') ?? runs.command}</span></button><button type="button" className="link" onClick={() => void attempt(() => client.ask('runs.stop', { sessionId: runs.sessionId, id: runs.id }))}>Stop</button></div>
  return <button type="button" disabled={begins} onClick={() => { setBegins(true); void startProject(session.id, way!).finally(() => setBegins(false)) }}><b>Start</b><span>{begins ? 'Starting' : way!.lacks ? 'Its packages are missing, the AI can get them' : way!.command}</span>{begins && <Ring size={18} />}</button>
}
/** What is in the folder of the chat, a line each. A click leads there. */
function Folder({ session }: { session: Session | undefined }): ReactNode {
  const here = useHere((s) => (session?.folder ? s[session.id] : undefined))
  return here?.repositories.map((r) => <button key={r.path} type="button" onClick={() => openSide(r.path === '.' ? 'past' : 'project')}><b>{r.name}</b><span>{[r.branch, r.changed ? `${r.changed} changed` : 'nothing changed', r.ahead ? `${r.ahead} to send` : ''].filter(Boolean).join(', ')}</span></button>) ?? null
}
const HEAD = 42
export function Space(): ReactNode {
  const session = useApp((s) => s.sessions.find((x) => x.id === s.open)), carry = useSide((s) => s.carry), folded = useSide((s) => s.folded), wanted = useSide((s) => s.wanted), large = useSide((s) => s.large), runs = useSide((s) => s.runs)
  const { parts, old, turn } = useParts(session, 'side'), things = useThings(session?.id).filter((t) => t.place === 'side'), box = useRef<HTMLDivElement>(null), [room, setRoom] = useState(600), [tall, setTall] = useState<Record<string, number>>({}), adds = useSide((s) => s.adds), [top, setTop] = useState<HTMLElement | null>(null), [taken, setTaken] = useState(0), foot = useRef<HTMLDivElement>(null), [end, setEnd] = useState(0), noted = things.some((t) => t.is.kind === 'note' && t.is.id)
  useLayoutEffect(() => { const sizes = new ResizeObserver(([e]) => setRoom(e!.contentRect.height)); sizes.observe(box.current!); return () => sizes.disconnect() }, [])
  // What stands below the parts takes what it takes, and nothing while it is empty.
  useLayoutEffect(() => { const sizes = new ResizeObserver(() => setEnd(foot.current?.offsetHeight ?? 0)); sizes.observe(foot.current!); return () => sizes.disconnect() }, [])
  useLayoutEffect(() => { if (!top) { setTaken(0); return } const sizes = new ResizeObserver(() => setTaken(top.offsetHeight + 14)); sizes.observe(top); return () => sizes.disconnect() }, [top])
  // The headings of notes are their names.
  useEffect(() => { if (noted && !useNotes.getState().all) void client.ask('notes.list').then((l) => useNotes.setState({ all: l }), () => {}) }, [noted])
  // What still needs somebody comes first, then what the user keeps here, then the rest.
  const all: { id: string; part?: Part; thing?: Thing }[] = [...parts.filter((p) => URGENT.has(p.id)).map((part) => ({ id: part.id, part })), ...things.map((thing) => ({ id: thing.id, thing })), ...parts.filter((p) => !URGENT.has(p.id)).map((part) => ({ id: part.id, part }))]
  const shut = (id: string): boolean => (large ? id !== large : folded.includes(id as PartId)), up = Object.values(runs).filter((r) => r.sessionId === session?.id && r.kind === 'stays' && r.state !== 'ended'), waits = Object.values(runs).some((r) => r.sessionId === session?.id && r.state === 'waits')
  const { open, most } = fit(all.filter((x) => !shut(x.id)).map((x) => ({ id: x.id, tall: tall[x.id] ?? 160 })), room - end - taken - HEAD * all.filter((x) => shut(x.id)).length, wanted, 96, HEAD)
  const fold = (id: string): void => { if (large) { largePart(large === id ? null : id); return } if (open.has(id) && !shut(id)) foldPart(id as PartId, true); else { foldPart(id as PartId, false); wantPart(id) } }
  return (
    <div className="space"><div className="space-in" ref={box}>
      {(adds || !all.length) && <div className={`space-add ${all.length ? '' : 'space-begins'}`} ref={setTop}>{!all.length && <><h3>Keep things in view here</h3><p>Drop pictures, files, links or words here, or pick something. What the AI works on shows up by itself and goes when it is done.</p></>}<AddBeside alone={!all.length} /></div>}
      {carry?.over === 'side' && carry.from === 'middle' && <Here />}
      {all.map((x) => <Shown key={x.id} {...(x.part ? { part: x.part } : { thing: x.thing! })} place="side" session={session} turn={turn} open={open.has(x.id) && !shut(x.id)} most={most} onTall={(id, t) => setTall((s) => (Math.abs((s[id] ?? 0) - t) < 2 ? s : { ...s, [id]: t }))} onFold={() => fold(x.id)} />)}
      <div className="space-last" ref={foot}>
        <Folder session={session} />
        <Start session={session} up={up} />
        {waits && <button type="button" className="now" onClick={() => openSide('terminal')}>A command waits for your answer</button>}
        {old.length > 0 && <p className="put-away"><span>Put away</span>{old.map((p) => <button key={p.id} type="button" title="Bring it back" onClick={() => { takeBack(`${session!.id} ${p.id}`, turn); foldPart(p.id, false); wantPart(p.id) }}>{p.name}</button>)}</p>}
      </div>
    </div></div>
  )
}
/** These wait for somebody, or say how far it is. */
const URGENT = new Set<PartId>(['conflicts', 'tasks', 'failed', 'faults'])
/** What the user put into the middle. It stands between the messages and the box, as if it were part of the chat. While the side is closed or shows something else, what is urgent waits here too, folded, and can be pulled to the side. */
export function Middle({ session }: { session: Session | undefined }): ReactNode {
  const folded = useSide((s) => s.folded), carry = useSide((s) => s.carry), seen = useSide((s) => s.open && !s.kind), { parts, turn } = useParts(session, 'middle'), side = useParts(seen ? undefined : session, 'side'), things = useThings(session?.id).filter((t) => t.place === 'middle')
  const [shut, setShut] = useState<Record<string, boolean>>({}), urgent = side.parts.filter((p) => URGENT.has(p.id)), comes = carry?.over === 'middle' && carry.from === 'side'
  if (!parts.length && !things.length && !urgent.length && !comes) return null
  const show = (x: { part: Part } | { thing: Thing }, id: string, begins: boolean): ReactNode => <Shown key={id} {...x} place="middle" session={session} turn={turn || side.turn} open={shut[id] === undefined ? begins : !shut[id]} onFold={() => setShut((s) => ({ ...s, [id]: s[id] === undefined ? begins : !s[id] }))} />
  return <div className="middle-parts">{urgent.map((part) => show({ part }, part.id, false))}{things.map((thing) => thing.is.kind === 'live'
    ? <Shown key={thing.id} thing={thing} place="middle" session={session} turn={turn} open={!folded.includes(thing.id as PartId)} onFold={() => foldPart(thing.id as PartId, !folded.includes(thing.id as PartId))} />
    : show({ thing }, thing.id, true))}{parts.map((part) => show({ part }, part.id, true))}{comes && <Here />}</div>
}
/** What is being carried follows the hand. */
export function Carried(): ReactNode {
  const carry = useSide((s) => s.carry)
  return carry && <div className="carry" aria-hidden="true" style={{ translate: `${carry.x + 10}px ${carry.y + 6}px` }}>{carry.name}</div>
}
