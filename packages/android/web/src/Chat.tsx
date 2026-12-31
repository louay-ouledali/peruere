import { StoreCards } from '@desk/ui/StoreCards.tsx'
import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { shownWords, unmarked } from '@app/shared'
import type { ContextUse, Message, PairInput, PermissionLevel, Session, ToolCall } from '@app/shared'
import { client } from '@desk/lib/client.ts'
import { faultWords, LOOK } from '@desk/lib/faults.ts'
import { useTail } from '@desk/lib/tail.ts'
import { take } from '@desk/lib/files.ts'
import { setTo, takeTo, useTo, whoWords } from '@desk/lib/duo.ts'
import { cutWords, guess, hurriedWords, pageCount } from '@desk/lib/format.ts'
import { rightOf, TO_WORK } from '@desk/lib/kinds.ts'
import { plainName, useModels, useWhere } from '@desk/lib/models.ts'
import { running, setMode, useMode } from '@desk/lib/research.ts'
import { AfterMeeting, Began, Letter, MateHello } from '@desk/screens/Letters.tsx'
import { attempt, refreshGrid, useApp, useBot, useParts } from '@desk/lib/store.ts'
import { lastChangesOf } from '@desk/lib/transcript.ts'
import { AskCard, Changes, Facts, Steps } from '@desk/screens/Code.tsx'
import { TeamNote } from '@desk/screens/TeamNote.tsx'
import { PausedCard } from '@desk/screens/Using.tsx'
import { Button } from '@desk/ui/basics.tsx'
import { Blind, Drafts, Files, useReady } from '@desk/ui/Files.tsx'
import { Held, useHeld } from '@desk/ui/Held.tsx'
import { listOf } from '@desk/lib/groups.ts'
import { autoOf, Took } from '@desk/ui/Auto.tsx'
import { Alone, Duo, NextTo } from '@desk/ui/Duo.tsx'
import { Later } from '@desk/ui/Later.tsx'
import { Icon, IconButton } from '@desk/ui/Icons.tsx'
import { BotFace } from '@desk/ui/BotFace.tsx'
import { Ladder } from '@desk/ui/Ladder.tsx'
import { EFFORT, LockGrid } from '@desk/ui/LockGrid.tsx'
import { Tiles } from '@desk/ui/Tiles.tsx'
import { Wall } from '@desk/ui/Wall.tsx'
import { Logo } from '@desk/ui/Logo.tsx'
import { Markdown } from '@desk/ui/Markdown.tsx'
import { Before, From, Noting } from '@desk/ui/Notes.tsx'
import { Pace } from '@desk/ui/Pace.tsx'
import { Ring } from '@desk/ui/Ring.tsx'
import { Safe } from '@desk/ui/Safe.tsx'
import { GoOn, Protect } from '@desk/ui/Protect.tsx'
import { Sent } from '@desk/ui/Sent.tsx'
import { ModeSizes, ResearchAnswer } from '@desk/ui/Research.tsx'
import { Returned, Under } from '@desk/ui/Under.tsx'
import { WayOut } from '@desk/ui/WayOut.tsx'
import { Found, Pages, Sources, usePages, webWords } from '@desk/ui/Web.tsx'
import { useVoiceTools } from '@desk/voice/VoiceTools.tsx'
import { useTalkButton } from '@desk/talk/Talk.tsx'
import { Away } from './Chats.tsx'
import { pickFolder } from './Folders.tsx'
import { add, drop, openChat, retry, send, unbox, usePocket, write } from './link.ts'
import { isNew, native, type Boxed } from './native.ts'
import { nav } from './nav.ts'
import { AskedOf } from '@desk/work/Asked.tsx'
import { MendHere } from '@desk/ui/Faults.tsx'
import { Finds } from '@desk/work/Finds.tsx'
import { ListenLine } from '@desk/work/Listen.tsx'
import { SteeredLines } from '@desk/work/Steer.tsx'
import { sayOwn } from '@desk/work/AskMe.tsx'
import { AfterLine, sayAfter, tellBot, toldTo, useAfter } from '@desk/work/Follow.tsx'
import { Marks } from './Marks.tsx'
import { Head, Item, Sheet } from './ui.tsx'

