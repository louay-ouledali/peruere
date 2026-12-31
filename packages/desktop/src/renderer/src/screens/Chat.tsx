import { StoreCards } from '../ui/StoreCards.tsx'
import { Finds } from '../work/Finds.tsx'
import { openRehearsal } from '../work/Rehearse.tsx'
import { lazy, memo, Suspense, useEffect, useLayoutEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useTail } from '../lib/tail.ts'
import { atOnce, dollars, placeIn, firstEffort, worldOf, type AnswerStats, type Message, type PairInput, type PermissionLevel, type ResearchSize, type Session, type SessionKind, type ToolCall, type Until, shownWords } from '@app/shared'
import { faultWords, LOOK } from '../lib/faults.ts'
import { client } from '../lib/client.ts'
import { pulledPart, useLift } from '../lib/shelf.ts'
import { letGo } from '../ui/Things.tsx'
import { KIND, recentFolders, RESEARCH, rightOf, rightsFor, TO_WORK } from '../lib/kinds.ts'
import { attempt, beginSession, go, newChat, notify, refreshGrid, useApp, useBot, useParts, type Start } from '../lib/store.ts'
import { cutWords, hurriedWords, pageCount } from '../lib/format.ts'
import { editLast, isPressed } from '../lib/keys.ts'
import { plainName, useModels, useWhere, giveStandIn, standIn } from '../lib/models.ts'
import { setTo, takeTo, usualPair, useTo, whoWords } from '../lib/duo.ts'
import { running, setMode, useMode } from '../lib/research.ts'
import { folderName, useBranch } from '../lib/project.ts'
import { useAsked, useWords, writeWords } from '../lib/words.ts'
import { Choice } from '../ui/basics.tsx'
import { BotFace } from '../ui/BotFace.tsx'
import { Icon, IconButton, type IconName } from '../ui/Icons.tsx'
import { Logo } from '../ui/Logo.tsx'
import { hasSide, openSide, useSide, wholeSide } from '../lib/side.ts'
import { FEW, fewOf } from '../lib/few.ts'
import { beginFrom, loadDraw, readyModel, sayPicture, turn, useDraw } from '../lib/draw.ts'
import { BeginsFrom, PictureBar, PictureFirst } from '../ui/Pictures.tsx'
import { Safe } from '../ui/Safe.tsx'
import { AfterLine, ListenLine, sayAfter, useAfter, AskedHere, AskedOf, CheckStart, SteeredLines, useChecks, BranchList, BothStart, BothView, handTo, MoreWaiting, sayMore, sayOwn, tellBot, toldTo, TriesStart, UnkeptBelow, UnkeptSays, UnkeptLine, UntilChoice, useBoth, useSuggest, useTries, Tips, WhileAway } from '../work/index.ts'
import { useAway } from '../lib/away.ts'
import { attach, take } from '../lib/files.ts'
import { Blind, Drafts, Files, pasted, useReady } from '../ui/Files.tsx'
import { Faster } from '../ui/Faster.tsx'
import { MendHere } from '../ui/Faults.tsx'
import { NoAnswer } from '../ui/First.tsx'
import { Held, useHeld } from '../ui/Held.tsx'
import { Wall } from '../ui/Wall.tsx'
import { Figure, type Does } from '../ui/Figure.tsx'
import { workingTool } from '../lib/signs.ts'
import { sendOff, stage, tellAll, useAlive } from '../lib/alive.ts'
import { listOf } from '../lib/groups.ts'
import { autoOf, Took } from '../ui/Auto.tsx'
import { Alone, Duo, NextTo } from '../ui/Duo.tsx'
import { Later } from '../ui/Later.tsx'
import { EFFORT } from '../ui/LockGrid.tsx'
import { Memory } from '../ui/Slide.tsx'
import { AnswerText } from '../ui/Written.tsx'
import { Translation } from '../ui/Translated.tsx'
import { Inside } from '../ui/Inside.tsx'
import { Marked } from '../ui/Marked.tsx'
import { More } from '../ui/More.tsx'
import { Before, From, Noting } from '../ui/Notes.tsx'
import { EffortSign, Pace } from '../ui/Pace.tsx'
import { Maker } from '../ui/Maker.tsx'
import { Pop } from '../ui/Pop.tsx'
import { MissingButton } from '../ui/Missing.tsx'
import { WayOut } from '../ui/WayOut.tsx'
import { GoOn, Protect } from '../ui/Protect.tsx'
import { Sent } from '../ui/Sent.tsx'
import { ModeSizes, ResearchAnswer } from '../ui/Research.tsx'
import { Room } from '../ui/Room.tsx'
import { Picks } from '../ui/Picks.tsx'
import { Returned, Under } from '../ui/Under.tsx'
import { lastChangesOf, promptsOf } from '../lib/transcript.ts'
import { Found, Pages, Sources, usePages, webWords } from '../ui/Web.tsx'
import { Middle } from '../ui/Space.tsx'
import { useVoiceTools } from '../voice/VoiceTools.tsx'
import { useTalkButton } from '../talk/Talk.tsx'
import { AskCard, Changes, Deeds, Facts, Steps } from './Code.tsx'
import { ChooseServices } from './Services.tsx'
import { TeamNote } from './TeamNote.tsx'
import { PlanReady } from '../ui/PlanReady.tsx'
import { PlanRests } from '../ui/PlanRun.tsx'
import { NotesOffer } from '../ui/Project.tsx'
import { AfterMeeting, Began, Letter, MateHello, MateTop } from './Letters.tsx'
import { showNote } from '../lib/notes.ts'
import { Paper } from '../ui/Paper.tsx'
import { PausedCard, useMissing, usesPages } from './Using.tsx'

/** Loaded when it is first opened: most chats never need it. */
const TerminalPane = lazy(() => import('../terminal/TerminalPane.tsx').then((m) => ({ default: m.TerminalPane })))

export function Chat(): ReactNode {
  const { sessions, open, start } = useParts('sessions', 'open', 'start')
  const models = useModels()
  const session = sessions.find((s) => s.id === open)
  // Not the messages themselves: only the part that shows them is drawn again while an answer grows.
  const some = useApp((s) => !!(open && s.messages[open]?.length)), known = useApp((s) => !open || !!s.messages[open])
  const asking = useApp((s) => (open ? s.messages[open]?.at(-1)?.steps?.flatMap((x) => x.calls).find((c) => c.state === 'asking') : undefined))
  const [over, setOver] = useState(false), theme = useApp((s) => s.settings?.theme), wall = session?.wall ?? theme?.wall
  const loose = isLoose(session, start), add = (files: File[]): void => { if (files.length && useDraw.getState().turned === (session?.id ?? 'new')) return void beginFrom(session?.id ?? null, files); if (files.length && loose) notify('A chat that isn’t kept takes no files.'); else if (files.length && models.length) void (async () => { const s = session ?? await beginSession(); if (s) attach(s.id, files) })() }
  const holds = (e: DragEvent): boolean => e.dataTransfer.types.includes('Files') && !pulledPart(e.dataTransfer), part = useLift((s) => !!s.lift?.from)
  // Before the first message, the box stands in the middle of the page. It is the same box, so nothing in it gets lost when it moves down.
  const both = useBoth(session?.kind === 'chat' ? session.id : null), held = useChecks(session && !session.unkept ? session.id : null).some((c) => !c.messageId), begin = !some && known && !both && !held, folder = session ? session.folder : start.folder, kind = session?.kind ?? start.kind, bot = useBot(session ? session.botId : start.botId)
  const room = useRef<HTMLDivElement>(null)
  useEffect(() => { stage({ at: begin ? 'start' : 'chat', room: room.current }) }, [begin])
  // The list of the chats opens and closes beside it, and the side view too.
  useEffect(() => { const sizes = new ResizeObserver(tellAll); sizes.observe(room.current!); return () => sizes.disconnect() }, [])
  // Only after everything above: what is asked for has to be the same each time.
  // Without a model everything is still there to see and to write into. What is sent then waits for the first one.
  const none = models.length === 0
  return (
    <section className={`chat ${bot && kind === 'chat' ? 'letters' : ''} ${wall && wall.art !== 'none' ? 'walled' : ''}`} onDragOver={(e) => { if (holds(e)) { e.preventDefault(); setOver(true) } else if (pulledPart(e.dataTransfer)) e.preventDefault() }} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false) }} onDrop={(e) => { if (letGo(e, session?.id ?? null)) { e.preventDefault(); return } if (!e.dataTransfer.files.length) return; e.preventDefault(); setOver(false); add([...e.dataTransfer.files]) }}>
      {wall && !theme?.everywhere && !worldOf(wall.art) && <Wall wall={wall} />}
      {part && !over && <div className="drop-chat" aria-hidden="true"><p>Let go here to have it in the chat, or on the message to send it along</p></div>}
      {over && <div className="drop-here"><h2>{loose ? 'This chat takes no files' : 'Drop your files here'}</h2></div>}
      <div className={`room ${begin ? 'begin' : ''}`} ref={room}>
        {begin ? bot && kind === 'chat' ? <MateHello bot={bot} /> : <div className="hello"><Greets /><h1>{kind === 'work' && folder ? `What should we do in ${folderName(folder)}?` : kind === 'work' ? 'What should we do on this computer?' : !session && start.research ? 'What do you want to know?' : bot ? `You and ${bot.name}` : 'What are we working on?'}</h1></div>
          : <div className="read">{session && (bot && kind === 'chat' ? <MateTop session={session} bot={bot} /> : <Top session={session} />)}{session && <Messages session={session} />}<Inside of="chat" /></div>}
        {session && <Protect session={session} />}
        {hasSide() && <Middle session={session} />}
        {session && !begin && hasSide() && <>{!none && <Marked draft={session.id} />}</>}
        {begin && session && <Returned session={session} />}
        {none && !begin && <NoAnswer of={session?.id ?? 'new'} />}
        <Composer session={session} asking={asking} onFiles={add} />
        {!begin && hasSide() && <div className="below-box">{loose && <UnkeptBelow />}</div>}
        {none && begin && <NoAnswer of={session?.id ?? 'new'} />}
        {begin && !bot && <Kinds session={session} />}
        {begin && !bot && !none && !session && !loose && <WhileAway otherwise={<Tips />} />}
      </div>
      {hasSide() && <Paper />}
      {kind === 'work' && folder && <Bottom folder={folder} draft={session?.id ?? 'new'} />}
    </section>
  )
}

/** The logo of the start page. Where the background lives, it is made of sparks, and in the swarm it is the one the sparks fly together to. */
function Greets(): ReactNode {
  const box = useRef<HTMLSpanElement>(null), world = useAlive((s) => s.world), figures = useAlive((s) => s.figures)
  useEffect(() => { stage({ at: 'start', heart: box.current }); return () => stage({ heart: null }) }, [])
  return <span className="greets" ref={box}>{!(world === 'swarm' && figures) && <Figure size={212} />}</span>
}

/** Nothing of this chat is written down, so whatever would do that isn't offered in it. */
const isLoose = (session: Session | undefined, start: Start): boolean => (session ? !!session.unkept : !!start.unkept && start.kind === 'chat' && !start.folder)

/** Below the box on the start page: chat or work, and what that means. */
function Kinds({ session }: { session: Session | undefined }): ReactNode {
  const { start, settings, sessions, bots } = useParts('start', 'settings', 'sessions', 'bots'), models = useModels(), missing = useMissing()
  const kind = session?.kind ?? start.kind, folder = session ? session.folder : start.folder, research = !session && kind === 'chat' && !!start.research
  const modelId = session?.modelId ?? start.change.modelId ?? settings?.roles[kind] ?? settings?.mainModelId ?? models[0]?.id ?? null
  const where = useWhere({ kind, folder, web: session?.web ?? start.change.web, pair: session ? session.pair : start.change.pair !== undefined ? start.change.pair : usualPair(sessions, kind, modelId), auto: session ? autoOf(session) : { model: !start.change.modelId, effort: true } }, modelId, research)
  const put = (f: string | null): void => { if (session) void attempt(() => client.ask('sessions.update', { id: session.id, folder: f })); else useApp.setState({ start: { ...start, folder: f } }) }
  const another = async (): Promise<void> => { const f = await window.bridge.pick('folder'); if (f) put(f) }
  return (
    <div className="kinds">
      {!session && <Choice name="kind" value={kind} options={(Object.keys(KIND) as SessionKind[]).map((k) => ({ value: k, label: KIND[k].name }))} onChange={(k) => { if (k !== kind) newChat({ kind: k, change: { modelId: start.change.modelId }, ...(start.botId && (k === 'chat' || bots.find((b) => b.id === start.botId)?.tools.includes('work')) ? { botId: start.botId } : {}) }) }} />}
      {!session && <Who botId={start.botId} />}
      {!session && start.unkept && kind === 'chat' && !start.folder ? <UnkeptSays where={where} /> : <p>{research ? RESEARCH : KIND[kind].text} {where}</p>}
      {kind === 'work' && missing && <p>{missing}</p>}
      {kind === 'work' && (folder
        ? <p className="folders"><span className="path">{folder}</span><button type="button" className="link alone" onClick={() => void attempt(another)}>Another folder</button><button type="button" className="link alone" onClick={() => put(null)}>No folder</button></p>
        : <p className="folders"><button type="button" className="link alone" onClick={() => void attempt(another)}>Choose a folder</button>{recentFolders(sessions).map((f) => <button key={f} type="button" className="link alone" title={f} onClick={() => put(f)}>{folderName(f)}</button>)}</p>)}
    </div>
  )
}

/** A chat that begins with one of the bots says what that one is for. They are chosen on the left. */
function Who({ botId }: { botId: string | undefined }): ReactNode { const line = useApp((s) => s.bots.find((b) => b.id === botId)?.line); return line ? <p className="who-says">{line}.</p> : null }

/** The terminal below the session. Its upper edge can be dragged, or moved with the arrow keys. */
function Bottom({ folder, draft }: { folder: string; draft: string }): ReactNode {
  const open = useApp((s) => s.terminal)
  const [height, setHeight] = useState(() => Number(localStorage.getItem('terminal-height')) || 260)
  const box = useRef<HTMLDivElement>(null)
  const fits = (h: number): number => Math.round(Math.max(140, Math.min(h, innerHeight - 330)))
  const set = (h: number): void => { setHeight(fits(h)); localStorage.setItem('terminal-height', String(fits(h))) }
  if (!open) return null
  return (
    <div className="bottom" ref={box} style={{ height: fits(height) }}>
      <div className="bottom-edge" role="separator" aria-orientation="horizontal" aria-label="Height of the terminal" aria-valuenow={height} tabIndex={0}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) set(box.current!.getBoundingClientRect().bottom - e.clientY) }}
        onKeyDown={(e) => { if (e.key === 'ArrowUp') set(height + 20); if (e.key === 'ArrowDown') set(height - 20) }} />
      <Suspense fallback={null}><TerminalPane folder={folder} draft={draft} /></Suspense>
    </div>
  )
}