const EMPTY: Message[] = []
const fresh = (id: string): Session => ({ id, kind: 'chat', title: 'New chat', folder: null, modelId: null, effort: 'low', contextTokens: 32_768, permission: 'ask-risky', state: 'idle', createdAt: '', updatedAt: '' }) as unknown as Session

export function Chat(): ReactNode {
  const { sessions, open } = useParts('sessions', 'open')
  const session = sessions.find((s) => s.id === open) ?? (open && isNew(open) ? fresh(open) : undefined)
  return session ? <Open key={session.id} session={session} /> : <div className="screen"><Head back title="Chat" /><p className="soft empty">This chat is not here.</p></div>
}

function Open({ session }: { session: Session }): ReactNode {
  const list = useApp((s) => s.messages[session.id]), pages = usePages(list ?? EMPTY), changed = lastChangesOf(list ?? EMPTY), { connected, waiting: atHome } = useParts('connected', 'waiting'), { unsent } = usePocket()
  const [menu, setMenu] = useState(false), [mind, setMind] = useState(false)
  const last = list?.at(-1), asking = connected && session.state === 'needs-you' ? last?.steps?.flatMap((s) => s.calls).find((c) => c.state === 'asking') : undefined
  const mine = unsent.filter((m) => m.sessionId === session.id), later = atHome.filter((m) => m.sessionId === session.id && !mine.some((x) => x.id === m.id))
  const box = useRef<HTMLDivElement>(null), follow = useRef(true)
  const down = (): void => { const b = box.current; if (b && follow.current) b.scrollTop = b.scrollHeight }
  useLayoutEffect(down, [last, list?.length, mine.length, later.length, session.state])
  useEffect(() => { const sizes = new ResizeObserver(down); sizes.observe(box.current!); return () => sizes.disconnect() }, [])
  const mode = useMode((s) => s[session.id]), where = useWhere(session, session.modelId, !!mode).replace('this computer', 'your computer')
  const local = isNew(session.id), theme = useApp((s) => s.settings?.theme), wall = session.wall ?? theme?.wall
  // With a bot it is a chat as with anybody one writes to. What a job tells it is not a message of the user.
  const bot = useBot(session.kind === 'chat' ? session.botId : undefined), seen = bot ? list?.filter((m) => !(m.role === 'user' && m.schedule)) : list, { from, near } = useTail(session.id, seen?.length ?? 0, box)
  return (
    <div className={`screen chat-screen ${wall && wall.art !== 'none' ? 'walled' : ''}`}>
      {wall && <Wall wall={wall} />}
      <Head back title={bot?.name ?? session.title} onTitle={local ? undefined : () => setMenu(true)}>{!local && <IconButton icon="more" tip="More" onClick={() => setMenu(true)} />}</Head>
      <Pages value={pages}><div className={`messages scroll ${bot ? 'letters' : ''}`} ref={box} onScroll={(e) => { const b = e.currentTarget; follow.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80; near() }}>
        <div className="column">
          {!list && !local && <p className="soft with-logo"><Logo size={46} loading={connected} />{connected ? 'Loading' : 'This phone has no copy of this chat. You can read it when the computer answers.'}</p>}
          {bot && (local || list?.length === 0) && !mine.length && <MateHello bot={bot} />}
          {!bot && (local || list?.length === 0) && !mine.length && <div className="start"><Logo size={128} /><h2>{session.kind === 'work' ? (session.folder ? 'What should we do here?' : 'What should we do on your computer?') : mode ? 'What do you want to know?' : 'What are we working on?'}</h2>{session.folder && <p className="path soft">{session.folder}</p>}<p className="soft">{local ? 'This chat begins on your phone and goes to the computer when it answers.' : where}</p></div>}
          {bot && !from && !!list?.length && <Began session={session} />}
          {seen?.slice(from).map((m, i) => <Safe key={m.id} of={m} instead={<p className="as-written">{m.text}</p>}>{m.role === 'user' ? <Sent m={m} session={session} far /> : m.continues ? <Before m={m} /> : bot ? <Letter m={m} session={session} bot={bot} next={seen[from + i + 1]?.role === 'assistant'}><Answer m={m} lastChange={m.id === changed} session={session} last={m === last} /></Letter> : <Answer m={m} lastChange={m.id === changed} session={session} last={m === last} />}{m.forked && <From from={m.forked} />}</Safe>)}
          {bot && !local && !!list?.length && <AfterMeeting bot={bot} session={session} />}
          <Returned session={session} />
          {connected && session.state === 'answering' && last?.role === 'assistant' && last.state !== 'streaming' && <Noting />}
          {later.map((m) => <Later key={m.id} text={m.text} files={m.files} note={m.held ? `Not sent. ${m.held}` : 'Goes when the chat is free.'} onSend={m.held && connected ? () => void attempt(() => client.ask('pocket.go', { id: m.id })) : undefined} onDrop={connected ? () => void attempt(() => client.ask('pocket.drop', { id: m.id })) : undefined} />)}
          {mine.map((m) => <Later key={m.id} text={m.text} files={[...m.files, ...m.boxes]} note={m.problem ? `Not sent. ${m.problem}` : connected ? 'On its way.' : 'Waits for your computer.'} onSend={m.problem ? () => retry(m.id) : undefined} onDrop={() => drop(m)} />)}
        </div>
      </div>
      </Pages>
      <div className="write">
        <Away />
        <Protect session={session} />
        {asking && <AskCard key={asking.id} session={session} call={asking} far />}
        <PausedCard session={session} />
        {!asking && session.folder && <TeamNote session={session} />}
        <Composer session={session} asking={asking?.tool === 'ask_user' ? asking : undefined} onMind={() => setMind(true)} />
      </div>
      <Mind session={session} open={mind} onClose={() => setMind(false)} />
      <More session={session} open={menu} onClose={() => setMenu(false)} onMind={() => { setMenu(false); setMind(true) }} />
    </div>
  )
}

const NONE: Boxed[] = []
function Composer({ session, asking, onMind }: { session: Session; /** A question with choices. What is sent then is the answer. */ asking: ToolCall | undefined; onMind: () => void }): ReactNode {
  const { connected, settings, bots } = useParts('connected', 'settings', 'bots'), models = useModels()
  const text = usePocket((s) => s.words[session.id] ?? ''), boxes = usePocket((s) => s.boxes[session.id] ?? NONE)
  const [pick, setPick] = useState(false)
  const bot = useBot(session.kind === 'chat' ? session.botId : undefined), area = useRef<HTMLTextAreaElement>(null), local = isNew(session.id), working = connected && session.state !== 'idle'
  // While a research runs, words in the box go to it as a wish.
  const led = useApp((s) => running(s.messages[session.id]?.at(-1))), chosen = useMode((s) => s[session.id]), mode = connected && !local && !working && session.kind === 'chat' ? chosen : undefined
  const files = useReady(session.id), canSend = files.ready && (files.some || boxes.length > 0 || !!text.trim())
  // Without the computer it goes as a message, as everything does then.
  const after = useAfter(bot?.id, local ? null : session), answers = after && connected && !local && !asking && !mode && !led && !working && !files.some && !boxes.length ? after : null
  const model = models.find((m) => m.id === (session.modelId ?? settings?.roles[session.kind] ?? settings?.mainModelId)), other = models.find((m) => m.sees && m.where === 'here') ?? models.find((m) => m.sees)
  const light = session.pair && (models.find((m) => m.id === session.pair!.light)?.name ?? plainName(session.pair.light)), to = useTo((s) => (session.pair ? s[session.id] : undefined))
  // More than one line needs the whole width, so the buttons go below it, until the box is empty again.
  useLayoutEffect(() => {
    const a = area.current, row = a?.parentElement
    if (!a || !row) return
    a.style.height = '0'
    if (!text) delete row.dataset['wide']; else if (a.scrollHeight > 60) row.dataset['wide'] = ''
    a.style.height = `${Math.min(a.scrollHeight + 2, 168)}px`
  }, [text])
  const voice = useVoiceTools({ draft: session.id, text, area, busy: working, read: (id) => usePocket.getState().words[id] ?? '', write: (id, edit) => write(id, edit(usePocket.getState().words[id] ?? '')), session: () => Promise.resolve(session.id) })
  const talk = useTalkButton(() => Promise.resolve(session.id))
  const get = (what: 'camera' | 'gallery' | 'files'): void => { setPick(false); void attempt(async () => add(session.id, await native.ask('pick', { what }))) }
  const go = (): void => {
    const t = text.trim(), told = connected && !asking && !led && !mode && !files.some ? toldTo(t, bots) : null
    if (answers && t) { write(session.id, ''); return void sayAfter(answers, session.id, t).then((ok) => { if (!ok) write(session.id, t) }) }
    if (asking && t) { write(session.id, ''); return void attempt(() => sayOwn(session, asking, t).catch((e: unknown) => { write(session.id, t); throw e })) }
    if (told) { write(session.id, ''); return void tellBot(told.bot, session.id, told.words).then((ok) => { if (!ok) write(session.id, t) }) }
    if (connected && t && (led || mode)) { write(session.id, ''); return void attempt(() => (led ? client.ask('research.say', { sessionId: session.id, text: t }) : client.ask('research.start', { sessionId: session.id, task: t, size: mode! }).then(() => setMode(session.id, undefined))).catch((e: unknown) => { /* What was typed meanwhile stays, below it. */ const now = usePocket.getState().words[session.id]?.trim(); write(session.id, now ? `${t}\n\n${now}` : t); throw e })) }
    send(session.id, text.trim(), take(session.id).files, session.pair ? takeTo(session.id) : {}); write(session.id, '')
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (canSend) go() }}>
      {connected && voice.sheet}
      {connected && talk.sheet}
      {mode && <ModeSizes session={session} modelId={model?.id ?? null} effort={session.effort} value={mode} onPick={(s) => setMode(session.id, s)} />}
      <Drafts sessionId={session.id} />
      {boxes.length > 0 && <ul className="drafts" aria-label="Files that wait for the computer">{boxes.map((b) => <li key={b.id}><div><b>{b.name}</b><span>Goes with the message</span></div><button type="button" aria-label={`Remove ${b.name}`} onClick={() => unbox(session.id, b.id)}>Remove</button></li>)}</ul>}
      {files.eyes && model && !model.sees && <Blind name={model.name} other={other && { name: other.name, place: other.many ? 'a group' : other.place }} onChoose={() => void attempt(() => client.ask('sessions.update', { id: session.id, modelId: other!.id }))} />}
      {answers && bot && <AfterLine of={answers} bot={bot} />}
      {connected && voice.line}
      <div className="write-row">
        {!mode && !(led && connected) && <button type="button" className="round adds" aria-label="Add pictures and documents" onClick={() => setPick(true)}><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>}
        <textarea ref={area} rows={1} value={text} placeholder={asking ? 'Your own answer' : answers ? 'What came out?' : led && connected ? 'Add something to it' : mode ? 'Write your question' : bot && bot.name.length < 14 ? `Write to ${bot.name}` : 'Message'} aria-label="Message" onChange={(e) => write(session.id, e.target.value)} />
        {connected && !local && voice.button}
        {working && !canSend ? <IconButton icon="stop" look="main" tip={led ? 'Pause the research' : 'Stop'} onClick={() => void attempt(() => client.ask('chat.stop', { sessionId: session.id }))} /> : connected && !local && !mode && !led && !canSend ? talk.button : <IconButton icon="send" look="main" tip={mode ? 'Start the research' : 'Send'} type="submit" disabled={mode || (led && connected) ? !text.trim() : !canSend} />}
      </div>
      {!local && !bot && <button type="button" className="mind" disabled={!connected} onClick={onMind}><b>{to === 'light' ? light : autoOf(session).model && model ? 'Auto' : model?.name ?? (session.modelId ? plainName(session.modelId) : 'Choose a model')}</b> {to ? 'for the next message' : light ? `with ${light}` : `${autoOf(session).model && model ? `${model.name}, ` : ''}${EFFORT[session.effort].name.toLowerCase()}`}<Icon name="down" /></button>}
      <Sheet open={pick} title="Add to your message" onClose={() => setPick(false)}><Item title="Take a picture" onClick={() => get('camera')} /><Item title="Pictures" text="From your gallery" onClick={() => get('gallery')} /><Item title="Files" text="Documents, tables, slides and texts" onClick={() => get('files')} />{connected && voice.extras.map((x) => <Item key={x.name} title={x.name} {...(x.note ? { text: x.note } : {})} onClick={() => { setPick(false); x.act() }} />)}</Sheet>
    </form>
  )
}