/** The browser, right beside the modes. A second click puts it away again. */
function Browse(): ReactNode {
  const on = useSide((s) => s.open && s.kind === 'browser')
  return <button type="button" className={`pop-button browse ${on ? 'on' : ''}`} aria-pressed={on} aria-label="Browser" title={on ? 'Put the browser away. Its pages stay' : 'Open the browser beside the chat'} onClick={() => (on ? wholeSide() : openSide('browser'))}><Icon name="globe" /><span>Browser</span></button>
}
/** Who speaks here. A click hands the chat to somebody else, and the next message goes to them. */
function Speaker({ session }: { session: Session }): ReactNode {
  const bots = useApp((s) => s.bots), all = bots.filter((b) => b.on && (session.kind === 'chat' || b.tools.includes('work'))), now = bots.find((b) => b.id === session.botId) ?? bots[0], [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null)
  useAway(box, open, () => setOpen(false))
  if (!now || (all.length < 2 && !session.botId)) return null
  return (
    <div className="to-work speaker" ref={box}>
      <button type="button" className="where with-bot" aria-expanded={open} title={`${now.name} answers here`} onClick={() => setOpen(!open)}><BotFace of={now} size={22} />{now.name}</button>
      {open && <div className="memory-pop small" role="dialog" aria-label="Who answers"><Picks name="Who answers" kind="pick" all={all.map((b) => ({ id: b.id, name: b.name, sign: <BotFace of={b} size={22} />, say: b.line ? `${b.line}.` : '', on: b.id === now.id, off: session.state !== 'idle', act: () => { setOpen(false); if (b.id !== now.id) handTo(b, session.id, session.kind) } }))} /><button type="button" className="link" onClick={() => go('bots', now.id)}>What {now.name} may do</button>{all.some((b) => b.id !== now.id) && <><h3>Tell a bot about this chat</h3><Picks name="Tell a bot about this chat" kind="do" all={all.filter((b) => b.id !== now.id).map((b) => ({ id: b.id, name: b.name, sign: <BotFace of={b} size={22} />, say: 'It then follows this, and the chat stays as it is.', act: () => { setOpen(false); void tellBot(b, session.id) } }))} /></>}</div>}
    </div>
  )
}
function Top({ session }: { session: Session }): ReactNode {
  const [name, setName] = useState<string | null>(null)
  const [turn, setTurn] = useState(0), branch = useBranch(session.folder, `${session.state} ${turn}`), panel = useApp((s) => s.panel)
  const choose = async (): Promise<void> => { const folder = await window.bridge.pick('folder'); if (folder) await client.ask('sessions.update', { id: session.id, folder }) }
  const save = (): void => { if (name?.trim() && name !== session.title) void attempt(() => client.ask('sessions.update', { id: session.id, title: name })); setName(null) }
  return (
    <header className="chat-top">
      {name === null ? <button type="button" className="chat-title" title="Rename" onClick={() => setName(session.title)}>{session.title}</button>
        : <input className="chat-title" autoFocus value={name} aria-label="Name of this chat" onChange={(e) => setName(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') save(); if (e.key === 'Escape') { e.preventDefault(); setName(null) } }} />}
      <Speaker session={session} />
      {session.folder && (branch ? <Branch session={session} folder={session.folder} branch={branch} onTurn={() => setTurn((n) => n + 1)} /> : <span className="where" title={session.folder}>{folderName(session.folder)}</span>)}
      {session.kind === 'work' && !session.folder && <button type="button" className="where" title="So it can work with your files there" disabled={session.state !== 'idle'} onClick={() => void attempt(choose)}>Choose a folder</button>}
      {session.unkept ? <UnkeptLine sessionId={session.id} /> : session.kind === 'chat' && <ToWork session={session} />}
      <div className="chat-side">{!panel && <IconButton icon="write" tip="New chat, Ctrl N" onClick={() => newChat()} />}<Room session={session} /></div>
    </header>
  )
}

/** The name of the folder opens the branches of the project. */
function Branch({ session, folder, branch, onTurn }: { session: Session; folder: string; branch: string; onTurn: () => void }): ReactNode {
  const [open, setOpen] = useState(false), box = useRef<HTMLDivElement>(null)
  useAway(box, open, () => setOpen(false))
  return (
    <div className="to-work of-folder" ref={box}>
      <button type="button" className="where" title={folder} aria-expanded={open} onClick={() => setOpen(!open)}>{folderName(folder)}<i>{branch}</i></button>
      <AnimatePresence>
        {open && <motion.div className="memory-pop" role="dialog" aria-label="Branches of the project" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16 }}><h3>Branches</h3><BranchList sessionId={session.id} onDone={() => { setOpen(false); onTurn() }} /></motion.div>}
      </AnimatePresence>
    </div>
  )
}

/** The one way from a chat to work. There is none back, so it says first what that means. */
function ToWork({ session }: { session: Session }): ReactNode {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), box = useRef<HTMLDivElement>(null)
  useAway(box, open, () => setOpen(false))
  const turn = (folder?: string): Promise<unknown> => client.ask('sessions.update', { id: session.id, kind: 'work', ...(folder ? { folder } : {}) })
  const run = (what: () => Promise<unknown>): void => { setBusy(true); void attempt(what).finally(() => { setBusy(false); setOpen(false) }) }
  return (
    <div className="to-work" ref={box}>
      <button type="button" className="where" aria-expanded={open} disabled={session.state !== 'idle'} onClick={() => setOpen(!open)}>Turn into work</button>
      <AnimatePresence>
        {open && (
          <motion.div className="memory-pop" role="dialog" aria-label="Turn this chat into work" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.16 }}>
            <h3>Turn this chat into work</h3>
            <p>{TO_WORK}</p>
            <div className="memory-acts">
              <button type="button" disabled={busy} onClick={() => run(async () => { const folder = await window.bridge.pick('folder'); if (folder) await turn(folder) })}><b>With a folder</b><span>You choose it next.</span></button>
              <button type="button" disabled={busy} onClick={() => run(() => turn())}><b>Without a folder</b><span>Only web pages and programs. You can add one later.</span></button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}

const NONE: Message[] = []
function Messages({ session }: { session: Session }): ReactNode {
  const list = useApp((s) => s.messages[session.id] ?? NONE), pages = usePages(list), prompts = promptsOf(list), changed = lastChangesOf(list)
  // A session with a card tells teammates about its state and files, also without a word from the model.
  const card = useApp((s) => { const mine = Object.values(s.teams).filter((v) => v.team?.mine.some((x) => x.sessionId === session.id)); return mine.length ? (mine.some((v) => v.team?.code) ? 'files' : 'card') : null })
  const team = card ?? (session.folder && list.some((x) => x.steps?.some((y) => y.calls.some((c) => c.tool.startsWith('team_')))) ? 'card' : null)
  const box = useRef<HTMLDivElement>(null)
  const follow = useRef(true)
  const last = list.at(-1), bot = useBot(session.kind === 'chat' ? session.botId : undefined)
  // A job says the same words to its bot each time. They are no message of the user, so they don't stand there.
  const seen = bot ? list.filter((m) => m.role !== 'user' || !m.schedule) : list, { from, near } = useTail(session.id, seen.length, box)
  const waiting = useApp((s) => s.waiting), later = waiting.filter((w) => w.sessionId === session.id)
  // Follow the answer while the reader is at the bottom, and leave them alone when they scroll up to read.
  const down = (): void => { const b = box.current; if (b && follow.current) b.scrollTop = b.scrollHeight }
  useLayoutEffect(down, [last, list.length, later.length, session.state])
  const two = !!useBoth(session.kind === 'chat' ? session.id : null)
  useLayoutEffect(() => { if (two) { follow.current = true; down() } }, [two])
  // The room gets smaller when a question or the terminal opens. The newest words stay in view.
  useEffect(() => { const sizes = new ResizeObserver(down); sizes.observe(box.current!); return () => sizes.disconnect() }, [])
  return (
    <Pages value={pages}><div className="messages" ref={box} onScroll={(e) => { const b = e.currentTarget; follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; near() }}>
      <div className="column">{bot && !from && <Began session={session} />}{seen.slice(from).map((m, i) => <Safe key={m.id} of={m} instead={<p className="as-written">{m.text}</p>}>{m.role === 'user' ? <Sent m={m} session={session} /> : m.continues ? <Before m={m} /> : bot ? <Letter m={m} session={session} bot={bot} next={seen[from + i + 1]?.role === 'assistant'}><Answer m={m} asked={prompts.get(m.id)} lastChange={m.id === changed} session={session} last={m === last} team={team} /></Letter> : <Answer m={m} asked={prompts.get(m.id)} lastChange={m.id === changed} session={session} last={m === last} team={team} />}{m.forked && <From from={m.forked} />}</Safe>)}<AskedHere sessionId={session.id} />{bot && session.kind === 'chat' && <AfterMeeting bot={bot} session={session} />}<Returned session={session} />{session.state === 'answering' && last?.role === 'assistant' && last.state !== 'streaming' && <Noting />}{later.map((m) => <Later key={m.id} text={m.text} files={m.files} note={m.held ? `From your phone, not sent. ${m.held}` : 'From your phone. It goes when the chat is free.'} onSend={m.held ? () => void attempt(() => client.ask('phones.go', { id: m.id })) : undefined} onDrop={() => void attempt(() => client.ask('phones.drop', { id: m.id }))} />)}{session.kind === 'chat' && <BothView sessionId={session.id} />}</div>
    </div></Pages>
  )
}

/** Drawn again only when something in it changes, so a long chat costs no more than a short one while the model writes. */
const Answer = memo(function Answer({ m, asked, lastChange, session, last, team }: { m: Message; asked: string | undefined; lastChange: boolean; session: Session; last: boolean; /** What teammates see of this session. */ team: 'card' | 'files' | null }): ReactNode {
  const { settings } = useParts('settings'), starting = useApp((s) => last && s.engine.state === 'starting')
  const models = useModels()
  const [shown, setShown] = useState(false)
  const { who, why } = whoWords(m, (id) => models.find((x) => x.id === id)?.name ?? plainName(id))
  const calls = m.steps?.at(-1)?.calls
  // A command can use the internet by itself, so the promise below only holds without one.
  const linked = useApp((s) => s.services), went = (tool: string): boolean => !!m.steps?.some((s) => s.calls.some((c) => c.tool === tool && (c.state === 'done' || c.state === 'failed') && !c.held))
  // The tool of a service has its name, with a line in place of each hyphen.
  const used = [...(went('github') ? ['GitHub'] : []), ...linked.filter((s) => went(s.id.replaceAll('-', '_'))).map((s) => s.name)]
  const ran = m.steps?.some((s) => s.calls.some((c) => c.tool === 'run_command' && c.risk !== 'read' && (c.state === 'done' || c.state === 'failed')))
  // While a tool works or waits, its own line says so.
  const thinking = m.state === 'streaming' && !m.research && !m.text && !calls?.some((c) => c.state === 'asking' || c.state === 'running' || c.state === 'waiting')
  // The ring turns while the model works, and rests while a question waits for you.
  const asks = m.research?.state === 'needs-you' || (calls?.some((c) => c.state === 'asking') ?? false)
  const tool = m.state === 'streaming' ? workingTool(calls) : null, does: Does = m.state !== 'streaming' || asks ? 'rest' : tool ? 'tool' : m.text && !m.redoing ? 'write' : starting && !m.thinking && !m.steps ? 'load' : 'think'
  // All models of the group are at their limit. Then nobody thinks, and the line says when it goes on.
  const held = useHeld(session, m, last)
  const thoughts = (m.thinking || thinking) && (
    <button type="button" className={`thinking ${thinking ? 'live' : ''}`} aria-expanded={shown} disabled={!m.thinking} onClick={() => setShown(!shown)}>
      {thinking ? (m.thinking || m.steps ? 'Thinking' : starting ? 'Loading the model' : 'Reading') : shown ? 'Hide the thinking' : 'Show the thinking'}
    </button>
  )
  return (
    <article className="answer">
      <Took m={m} session={session} last={last} />
      {m.task && <h3 className="task-name">{m.task.title}</h3>}
      <Steps m={m} />
      <Found m={m} session={session} />
      {!thinking && thoughts}
      <AnimatePresence initial={false}>
        {shown && m.thinking && <motion.div className="thoughts" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}><p>{m.thinking}</p></motion.div>}
      </AnimatePresence>
      <Alone m={m} />
      {/* A report ends with its own list of sources. */}
      {m.research ? <ResearchAnswer m={m} session={session} /> : <>{m.text && <AnswerText id={m.id} sessionId={session.id} text={shownWords(m.task?.title === LOOK ? faultWords(m.text) : m.text, { work: session.kind === 'work', grows: m.state === 'streaming' })} asked={asked} grows={m.state === 'streaming'} />}{m.unfound && <p className="unfound">Not found in what was read: {m.unfound.join(', ')}</p>}<Sources m={m} /></>}
      {last && m.task?.title === LOOK && session.state === 'idle' && <MendHere session={session} m={m} />}
      <Files files={m.files} />
      <StoreCards message={m} sessionId={session.id} />
      {m.state === 'failed' && !m.research && <p className="failed">{m.error}</p>}
      {!m.research && (m.state === 'stopped' || (m.state === 'failed' && (m.steps || m.halt))) && <p className="stopped">{m.state === 'stopped' && <span>Stopped here.{cutWords(m)}</span>}{last && !m.task && (m.steps || m.halt) && session.state === 'idle' && <GoOn session={session} m={m} />}</p>}
      {last && session.state === 'idle' && m.missing && <MissingButton session={session} m={m} />}
      {last && <WayOut session={session} m={m} />}
      {last && m.state === 'done' && session.state === 'idle' && <Faster session={session} />}
      <Finds sessionId={session.id} m={m} />
      <ListenLine session={session} m={m} />
      <Deeds session={session} m={m} />
      <SteeredLines session={session} m={m} />
      <Facts session={session} m={m} last={last} />
      <Changes session={session} m={m} lastChange={lastChange} />
      <AskedOf session={session} m={m} last={last} faults />
      <Under session={session} m={m} last={last}>
        {m.stats && who && <p className="receipt">{m.bot ? `${m.bot}, with ` : ''}{who}, {m.stats.seconds < 60 ? seconds(m.stats.seconds) : m.stats.seconds >= 3_600 ? `${Math.floor(m.stats.seconds / 3_600)} h ${Math.round((m.stats.seconds % 3_600) / 60)} min` : m.stats.seconds >= 600 ? `${Math.round(m.stats.seconds / 60)} min` : `${Math.floor(m.stats.seconds / 60)} min ${Math.round(m.stats.seconds % 60)} s`}{settings?.level === 'advanced' ? `, ${m.stats.writePerSecond} tokens per second, ${m.stats.readTokens.toLocaleString()} read and ${m.stats.cachedTokens.toLocaleString()} reused` : ''}. {journey(m.stats, !!ran, usesPages(m), team, used)}{why}{m.state !== 'stopped' && cutWords(m)}</p>}
      </Under>
      {m.state !== 'streaming' && <Translation session={session} id={m.id} />}
      {last ? <div className="mark"><Figure size={56} does={does} tool={tool} />{held ? <Held group={held} /> : m.state === 'streaming' && m.redoing ? <span className="thinking live" role="status">{m.redoing === 'checking' ? 'Checking it once more' : 'Writing it anew'}</span> : thinking && thoughts}</div> : thinking && thoughts}
    </article>
  )
})