const Answer = memo(function Answer({ m, lastChange, session, last }: { m: Message; lastChange: boolean; session: Session; last: boolean }): ReactNode {
  const starting = useApp((s) => last && s.engine.state === 'starting'), models = useModels(), [shown, setShown] = useState(false)
  const calls = m.steps?.at(-1)?.calls, { who, why } = whoWords(m, (id) => models.find((x) => x.id === id)?.name ?? plainName(id))
  const thinking = m.state === 'streaming' && !m.research && !m.text && !calls?.some((c) => c.state === 'asking' || c.state === 'running' || c.state === 'waiting')
  // All models of the group are at their limit. Then nobody thinks, and the line says when it goes on.
  const held = useHeld(session, m, last)
  const thoughts = (m.thinking || thinking) && <button type="button" className={`thinking ${thinking ? 'live' : ''}`} aria-expanded={shown} disabled={!m.thinking} onClick={() => setShown(!shown)}>{thinking ? (m.thinking || m.steps ? 'Thinking' : starting ? 'Loading the model' : 'Reading') : shown ? 'Hide the thinking' : 'Show the thinking'}</button>
  return (
    <article className="answer">
      <Took m={m} session={session} last={last} />
      <Steps m={m} />
      <Found m={m} session={session} far />
      {!thinking && thoughts}
      {shown && m.thinking && <div className="thoughts"><p>{m.thinking}</p></div>}
      <Alone m={m} />
      {m.research ? <ResearchAnswer m={m} session={session} /> : <>{m.text && <Markdown text={unmarked(shownWords(m.task?.title === LOOK ? faultWords(m.text) : m.text, { work: session.kind === 'work', grows: m.state === 'streaming' }))} grows={m.state === 'streaming'} />}<Sources m={m} /></>}
      {last && m.task?.title === LOOK && session.state === 'idle' && <MendHere session={session} m={m} put={write} />}
      <Files files={m.files} far />
      <StoreCards message={m} sessionId={session.id} openOnPhone={(card) => nav.go({ kind: 'store-offer', card })} />
      {m.state === 'failed' && !m.research && <p className="failed">{m.error}</p>}
      {!m.research && (m.state === 'stopped' || (m.state === 'failed' && (m.steps || m.halt))) && <p className="stopped">{m.state === 'stopped' && <span>Stopped here.{cutWords(m)}</span>}{last && (m.steps || m.halt) && session.state === 'idle' && <GoOn session={session} m={m} />}</p>}
      {last && <WayOut session={session} m={m} />}
      <Finds sessionId={session.id} m={m} />
      <ListenLine session={session} m={m} />
      <SteeredLines session={session} m={m} />
      <Facts session={session} m={m} last={last} />
      <Changes session={session} m={m} lastChange={lastChange} />
      <AskedOf session={session} m={m} last={last} />
      <Under session={session} m={m} last={last}>{m.stats && who && <p className="receipt">{m.stats.sentTo?.length ? `${who}, sent to ${listOf(m.stats.sentTo)}` : `${who}, on your computer`}{(m.stats.webAsked?.length || m.stats.webOpened?.length) ? `.${webWords(m.stats)}` : why || m.stats.hurried || m.heard !== undefined ? '.' : ''}{hurriedWords(m.stats)}{why}{m.state !== 'stopped' && cutWords(m)}</p>}</Under>
      {last ? <div className="mark"><Logo size={46} loading={m.state === 'streaming' && m.research?.state !== 'needs-you' && !calls?.some((c) => c.state === 'asking')} />{held ? <Held group={held} /> : m.state === 'streaming' && m.redoing ? <span className="thinking live" role="status">{m.redoing === 'checking' ? 'Checking it once more' : 'Writing it anew'}</span> : thinking && thoughts}</div> : thinking && thoughts}
    </article>
  )
})

function Research({ session, onEnd }: { session: Session; onEnd: () => void }): ReactNode {
  const on = useMode((s) => !!s[session.id])
  return <Item title="Deep research" text={on ? 'The next message starts it' : 'Reads many pages and writes a report'} onClick={() => { setMode(session.id, on ? undefined : 'normal'); onEnd() }} side={<em>{on ? 'Turn off' : 'Next message'}</em>} />
}

/** Which model answers, how hard it thinks, and how much it can hold. */
function Mind({ session, open, onClose }: { session: Session; open: boolean; onClose: () => void }): ReactNode {
  const { settings, grids, ready } = useParts('settings', 'grids', 'ready'), models = useModels(), id = session.modelId ?? settings?.roles[session.kind] ?? settings?.mainModelId ?? null, grid = id ? grids[id] : undefined
  const [all, setAll] = useState(false), [page, setPage] = useState<'board' | 'duo' | null>(null), board = page === 'board', pair = session.pair
  useEffect(() => { if (!open) { setAll(false); setPage(null) } }, [open])
  useEffect(() => { if (open && id && !grid) void attempt(() => refreshGrid(id)) }, [open, id, grid])
  const change = (c: { modelId?: string; effort?: Session['effort']; contextTokens?: number; web?: boolean; pair?: PairInput | null }): void => { if (c.pair !== undefined) setTo(session.id, undefined); void attempt(() => client.ask('sessions.update', { id: session.id, ...c })) }
  const now = models.find((m) => m.id === id), auto = autoOf(session), letPick = (what: 'model' | 'effort'): void => void attempt(() => client.ask('sessions.update', { id: session.id, auto: { [what]: true } }))
  return (
    <Sheet open={open} title={board ? 'All combinations' : page ? 'Two models together' : 'Who answers'} tall onClose={() => (page ? setPage(null) : onClose())}>
      {page === 'duo' && id && <Duo kind={session.kind} strong={id} sessionId={session.id} pair={pair} onChange={(p) => change({ pair: p })} />}
      {!page && !pair && now && (all || auto.model) && <Item title="Auto" text={auto.model ? `Now ${now.name}` : 'The model that fits the task'} on={auto.model} onClick={() => { if (all && !auto.model) letPick('model'); setAll(!all) }} side={!all && models.length > 1 ? <em>Change</em> : undefined} />}
      {!page && (all || !now ? models : auto.model ? [] : [now]).map((m, i, shown) => <div key={m.id}>{m.group !== shown[i - 1]?.group && <h3 className="group">{m.group}</h3>}<Item title={m.name} text={m.note} on={m.id === id && !auto.model} onClick={() => { if (all) change({ modelId: m.id }); setAll(!all) }} side={!all && models.length > 1 ? <em>Change</em> : undefined} /></div>)}
      {ready && !models.length && <p className="soft">There is no model yet. Get one under Models.</p>}
      {!all && !page && now && models.length > 1 && <><h3 className="group">Simple work</h3><Item title={pair ? models.find((m) => m.id === pair.light)?.name ?? plainName(pair.light) : 'The same model'} text={pair ? (pair.leaves === 'words' ? `${now.name} sees no files` : `Next to ${now.name}`) : 'A light one can take it'} onClick={() => setPage('duo')} side={<em>{pair ? 'Change' : 'Choose'}</em>} />{pair && <><h3 className="group">Your next message goes to</h3><NextTo chat={session.id} kind={session.kind} strong={now.id} pair={pair} /></>}</>}
      {grid && !all && !page && <><h3 className="group">How thorough</h3><Pace grid={grid} effort={session.effort} contextTokens={session.contextTokens} here={now?.where === 'here'} onPick={(effort, contextTokens) => change({ effort, contextTokens })} auto={pair ? undefined : { on: auto.effort, pick: () => letPick('effort') }} /><button type="button" className="link" onClick={() => setPage('board')}>All combinations</button></>}
      {settings?.web && !all && !page && <><h3 className="group">Search the web</h3><Item title={session.web === false ? 'Off in this chat' : 'On in this chat'} text="It looks things up when an answer needs it" onClick={() => change({ web: session.web === false })} side={<em>{session.web === false ? 'Turn on' : 'Turn off'}</em>} />{session.kind === 'chat' && session.state === 'idle' && session.web !== false && <Research session={session} onEnd={onClose} />}</>}
      {grid && board && <LockGrid grid={grid} effort={session.effort} contextTokens={session.contextTokens} plain={settings?.level === 'vibe'} onPick={(effort, contextTokens) => change({ effort, contextTokens })} />}
    </Sheet>
  )
}