const seconds = (s: number): string => { const n = Math.max(1, Math.round(s)); return n === 1 ? '1 second' : `${n} seconds` }
/** Where the words of an answer went and what that cost. It promises only what is certain. */
function journey({ sentTo, sentFiles, cost, webAsked, webOpened, hurried }: AnswerStats, ran: boolean, pages: boolean, team: 'card' | 'files' | null, used: string[]): string {
  const web = `${webWords({ webAsked, webOpened })}${used.length ? ` It used ${listOf(used)}.` : ''}`
  const commands = `${ran ? ' The commands may have used the internet.' : ''}${pages ? ' The pages came through the browser, so those sites know about the visit.' : ''}${web}${team ? ` Your team sees the card of this chat${team === 'files' ? ' and the files it changed' : ''}.` : ''}${hurriedWords({ hurried })}`
  const price = cost === undefined ? '' : cost === null ? ', at a price the app doesn\'t know' : cost.usd === 0 ? ', free' : cost.from === 'provider' ? `, ${dollars(cost.usd)}` : `, about ${dollars(cost.usd)}`
  if (sentTo?.length) return `Sent to ${listOf(sentTo)}${sentFiles?.length ? `, with ${sentFiles.length === 1 ? sentFiles[0] : `${sentFiles.length} files`}` : ''}${price}.${commands}`
  return ran || pages || web || team ? `The model ran on this computer.${commands}` : `Nothing left this computer.${commands}`
}