const PARTS: [keyof ContextUse['parts'], string][] = [['files', 'Files'], ['chat', 'Chat'], ['commands', 'Command output'], ['screens', 'Pages and windows'], ['notes', 'Notes'], ['memory', 'Known from other chats'], ['instructions', 'Instructions']]
function More({ session, open, onClose, onMind }: { session: Session; open: boolean; onClose: () => void; onMind: () => void }): ReactNode {
  const { connected } = useParts('connected'), models = useModels(), inFolder = !!session.folder, right = rightOf(session.permission, inFolder), idle = connected && session.state === 'idle'
  const [part, setPart] = useState<'permission' | 'who' | 'name' | 'delete' | 'work' | 'marks' | null>(null), [name, setName] = useState(session.title)
  const bots = useApp((s) => s.bots), speakers = bots.filter((b) => b.on && (session.kind === 'chat' || b.tools.includes('work'))), speaker = bots.find((b) => b.id === session.botId) ?? bots[0]
  useEffect(() => { if (open) { setPart(null); setName(session.title) } }, [open])
  const change = (c: { title?: string; kind?: 'work'; permission?: PermissionLevel; folder?: string | null; botId?: string }): void => { setPart(null); void attempt(() => client.ask('sessions.update', { id: session.id, ...c })) }
  const toFolder = (kind?: 'work'): void => { onClose(); void pickFolder().then((folder) => { if (folder) change({ ...(kind ? { kind } : {}), folder }) }) }
  return (
    <Sheet open={open} title={part === 'work' ? 'Turn this chat into work' : part === 'who' ? 'Who speaks' : part === 'permission' ? 'What it may do' : session.title} onClose={onClose}>
      {!connected && <p className="soft">Your computer has to answer first.</p>}
      {part === 'name' ? <form className="stack" onSubmit={(e) => { e.preventDefault(); if (name.trim()) change({ title: name.trim() }) }}><input className="field" autoFocus value={name} maxLength={200} aria-label="Name of this chat" onChange={(e) => setName(e.target.value)} /><Button type="submit" look="main" disabled={!name.trim()}>Save</Button></form>
        : part === 'permission' ? <Ladder name="Permission" folder={inFolder} now={right.level} onPick={(permission) => change({ permission })} />
        : part === 'who' ? <><Tiles name="Who speaks" kind="pick" wide={92} all={speakers.map((b) => ({ id: b.id, name: b.name, sign: <BotFace of={b} size={44} />, say: b.line || 'No line about itself', on: b.id === speaker?.id, off: !idle, act: () => { if (b.id !== speaker?.id) change({ botId: b.id }) } }))} />{!idle && <p className="soft">After this answer.</p>}</>
        : part === 'work' ? <><p className="soft">{TO_WORK.replace('this computer', 'your computer')}</p><Item title="With a folder" text="You choose it next" onClick={() => toFolder('work')} /><Item title="Without a folder" text="Only web pages and programs. You can add one later" onClick={() => { onClose(); change({ kind: 'work' }) }} /></>
        : part === 'marks' ? <Marks session={session} onDone={onClose} />
        : part === 'delete' ? <div className="stack"><p>The chat goes for good, on the computer and here. Files it made in your folders stay.</p><Button look="danger" onClick={() => { onClose(); void attempt(() => client.ask('sessions.delete', { id: session.id })) }}>Delete for good</Button><Button onClick={() => setPart(null)}>Keep it</Button></div>
        : <>
          <Item title="Who answers" text={`${models.find((m) => m.id === session.modelId)?.name ?? (session.modelId ? plainName(session.modelId) : 'No model yet')}, ${EFFORT[session.effort].name.toLowerCase()}`} disabled={!connected} onClick={onMind} />
          {speaker && (speakers.length > 1 || session.botId) && <Item title="Who speaks" text={speaker.name} disabled={!connected} onClick={() => setPart('who')} />}
          {session.kind !== 'chat' && <Item title="Permission" text={right.name} disabled={!connected} onClick={() => setPart('permission')} />}
          {session.kind === 'chat' && <Item title="Turn into work" text="So it can use files, pages and programs" disabled={!idle} onClick={() => setPart('work')} />}
          {session.kind === 'work' && !inFolder && <Item title="Choose a folder" text="So it can use files and commands" disabled={!idle} onClick={() => toFolder()} />}
          {session.kind === 'work' && inFolder && <Item title="Terminal" text="In the folder of this chat" disabled={!connected} onClick={() => { onClose(); nav.go({ kind: 'terminal', folder: session.folder }) }} />}
          <Item title="Rename" disabled={!connected} onClick={() => setPart('name')} />
          <Item title="Pin, label or archive" disabled={!connected} onClick={() => setPart('marks')} />
          <Item title="Delete" bad disabled={!connected} onClick={() => setPart('delete')} />
          <Memory session={session} onClose={onClose} />
        </>}
    </Sheet>
  )
}