function Composer({ session, asking, onFiles }: { session: Session | undefined; asking: ToolCall | undefined; onFiles: (all: File[]) => void }): ReactNode {
  const { settings, grids, sessions, outside, providers, start, bots } = useParts('settings', 'grids', 'sessions', 'outside', 'providers', 'start', 'bots')
  const models = useModels()
  // Each chat keeps its own unsent words.
  const draftOf = session?.id ?? 'new', text = useWords((s) => s[draftOf] ?? ''), kind = session?.kind ?? start.kind
  const [duo, setDuo] = useState(false), [place, setPlace] = useState({ bottom: '100%', most: 0 })
  const area = useRef<HTMLTextAreaElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const modelId = standIn(session?.modelId) ?? session?.modelId ?? start.change.modelId ?? settings?.roles[kind] ?? settings?.mainModelId ?? models[0]?.id ?? null
  const model = models.find((m) => m.id === modelId)
  const grid = modelId ? grids[modelId] : undefined
  const pair: PairInput | undefined = session ? session.pair : start.change.pair !== undefined ? start.change.pair ?? undefined : usualPair(sessions, kind, modelId), light = pair && (models.find((m) => m.id === pair.light)?.name ?? plainName(pair.light)), to = useTo((s) => (pair ? s[draftOf] : undefined))
  const effort = session?.effort ?? start.change.effort ?? first(grid), contextTokens = session?.contextTokens ?? start.change.contextTokens ?? (model && model.where !== 'here' ? 131_072 : 32_768)
  // On the start page nothing is chosen yet, so both are on until the user picks something.
  const auto = pair ? { model: false, effort: false } : session ? autoOf(session) : { model: !start.change.modelId, effort: start.change.effort === undefined }
  const answering = session !== undefined && session.state !== 'idle'
  // Who writes to a bot picks no model and no effort: the bot has its own.
  const mate = useBot(kind === 'chat' ? session ? session.botId : start.botId : undefined)
  // While a research runs, words in the box go to it as a wish.
  const led = useApp((s) => !!session && running(s.messages[session.id]?.at(-1))), chosen = useMode((s) => (session ? s[session.id] : undefined)), mode = session ? (answering || kind !== 'chat' ? undefined : chosen) : kind === 'chat' ? start.research : undefined
  const terminal = useApp((s) => s.terminal)
  const folder = session ? session.folder : start.folder
  // The same rule as in the service: as last time in this folder, else as the settings say.
  const permission = session?.permission ?? start.change.permission ?? sessions.find((s) => s.kind === kind && s.folder === folder)?.permission ?? (kind === 'chat' ? null : settings?.asks.work) ?? (settings?.level === 'vibe' ? 'ask-always' : 'ask-risky'), right = rightOf(permission, !!folder)

  useEffect(() => { if (model && modelId && !grid) void attempt(() => refreshGrid(modelId)) }, [modelId, grid, !model])
  useEffect(() => { area.current?.focus() }, [session?.id])
  useLayoutEffect(() => { const a = area.current; if (a) { a.style.height = '0'; a.style.height = `${Math.min(a.scrollHeight, 260)}px` } }, [text])
  const picker = useRef<HTMLInputElement>(null)
  /** What the plus menu opened, and what the next message has to reach. Both belong to one chat. */
  const [tool, setTool] = useState<{ what: 'until' | 'tries' | 'both' | 'asked'; id: string } | null>(null), [goal, setGoal] = useState<{ id: string; until: Until } | null>(null), sheet = tool && tool.id === session?.id ? tool.what : null, until = goal && goal.id === session?.id ? goal.until : null
  const tries = useTries(kind === 'work' && folder ? session?.id : null)
  const toolBox = useRef<HTMLDivElement>(null)
  useAway(toolBox, !!sheet, () => setTool(null))
  // These need a chat that is there. The words written so far go along.
  const openTool = (what: 'until' | 'tries' | 'both' | 'asked'): void => void (async () => { const s = await target(); if (!s) return; if (!session && text) { writeWords('new', ''); writeWords(s.id, text) } setTool({ what, id: s.id }) })()
  const endTool = (): void => { setTool(null); area.current?.focus() }
  const suggest = useSuggest({ sessionId: session?.id, kind, text, area, write: (t) => writeWords(draftOf, t) })
  const files = useReady(session?.id), canSend = files.ready && (files.some || !!text.trim())
  const sees = models.filter((m) => m.sees), other = sees.find((m) => m.where === 'here') ?? sees.find((m) => m.group === model?.group) ?? sees[0]
  const target = async (): Promise<Session | undefined> => { if (session) await attempt(() => giveStandIn(session)); return session ?? beginSession() }
  // While the AI works, words go to it with its next step. Files can't.
  // The message box turned to pictures: what is written there is drawn, and no model for words is asked. It belongs to one chat.
  const picture = useDraw((s) => s.turned) === draftOf
  const loose = isLoose(session, start), adds = answering && !led && !files.some && hasSide() && !loose && !picture
  const makePicture = async (words: string): Promise<void> => {
    if (!words || answering) return
    if (!useDraw.getState().state) await loadDraw()
    if (!readyModel(useDraw.getState().state, useDraw.getState().form.modelId)) return
    writeWords(draftOf, ''); turn(null)
    const s = await target()
    if (!s || !(await sayPicture(s.id, words))) { writeWords(s?.id ?? 'new', words); turn(s?.id ?? 'new') }
  }
  const pictures = async (): Promise<void> => {
    turn(draftOf); area.current?.focus()
    await loadDraw()
  }
  const after = useAfter(mate?.id, session), answers = after && !asking && !picture && !mode && !answering && !files.some ? after : null
  const send = (): void => {
    const t = text.trim()
    if (answers && t) { writeWords(draftOf, ''); return void (async () => { const s = await target(); if (!s || !(await sayAfter(answers, s.id, t))) writeWords(s?.id ?? 'new', t) })() }
    // The words stay in the box until there is somebody to answer them.
    // Opening a page and other easy wishes need no model: the app does them itself, so these words go. The same cases as in the core.
    const amid = !!(session && useApp.getState().messages[session.id]?.length), opens = !models.length && !picture && !mode && !until && !files.some && !(session ? session.folder : start.folder) && (!session || session.state === 'idle') && !!(placeIn(t, amid) || atOnce(t, { now: new Date(), amid }))
    if (!models.length && !opens) return void (t && useAsked.setState({ id: draftOf, text: t }))
    if (picture) return void makePicture(t)
    // While the AI waits for an answer, what is sent is that answer.
    if (asking?.tool === 'ask_user' && session && t) { writeWords(draftOf, ''); return void attempt(() => sayOwn(session, asking, t).catch((e: unknown) => { writeWords(draftOf, t); throw e })) }
    // Words for a bot go to it, and the chat stays with whoever answers here.
    const told = session && toldTo(t, bots)
    if (told) { writeWords(draftOf, ''); return void tellBot(told.bot, session.id, told.words).then((ok) => { if (!ok) writeWords(draftOf, t) }) }
    if (led && t) { writeWords(draftOf, ''); return void attempt(() => client.ask('research.say', { sessionId: session!.id, text: t }).catch((e: unknown) => { writeWords(draftOf, t); throw e })) }
    if (adds && t) { writeWords(draftOf, ''); return void sayMore(session!.id, t).then((ok) => { if (!ok) writeWords(draftOf, [t, useWords.getState()[draftOf] ?? ''].filter(Boolean).join('\n\n')) }) }
    if (!canSend || answering || (mode && !t)) return
    sendOff(area.current, t)
    writeWords(draftOf, '')
    const half = pair && !mode ? takeTo(draftOf) : {}
    const added = session ? take(session.id) : null, reach = goal
    if (until) setGoal(null)
    void (async () => {
      const s = await target()
      if (mode) { const ok = s && await attempt(() => client.ask('research.start', { sessionId: s.id, task: t, size: mode })); if (ok) setMode(s.id, undefined); else { if (s) setMode(s.id, mode); writeWords(s?.id ?? 'new', (now) => (now.trim() ? `${t}\n\n${now}` : t)) } added?.put(); return }
      const ok = s && await attempt(() => client.ask('chat.send', { sessionId: s.id, text: t, ...(added?.ids.length ? { files: added.ids } : {}), ...(until ? { until } : {}), ...half }))
      if (!ok) { writeWords(s?.id ?? 'new', t); setTo(s?.id ?? 'new', half.to); setGoal(reach); added?.put() }
    })()
  }
  // It was sent when nobody was there to answer. Whoever changed the words since sends them again.
  const asked = useAsked((s) => s.id === draftOf && !!s.text && s.text === text.trim()), arriving = useApp((s) => Object.values(s.downloads).some((d) => d.kind === 'engine' && d.state !== 'done'))
  useEffect(() => { if (asked && models.length && !arriving) { useAsked.setState({ id: null, text: '' }); send() } }, [asked, models.length, arriving])
  const research = (size: ResearchSize | undefined): void => { if (session) return setMode(session.id, size); const { research: _, ...rest } = start; useApp.setState({ start: size ? { ...rest, research: size } : rest }) }
  const planning = session ? !!session.planning : !!start.change.planning
  const webOn = session?.web ?? start.change.web ?? true
  const change = (c: { effort?: Session['effort']; contextTokens?: number; modelId?: string; permission?: PermissionLevel; web?: boolean; services?: string[]; planning?: boolean; pair?: PairInput | null }): void => {
    if (c.pair !== undefined) setTo(draftOf, undefined)
    if (session) return void attempt(() => client.ask('sessions.update', { id: session.id, ...c }))
    // Another model has other steps and sizes, so what was chosen for the last one goes.
    const { effort: _, contextTokens: __, pair: ___, ...rest } = start.change
    useApp.setState({ start: { ...start, change: { ...(c.modelId ? rest : start.change), ...c } } })
  }
  const letPick = (what: 'model' | 'effort'): void => {
    if (session) return void attempt(() => client.ask('sessions.update', { id: session.id, auto: { [what]: true } }))
    const { modelId: _, effort: __, contextTokens: ___, ...rest } = start.change
    useApp.setState({ start: { ...start, change: what === 'model' ? { ...rest, ...(start.change.effort ? { effort: start.change.effort } : {}) } : { ...rest, ...(start.change.modelId ? { modelId: start.change.modelId } : {}) } } })
  }
  // The first file begins the session. The words written so far go along.
  const addFiles = (all: File[]): void => { if (!session && text && !loose && !picture) void (async () => { const s = await beginSession(); if (s) { writeWords('new', ''); writeWords(s.id, text); attach(s.id, all) } })(); else onFiles(all) }
  const voice = useVoiceTools({ draft: draftOf, sessionId: session?.id, text, area, busy: answering, plain: loose, read: (id) => useWords.getState()[id] ?? '', write: writeWords, session: async () => (await target())?.id })
  const talk = useTalkButton(async () => (await target())?.id)
  // Only models on this computer take turns.
  const here = (id: string | null | undefined): boolean => models.find((m) => m.id === id)?.where === 'here'
  /** Only one prompt is worked on at a time. A person never waits for an assistant longer than one step. */
  const waiting = session?.waits ? 'Comes next' : session?.state !== 'answering' && sessions.some((s) => s.state === 'answering' && !s.waits && !s.schedule && s.id !== session?.id) ? 'Comes next' : null
  const [whole, setWhole] = useState(false), drawing = useDraw((s) => s.state), painter = readyModel(drawing, null)
  const left = (group: string): string | undefined => models.find((m) => m.group === group && m.left)?.left
  useLayoutEffect(() => { if (sheet) setPlace(roomFor(frame.current!, 470)) }, [sheet])
  const askModels = (): void => {
    setTool(null); setDuo(false)
    // Someone may have added a model to their own server since the last look. What is left at a provider is asked once, and then after each answer.
    for (const c of outside.connections) if (c.where === 'here' || (!c.balance && providers.find((p) => p.kind === c.kind)?.reports.balance)) void client.ask('connections.refresh', { id: c.id }).catch(() => {})
  }
  return (
    <div className="composer" ref={frame}>
      <AnimatePresence>{session && asking && session.state === 'needs-you' && <AskCard key={asking.id} session={session} call={asking} />}</AnimatePresence>
      <AnimatePresence>{session && <PausedCard key="paused" session={session} />}</AnimatePresence>
      <AnimatePresence>{session && <PlanReady key="plan" session={session} onChange={() => area.current?.focus()} />}</AnimatePresence>
      <AnimatePresence>{session?.folder && !session.planning && !sheet && <NotesOffer key="notes" session={session} />}</AnimatePresence>
      <AnimatePresence>{session?.folder && <PlanRests key="plan-rests" session={session} />}</AnimatePresence>
      {session?.folder && !asking && !sheet && <TeamNote key={session.id} session={session} />}
      {voice.sheet}
      {talk.sheet}
      <AnimatePresence>
        {sheet && session && (
          <motion.div key={sheet} ref={toolBox} className="sheet tool-sheet" style={{ bottom: place.bottom, maxHeight: place.most }} role="dialog" aria-label={TOOL[sheet]} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.17 }} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); endTool() } }}>
            <header><h3>{TOOL[sheet]}</h3><button type="button" className="link" onClick={endTool}>Close</button></header>
            {sheet === 'asked' ? <CheckStart session={session} onDone={endTool} /> : sheet === 'until' ? <UntilChoice sessionId={session.id} value={until} onDone={(u) => { setGoal(u && { id: session.id, until: u }); endTool() }} onClose={endTool} />
              : sheet === 'tries' ? <TriesStart sessionId={session.id} text={text} onDone={() => { writeWords(draftOf, ''); endTool(); openSide(null) }} onClose={endTool} />
              : <BothStart sessionId={session.id} text={text} onDone={() => { writeWords(draftOf, ''); endTool() }} onClose={endTool} />}
          </motion.div>
        )}
      </AnimatePresence>
      {session && hasSide() && <MoreWaiting sessionId={session.id} onBack={(t) => { writeWords(draftOf, text.trim() ? `${t}\n\n${text}` : t); area.current?.focus() }} />}
      <div className="composer-box">
        {mode && <ModeSizes session={session} modelId={modelId} effort={effort} value={mode} onPick={research} />}
        <Drafts sessionId={session?.id} />
        {suggest.list}
        {answers && mate && <AfterLine of={answers} bot={mate} />}
        {until && <div className="until-on"><span title={until.check}>{!until.check ? 'Goes on until nothing you asked for is missing' : until.asked ? `Goes on until nothing you asked for is missing and this passes: ${until.check}` : `Goes on until this passes: ${until.check}`}</span><button type="button" className="link" onClick={() => openTool('until')}>Change</button></div>}
        {files.eyes && model && !model.sees && <Blind name={model.name} other={other && { name: other.name, place: other.many ? 'a group' : other.place }} onChoose={() => change({ modelId: other!.id })} onStore={() => go('store')} />}
        {picture && <BeginsFrom />}
        {picture && <PictureFirst />}
        <textarea onPaste={(e) => { const all = pasted(e.clipboardData); if (all.length) { e.preventDefault(); addFiles(all) } }} ref={area} rows={1} value={text} placeholder={asking?.tool === 'ask_user' ? 'Your own answer' : answers ? 'What came out of it?' : picture ? 'Describe the picture' : led ?'Add something, such as: leave out prices' : adds ? 'Add something while it works' : mode ? 'What should the report be about?' : mate ? `Write to ${mate.name}` : 'Write a message'} aria-label="Message" {...suggest.field} onChange={(e) => writeWords(draftOf, e.target.value)} onKeyDown={(e) => { if (suggest.onKeyDown(e)) return; if (!text && isPressed('↑', e) && editLast()) { e.preventDefault(); return } if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
        {voice.line}
        <div className="composer-row">
          {picture ? <PictureBar words={text} onWords={(t) => { writeWords(draftOf, t); area.current?.focus() }} onBack={() => { turn(null); area.current?.focus() }} /> : !mate && <>
          <Pop className="who" name="Who answers" wide={256} onOpen={() => { setWhole(false); askModels(); if (hasSide() && !useDraw.getState().state) void loadDraw() }} sign={<Maker name={(to === 'light' ? light : model?.name) ?? '?'} maker={model?.group} size={20} plain />} says={{ show: <><b>{to === 'light' ? light : model?.name ?? (modelId ? plainName(modelId) : 'Choose a model')}</b>{(to || light || auto.model) && <span>{to ? 'next message' : light ? `with ${light}` : 'Auto'}</span>}</>, read: `${model?.name ?? 'No model'}${light ? ` with ${light}` : ''}${auto.model ? ', chosen by the app' : ''}. Change it` }}>
            {(close) => duo && modelId ? <><header><button type="button" className="icon-button small" aria-label="Back" onClick={() => setDuo(false)}><Icon name="left" /></button><h3>Two models</h3></header>{kind === 'chat' && !answering && !mode && !loose && hasSide() && <button type="button" className="duo-way" onClick={() => { close(); openTool('both') }}><Icon name="people" /><span><b>Both answer</b><small>You see the two answers side by side.</small></span></button>}{kind === 'work' && folder && !answering && !tries && hasSide() && <button type="button" className="duo-way" onClick={() => { close(); openTool('tries') }}><Icon name="fork" /><span><b>Both try</b><small>Each works in its own copy, and you keep the better one.</small></span></button>}<p className="duo-help"><b>One helps</b><small>A light one takes the simple work.</small></p><Duo small kind={kind} strong={modelId} sessionId={session?.id} pair={pair} onChange={(p) => change({ pair: p })} /></> : <>
              <Picks name="Model" kind="pick" all={[
                ...(!pair && models.length > 0 ? [{ id: 'auto', name: 'Auto', icon: 'gauge' as const, note: auto.model && model ? model.name : undefined, say: 'The app picks what fits the task.', on: auto.model, act: () => { letPick('model'); close() } }] : []),
                ...(whole ? models : fewOf(models, sessions, model?.id ?? null)).map((m) => ({ id: m.id, name: m.name, sign: <Maker name={m.name} maker={m.group} size={18} plain />, ...(m.where === 'cloud' ? { note: <Icon name="cloud" /> } : {}), say: `${m.where === 'here' ? 'On this computer' : m.many ? `Takes turns between ${m.place}` : `At ${m.place}`}. ${m.note}.${left(m.group) ? ` ${left(m.group)} left.` : ''}`, on: m.id === model?.id && !auto.model, act: () => { change({ modelId: m.id }); close() } })),
              ]} />
              {pair && !mode && <><h3>Your next message goes to</h3><NextTo chat={draftOf} kind={kind} strong={modelId!} pair={pair} /></>}
              <Picks name="More" kind="do" all={[
                ...(hasSide() && !led ? [{ id: 'picture', name: painter?.name ?? 'Make a picture', icon: 'picture' as const, say: painter ? 'Draws what you describe. Any other model can ask it for a picture too.' : 'A model that draws on this computer. It has to be fetched first.', act: () => { void pictures(); close() } }] : []),
                ...(models.length > 1 && model ? [{ id: 'duo', name: 'Two models', icon: 'people' as const, note: light ? 'On' : undefined, say: light ? `${light} does the simple work.` : 'One helps the other, or both do the same.', act: () => setDuo(true) }] : []),
                ...(models.length > FEW ? [{ id: 'all', name: whole ? 'Show fewer' : `All ${models.length} models`, icon: 'more' as const, say: '', act: () => setWhole(!whole) }] : []),
              ]} />
            </>}
          </Pop>
          {grid && <Pop className="depth" name="How thorough" wide={216} sign={<EffortSign grid={grid} effort={effort} />} says={{ show: <span>{EFFORT[effort].name}</span>, read: `How thorough: ${EFFORT[effort].name}. Change it` }}>
            {() => <><Pace grid={grid} effort={effort} contextTokens={contextTokens} here={model?.where === 'here'} onPick={(e, c) => change(c === contextTokens ? { effort: e } : { effort: e, contextTokens: c })} auto={pair ? undefined : { on: auto.effort, pick: () => letPick('effort') }} />
              <div className="pop-slide"><Memory sizes={grid.cells.filter((c) => c.effort === effort)} value={contextTokens} words={(t) => `${pageCount(t)} pages`} onPick={(c) => change({ contextTokens: c })} /></div></>}
          </Pop>}
          {!led && <Pop className="modes" name="Modes" wide={230} on={planning || !!mode} sign={<Icon name={mode ? 'report' : planning ? 'plan' : 'tune'} />} says={{ show: <><span>{mode ? 'Research' : planning ? 'Plan first' : 'Modes'}</span></>, read: `Modes${planning ? ', plans first' : ''}${mode ? ', deep research' : ''}${settings?.web ? webOn ? ', with the web' : ', without the web' : ''}. Change them` }}>
            {() => <>
              <Picks name="Modes" kind="switch" all={[
                ...(loose ? [] : [{ id: 'plan', name: 'Plan first', icon: 'plan' as const, say: 'It looks, asks and writes a plan. Nothing else changes.', on: planning, act: () => change({ planning: !planning }) }]),
                ...(kind === 'chat' && settings?.web && !answering && !loose ? [{ id: 'research', name: 'Research', icon: 'report' as const, say: 'A long report from many pages, with its sources.', on: !!mode, act: () => research(mode ? undefined : 'normal') }] : []),
                settings?.web ? { id: 'web', name: 'Web search', icon: 'search', say: 'It looks things up when it needs to.', on: webOn, act: () => change({ web: !webOn }) } : { id: 'web', name: 'Web search', icon: 'search', say: 'The web is turned off in the settings. This leads there.', on: false, act: () => go('web') },
              ]} />
              {!loose && <ChooseServices chosen={session ? session.services ?? [] : start.change.services ?? (model?.where === 'here' ? sessions.find((s) => !s.schedule && s.services)?.services : null) ?? []} away={!!model && model.where !== 'here'} onChange={(services) => change({ services })} />}
            </>}
          </Pop>}
          {kind !== 'chat' && <Pop className="rights" name="What it may do" wide={230} sign={<Icon name={RIGHT[right.level]} />} says={{ show: <span>{right.name}</span>, read: `What it may do: ${right.name}. Change it` }}>
            {(close) => <><Picks name="Permission" kind="pick" all={rightsFor(!!folder).map((r) => ({ id: r.level, name: r.name, icon: RIGHT[r.level], say: r.text, on: r.level === right.level, act: () => { change({ permission: r.level }); close() } }))} />{planning && <p className="soft">While it plans, it only looks and writes the plan.</p>}</>}
          </Pop>}
          {hasSide() && <Browse />}
          </>}
          {waiting && <span className="soft" title="Another chat is working. Only one prompt is worked on at a time, so yours comes right after it.">{waiting}</span>}
          <span className="gap" />
          <input ref={picker} type="file" multiple hidden onChange={(e) => { const all = [...(e.target.files ?? [])]; e.target.value = ''; if (all.length) addFiles(all) }} />
          {!led && <More items={[
            ...(mode || loose ? [] : [{ name: 'Files', icon: 'clip' as const, note: 'Pictures, documents or code. You can also drop them anywhere in the chat.', act: () => picker.current?.click() }]),
            ...(hasSide() ? [{ name: 'Picture', icon: 'picture' as const, note: 'A model on this computer draws what you describe.', act: () => void pictures() }] : []),
            ...(hasSide() ? [{ name: 'Note', icon: 'write' as const, note: 'Write something down beside the chat.', act: () => showNote('new', true) }] : []),
            ...(kind === 'work' && folder ? [{ name: 'Terminal', icon: 'terminal' as const, note: 'Type commands of your own.', act: () => (hasSide() ? openSide('terminal') : useApp.setState({ terminal: !terminal })) }] : []),
            ...(kind === 'work' && folder && !answering && !planning ? [{ name: TOOL.until, icon: 'again' as const, note: 'It goes on until a check passes.', act: () => openTool('until') }] : []),
            ...(!mode && !loose && !answering ? [{ name: TOOL.asked, icon: 'plan' as const, note: 'Files against a mail, a task or a contract, point by point.', act: () => openTool('asked') }] : []),
            ...(hasSide() && !mode && !loose && !led ? [{ name: 'Rehearse a talk', icon: 'mic' as const, note: 'Say it out loud once. It tells you what you left out.', act: () => rehearseHere(session) }] : []),
            ...voice.extras,
          ]} />}
          {voice.button}
          {!mode && !led && !loose && !picture && talk.button}
          {/* Words can go to the AI while it works, and it can still be stopped. */}
          {adds && !!text.trim() && <IconButton icon="stop" tip="Stop" tipAt="above" onClick={() => void attempt(() => client.ask('chat.stop', { sessionId: session!.id }))} />}
          {answering && !((led || adds || asking?.tool === 'ask_user') && text.trim()) ? <IconButton icon="stop" look="main" tip={led ? 'Pause the research' : 'Stop'} tipAt="above" onClick={() => void attempt(() => client.ask('chat.stop', { sessionId: session!.id }))} /> : <IconButton icon="send" look="main" tip={picture ? 'Make the picture' : mode ? 'Start the research' : 'Send'} tipAt="above" disabled={picture || led || mode || adds ? !text.trim() : !canSend} onClick={send} />}
        </div>
      </div>
    </div>
  )
}
/** What each permission looks like: from only looking to working freely. */
const RIGHT: Record<PermissionLevel, IconName> = { 'read-only': 'eye', 'ask-always': 'lock', 'ask-risky': 'shield', 'free-in-folder': 'folder' }
/** The slides of this chat are offered at once: the newest document first. */
function rehearseHere(session: Session | undefined): void {
  const files = session ? [...(useApp.getState().messages[session.id] ?? [])].reverse().flatMap((m) => m.files ?? []).filter((f) => ['powerpoint', 'pdf', 'word', 'text'].includes(f.kind)) : [], slides = files.find((f) => f.kind === 'powerpoint') ?? files[0]
  openRehearsal(session?.id, slides ? [{ ref: `chat:${slides.id}`, name: slides.name }] : [])
}
const TOOL = { until: 'Until it’s right', tries: 'Both try', both: 'Both answer', asked: 'Check against a task' } as const
/** The sheet stands above the box. Where that is too little, as on the start page of a small window, it lies over the box. */
function roomFor(box: HTMLElement, wants: number): { bottom: string; most: number } {
  const { top, bottom, height } = box.getBoundingClientRect(), above = top - 58
  const over = wants <= above ? 0 : Math.min(Math.max(wants - above, height + 10), height + innerHeight - bottom - 20)
  return { bottom: `calc(100% + ${Math.round(10 - over)}px)`, most: Math.round(above + over) }
}
/** What a new chat begins with, until the service has made it. */
const first = (grid: { efforts: Session['effort'][] } | undefined): Session['effort'] => (grid ? firstEffort(grid.efforts) : 'low')