/** How full the memory of this chat is, and what can be done about it. */
function Memory({ session, onClose }: { session: Session; onClose: () => void }): ReactNode {
  const { connected, settings } = useParts('connected', 'settings'), use = useApp((s) => s.context[session.id]), total = session.contextTokens
  const used = useApp((s) => s.context[session.id]?.used ?? guess(s.messages[session.id] ?? [], total)), share = Math.min(1, used / total), idle = connected && session.state === 'idle'
  const rows = settings?.level === 'vibe' ? [] : PARTS.map(([k, n]) => [n, use?.parts[k] ?? 0] as const).filter(([, n]) => n / total >= 0.01).sort((a, b) => b[1] - a[1])
  return (
    <section className="filled">
      <h3 className="with-ring"><Ring size={20} part={share} state="waits" />How much this chat holds</h3>
      <p>{Math.max(used ? 1 : 0, Math.round(share * 100))}% full. {pageCount(used) < 1 ? 'Less than one page' : `About ${pageCount(used)}`} of {pageCount(total)} pages. When it gets full, the app shortens the oldest part by itself. You always see the whole chat.</p>
      {rows.length > 0 && <dl>{rows.map(([n, v]) => <div key={n}><dt>{n}</dt><dd>{Math.round((v / total) * 100)}%</dd></div>)}</dl>}
      <Item title="Shorten it now" text="Keeps the important points and makes room" disabled={!idle} onClick={() => { onClose(); void attempt(() => client.ask('sessions.shorten', { id: session.id })) }} />
      <Item title="Start fresh" text="A new chat that knows the summary of this one" disabled={!idle} onClick={() => { onClose(); void attempt(async () => openChat((await client.ask('sessions.fresh', { id: session.id })).id)) }} />
    </section>
  )
}
