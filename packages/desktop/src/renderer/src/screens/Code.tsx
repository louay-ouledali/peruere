import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { checked } from '@app/shared'
import { pieceWords, type Part } from '../lib/duo.ts'
import type { Effort, FileChange, Message, Session, ToolCall } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp, ways } from '../lib/store.ts'
import { folderName } from '../lib/project.ts'
import { openFile, useSide } from '../lib/side.ts'
import { itemsOf, notesTitle, wayOf, type Item } from '../lib/steps.ts'
import { toldCommand } from '../lib/told.ts'
import { useWhere } from '../lib/where.ts'
import { Button } from '../ui/basics.tsx'
import { Icon } from '../ui/Icons.tsx'
import { Ring } from '../ui/Ring.tsx'
import { EFFORT } from '../ui/LockGrid.tsx'
import { Remarked, Waiting } from '../work/Remarks.tsx'
import { Diff, planned, readDiff, type Line } from '../ui/Diff.tsx'
import { Markdown } from '../ui/Markdown.tsx'
import { SourceRow } from '../ui/Web.tsx'
import { ResearchAsk } from '../ui/Research.tsx'
import { doesWords, ScheduleAsk } from './Schedules.tsx'
import { ServiceAsk } from './Services.tsx'
import { NewChatCard, Went } from '../ui/Other.tsx'
import { AccountAsk } from './Accounts.tsx'
import { Kept } from './Memory.tsx'
import { Agreed, Seen } from './Using.tsx'
import { AskedLines, AskMe, BotAsk, ProvenOf, SteerAsk, UntilLine, useProven } from '../work/index.ts'
import { TOOLS } from './Bots.tsx'
import { Draws } from '../ui/Draws.tsx'

/** Tools for the web. Their pages are listed when a step is opened. */
const WEB = new Set(['search', 'read_page', 'search_web', 'find_place'])

/** The steps before the words that are being written. They are drawn again only when a step changes, not with every word. */
export const Steps = memo(function Steps({ m }: { m: Message }): ReactNode {
  const advanced = useApp((s) => s.settings?.level === 'advanced')
  const items = useMemo(() => itemsOf(m, advanced), [m, advanced]), way = m.state === 'done' && !m.task ? wayOf(items) : null
  if (way) return <><div className="steps-list"><Fold title={way.line}><div className="steps-list inner"><Items items={way.inside} /></div></Fold></div>{way.outside.length > 0 && <Items items={way.outside} />}</>
  return items.length ? <Items items={items} /> : null
}, (a, b) => a.m.steps === b.m.steps && a.m.state === b.m.state && a.m.notes === b.m.notes && a.m.mix === b.m.mix && a.m.added === b.m.added)

function Items({ items }: { items: Item[] }): ReactNode {
  return (
    <div className="steps-list">
      {items.map((i) => {
        if (i.kind === 'words') return <Markdown key={i.key} text={i.text} />
        if (i.kind === 'said') return <p key={i.key} className="said-in" dir="auto"><span className="unseen">You wrote meanwhile: </span>{i.text}</p>
        if (i.kind === 'notes') return <Fold key={i.key} title={notesTitle(i.asked)}><p className="output">{i.text}</p></Fold>
        if (i.kind === 'thought') return <Fold key={i.key} title="Thought"><p className="output">{i.text}</p></Fold>
        if (i.kind === 'call' && i.call.tool === 'ask_user') return <AskedLines key={i.key} call={i.call} />
        if (i.kind === 'call') return <CallRow key={i.key} call={i.call} />
        if (i.kind === 'plan') return <ol key={i.key} className="pieces" aria-label="The plan">{i.parts.map((p) => <Piece key={p.piece.id} part={p} />)}</ol>
        return i.calls.length === 1 ? <CallRow key={i.key} call={i.calls[0]!} /> : <Fold key={i.key} title={i.calls.every((c) => WEB.has(c.tool)) ? `Looked on the web ${i.calls.length} times` : `Looked at ${i.calls.length} places`}><div className="steps-list inner">{i.calls.map((c) => <CallRow key={c.id} call={c} />)}</div></Fold>
      })}
    </div>
  )
}

/** One piece of the plan. While somebody works on it, the line below says at what. */
function Piece({ part }: { part: Part }): ReactNode {
  const { piece: p, steps } = part, advanced = useApp((s) => s.settings?.level === 'advanced'), items = useMemo(() => itemsOf({ steps: steps.map(({ piece: _, ...s }) => s) }, advanced), [steps, advanced])
  const now = p.state === 'working' ? steps.at(-1)?.calls.findLast((c) => c.state === 'running' || c.state === 'asking') ?? steps.at(-1)?.calls.at(-1) : undefined
  return (
    <li className={p.state}>
      <i>{p.state === 'done' || p.state === 'failed' ? <Ring size={18} state={p.state} /> : p.state === 'working' ? <Ring size={18} /> : null}</i>
      <div>
        <Fold title={p.title} note={pieceWords(part)} bad={p.state === 'failed' || p.state === 'refused'}>
          <p className="piece-task">{p.what}</p>
          {items.length > 0 && <Items items={items} />}
          {p.report && <div className="piece-report"><Markdown text={p.report} /></div>}
          {p.checked && <p className={p.checked.ok ? 'soft' : 'failed'}>The last command {p.checked.ok ? 'worked' : 'did not work'}: <code>{p.checked.command}</code></p>}
        </Fold>
        {now && <p className="piece-now">{now.summary || 'Getting ready'}</p>}
      </div>
    </li>
  )
}

function Fold({ title, note, bad, live, children, open: start = false }: { title: ReactNode; note?: string; bad?: boolean; live?: boolean; children?: ReactNode; open?: boolean }): ReactNode {
  const [open, setOpen] = useState(start)
  return (
    <div className="fold">
      <button type="button" aria-expanded={children ? open : undefined} disabled={!children} onClick={() => setOpen(!open)}><span className={live ? 'thinking live' : ''}>{title}</span>{note && <em className={bad ? 'failed' : ''}>{note}</em>}</button>
      <AnimatePresence initial={false}>
        {open && children && <motion.div className="fold-body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }}>{children}</motion.div>}
      </AnimatePresence>
    </div>
  )
}

const NOTE: Record<ToolCall['state'], string> = { waiting: '', asking: 'Needs your answer', running: 'Running', done: '', failed: 'Did not work', refused: 'Not allowed', stopped: 'Did not run' }
const CallRow = memo(function CallRow({ call }: { call: ToolCall }): ReactNode { return call.tool === 'make_pictures' && call.state === 'running' ? <Draws call={call} /> : <CallLine call={call} /> })
const CallLine = memo(function CallLine({ call }: { call: ToolCall }): ReactNode {
  const live = useApp((s) => s.live[call.id])
  const text = call.output || live
  const box = useRef<HTMLPreElement>(null)
  useEffect(() => { if (call.state === 'running' && box.current) box.current.scrollTop = box.current.scrollHeight }, [live, call.state])
  const title = call.tool === 'run_command' && call.summary.startsWith('Run ') ? <>Run <code>{call.summary.slice(4)}</code></> : call.summary || 'Getting ready'
  // A change shows its lines. What the tool answered to the model is only worth showing when it went wrong.
  const body = hasLines(call) ? <>{call.state === 'failed' && <p className="output">{call.output}</p>}<Lines call={call} /></> : call.picture ? <Seen id={call.picture} /> : call.web?.sources.length ? <div className="sources one">{call.web.sources.map((s) => <SourceRow key={s.n} s={s} piece />)}</div> : call.tool === 'remember' && call.state === 'done' ? <p className="output" dir="auto">{(call.input as { text?: string } | null)?.text}</p> : call.tool === 'forget' && call.state === 'done' ? wordsOf(call).map((t) => <p key={t} className="output" dir="auto">{t}</p>) : text ? <pre className="output" ref={box}>{text}</pre> : undefined
  const link = call.state === 'done' && FILES.has(call.tool) ? <FileLink call={call} /> : null
  return <><Fold title={title} note={call.held ? 'Looked at once more first' : NOTE[call.state]} bad={call.state === 'failed'} live={call.state === 'running'}>{body && link ? <>{body}{link}</> : body}</Fold>{call.session && <Went to={call.session} />}{call.tool === 'remember' && call.state === 'done' && call.fact !== undefined && <Kept id={call.fact} said={(call.input as { text?: string } | null)?.text} />}</>
})

const FILES: ReadonlySet<string> = new Set(['read_file', 'edit_file', 'write_file'])
/** Leads to the file as it is now, at the lines the step was about. */
function FileLink({ call }: { call: ToolCall }): ReactNode {
  const i = call.input as { path?: unknown; from?: unknown; lines?: unknown; new_text?: unknown } | null, path = typeof i?.path === 'string' ? i.path.replaceAll('\\', '/') : ''
  // A change is told with some lines around it, each with its number in front.
  const first = call.tool === 'edit_file' && typeof i?.new_text === 'string' ? i.new_text.split('\n').find((l) => l.trim())?.trim() : undefined
  const from = first ? Number(/^\s*(\d+)/.exec((call.output ?? '').split('\n').find((l) => /^\s*\d+/.test(l) && l.includes(first)) ?? '')?.[1] ?? 0) : call.tool === 'read_file' && typeof i?.from === 'number' ? i.from : 0
  const many = call.tool === 'edit_file' ? (typeof i?.new_text === 'string' ? i.new_text.replace(/\n$/, '').split('\n').length : 1) : typeof i?.lines === 'number' ? i.lines : 1
  const is = useWhere(from ? `${path}:${from}-${from + many - 1}` : path)
  return is && <button type="button" className="link" onClick={() => openFile(is.sessionId, { path: is.path, ...(is.from ? { from: is.from } : {}), ...(is.to ? { to: is.to } : {}) })}>Open the file</button>
}

/** What it would forget, one line for each. */
const wordsOf = (call: ToolCall): string[] => (call.input as { texts?: string[] } | null)?.texts ?? []

type Change = { path?: unknown; old_text?: unknown; new_text?: unknown; text?: unknown } | null
function hasLines(call: ToolCall): boolean { const i = call.input as Change; return call.tool === 'edit_file' ? typeof i?.old_text === 'string' && typeof i.new_text === 'string' : call.tool === 'write_file' && typeof i?.text === 'string' }
/** Compared only once somebody opens it. */
function Lines({ call }: { call: ToolCall }): ReactNode { const lines = useMemo(() => linesOf(call), [call]); return lines && <Diff lines={lines} file={fileOf(call)} /> }
const fileOf = (call: ToolCall): string => { const path = (call.input as Change)?.path; return typeof path === 'string' ? path : '' }
function linesOf(call: ToolCall): Line[] | null {
  const i = call.input as Change
  if (call.tool === 'edit_file' && typeof i?.old_text === 'string' && typeof i.new_text === 'string') return planned(i.old_text, i.new_text)
  if (call.tool === 'write_file' && typeof i?.text === 'string') return i.text.replace(/\r/g, '').replace(/\n$/, '').split('\n').map((text, n) => ({ sign: '+', text, is: n + 1 }))
  return null
}

/** The question of the agent. It stays above the message box until it is answered. */
export function AskCard(p: { session: Session; call: ToolCall; /** Not at the desk, so the user's own turn has to wait. */ far?: boolean }): ReactNode { return p.call.tool === 'ask_user' ? <AskMe {...p} /> : p.call.tool === 'connect_service' ? <ServiceAsk {...p} /> : p.call.tool === 'set_schedule' ? <ScheduleAsk {...p} /> : p.call.tool === 'change_app' ? <SteerAsk {...p} /> : p.call.tool === 'make_bot' ? <BotAsk {...p} tools={TOOLS} does={doesWords} /> : p.call.tool === 'start_research' ? <ResearchAsk {...p} /> : p.call.account ? <AccountAsk session={p.session} call={p.call} card={p.call.account} /> : <Question {...p} /> }
/** A yes to these is no matter of once or always. */
const YES: Record<string, string> = { start_chat: 'Begin it', start_work: 'Turn into work', change_chat: 'Change it', forget: 'Forget it' }
function Question({ session, call, far }: { session: Session; call: ToolCall; far?: boolean }): ReactNode {
  const [note, setNote] = useState('')
  const [sent, setSent] = useState(false)
  const lines = useMemo(() => linesOf(call), [call])
  const answer = (decision: 'once' | 'always' | 'no'): void => {
    setSent(true)
    void attempt(() => client.ask('tools.answer', { sessionId: session.id, callId: call.id, decision, ...(decision === 'no' && note.trim() ? { note: note.trim() } : {}) }).catch((e: unknown) => { setSent(false); throw e }))
  }
  const simple = useApp((s) => s.settings?.level !== 'advanced'), command = call.tool === 'run_command' ? (call.input as { command?: string } | null)?.command ?? '' : '', told = useMemo(() => (simple && command ? toldCommand(command) : null), [simple, command])
  const turn = call.tool === 'hand_over'
  const address = call.tool === 'open' && /^Open (https?:.*)$/.exec(call.summary)?.[1]
  const begins = call.tool === 'start_chat'
  const question = begins ? 'Let it begin another chat?' : call.tool === 'forget' && wordsOf(call).length ? 'Let it forget this?' : call.tool === 'run_command' ? 'Run this command?' : turn ? 'Your turn' : address ? 'Open this page?' : `${call.summary}?`
  const place = call.always?.some((k) => /^(site|program|start|press|click|keys):/.test(k)) ? call.always : null
  return (
    <motion.section className="ask" aria-label="Question" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.18 }}>
      <h2>{question}</h2>
      {call.tool === 'run_command' && <pre>{(call.input as { command?: string }).command}</pre>}
      {told && <p className="ask-told">{told.join(' ')}</p>}
      {call.folder && <p>It runs in the folder {call.folder}.</p>}
      {lines && <Diff lines={lines} file={fileOf(call)} />}
      {address && <pre>{address}</pre>}
      {turn && <p className="ask-turn">{call.summary}</p>}
      {call.tool === 'forget' && wordsOf(call).length > 0 && <ul className="ask-forget">{wordsOf(call).map((t) => <li key={t} dir="auto">{t}</li>)}</ul>}
      {begins && <NewChatCard call={call} />}
      {call.why && <p>{call.why}</p>}
      {place && <Agreed keys={place} />}
      {turn && far && <p>This has to be done at the computer.</p>}
      {call.always && !place && !session.unkept && <p className="soft">Always here means: {call.always.map((k, n) => <span key={k}>{n > 0 && ', '}<code>{k}</code></span>)} may run in {session.folder ? folderName(session.folder) : 'the folder of this chat'} without asking.</p>}
      <div className="ask-row">
        {!(turn && far) && <Button look="main" disabled={sent} onClick={() => answer('once')}>{turn ? 'Done' : YES[call.tool] ?? (place ? 'Allow in this chat' : 'Allow once')}</Button>}
        {call.always && !session.unkept && <Button disabled={sent} onClick={() => answer('always')}>{place ? 'Allow always' : 'Always here'}</Button>}
        <Button disabled={sent} onClick={() => answer('no')}>{turn ? 'Not now' : 'No'}</Button>
        <input value={note} disabled={sent} placeholder="If no: what should it do instead?" aria-label="What should it do instead" onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && note.trim()) answer('no') }} />
      </div>
    </motion.section>
  )
}

/** What an answer did in the user's accounts, said by the app and not by the model. */
export function Deeds({ session, m }: { session: Session; m: Message }): ReactNode {
  const did = m.steps?.flatMap((s) => s.calls).filter((c) => c.did) ?? [], [sent, setSent] = useState<string | null>(null)
  if (!did.length) return null
  const back = (callId: string): void => { setSent(callId); void attempt(() => client.ask('accounts.back', { sessionId: session.id, callId })).finally(() => setSent(null)) }
  return (
    <section className="proof" aria-label="Done in your accounts">
      <p className="soft">Done in your accounts:</p>
      {did.map((c) => <div key={c.id} className="soft said"><span>{c.did}</span>{c.back && (c.back.done ? <span>You took it back.</span> : <button type="button" className="link" disabled={sent !== null} onClick={() => back(c.id)}>{c.back.what}</button>)}</div>)}
    </section>
  )
}

/** What the steps show about the result. The model's own words may say something else. Where the project has checks of its own, they speak, and each thing is said once. */
export function Facts({ session, m, last }: { session: Session; m: Message; last: boolean }): ReactNode {
  const grid = useApp((s) => (session.modelId ? s.grids[session.modelId] : undefined))
  const seen = useMemo(() => checked(m), [m]), rests = m.state !== 'streaming' && session.state === 'idle'
  const proven = useProven(last && rests && session.folder && !m.task ? session.id : null), told = m.until?.check
  // A check that is told of below isn't named here once more. A command that is no check of the project still is.
  const failed = seen.failed && seen.failed !== told && !proven?.ran.some((r) => r.command === seen.failed) ? seen.failed : null, open = seen.open && !proven && !m.until
  const [sent, setSent] = useState(false)
  if (m.state !== 'done' || !m.steps || (!failed && !open && !m.ended && !proven)) return m.until ? <UntilLine until={m.until} /> : null
  const ranks = Object.keys(EFFORT) as Effort[]
  const more = grid?.efforts.find((e) => ranks.indexOf(e) > ranks.indexOf(session.effort))
  const can = more && grid?.cells.some((c) => c.effort === more && c.contextTokens === session.contextTokens && c.state === 'open') ? more : null
  const goOn = (effort: Effort | null): void => {
    setSent(true)
    void attempt(async () => {
      if (effort) await client.ask('sessions.update', { id: session.id, effort })
      await ways.say(session.id, effort ? 'You were stuck. Go back to what failed last, think it through from the start, and finish the job.' : 'Carry on where you stopped.')
    }).finally(() => setSent(false))
  }
  return (
    <section className="proof" aria-label="What the steps show">
      {m.until && <UntilLine until={m.until} />}
      {m.ended === 'stuck' && <p>The model kept repeating itself without getting further, so the app stopped it. The job is not finished.{can || !more ? '' : ' A stronger model may get further.'}</p>}
      {m.ended === 'long' && <p>The model used all its steps, so the app stopped it.</p>}
      {failed && <p>The last command did not work: <code>{failed}</code></p>}
      {open && <p className="soft">{failed ? 'Files were changed after that. Nothing was run since, so nobody knows whether it helped.' : 'Nothing was run after the last change, so it is not checked.'}</p>}
      {proven && <ProvenOf below sessionId={session.id} is={proven} {...(told ? { told } : {})} />}
      {m.ended && last && session.state === 'idle' && <div className="ask-row">{can && m.ended === 'stuck' && <Button small look="main" disabled={sent} onClick={() => goOn(can)}>Try again, {EFFORT[can].name.toLowerCase()}</Button>}<Button small disabled={sent} onClick={() => goOn(null)}>Carry on</Button></div>}
    </section>
  )
}

const KIND = { added: 'New', changed: 'Changed', deleted: 'Deleted' }
/** The files an answer changed, with one click to bring them back. */
export function Changes({ session, m, lastChange }: { session: Session; m: Message; lastChange: boolean }): ReactNode {
  const [files, setFiles] = useState<FileChange[] | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [sure, setSure] = useState(false)
  const [busy, setBusy] = useState(false)
  // Two names are read at a glance. More of them wait behind the line, and so do all while they stand beside the chat.
  const beside = useSide((s) => s.open && !s.kind)
  const [unfolded, setAll] = useState<boolean | null>(null)
  const show = async (path: string): Promise<void> => {
    if (!files) await attempt(async () => setFiles(await client.ask('changes.list', { sessionId: session.id, messageId: m.id })))
    setOpen(open === path ? null : path)
  }
  const back = async (): Promise<void> => { setBusy(true); await attempt(() => client.ask('changes.redo', { sessionId: session.id, messageId: m.id })); setBusy(false) }
  const undo = async (): Promise<void> => { setBusy(true); await attempt(() => client.ask('changes.undo', { sessionId: session.id, messageId: m.id })); setBusy(false); setSure(false) }
  if (!m.changes?.length) return null
  const n = m.changes.length, all = unfolded ?? (n < 3 && !beside), plus = m.changes.reduce((k, c) => k + c.addedLines, 0), less = m.changes.reduce((k, c) => k + c.removedLines, 0)
  return (
    <section className="changes" aria-label="Changed files">
      <header>
        <button type="button" className="changes-sum" aria-expanded={all} onClick={() => setAll(!all)}><b>{n === 1 ? '1 file changed' : `${n} files changed`}</b><span>{[plus && `${plus} ${plus === 1 ? 'line' : 'lines'} added`, less && `${less} removed`].filter(Boolean).join(', ')}</span><Icon name="down" /></button>
        {!!m.undone?.restored.length && <Button small look="quiet" disabled={busy || session.state !== 'idle'} onClick={() => void back()}>{busy ? 'Bringing them back' : 'Bring it back'}</Button>}
        {!m.undone?.restored.length && (sure ? <span className="ask-row"><Button small look="danger" disabled={busy} onClick={() => void undo()}>{busy ? 'Bringing them back' : 'Undo for sure'}</Button><Button small look="quiet" onClick={() => setSure(false)}>Keep them</Button></span> : <Button small look="quiet" disabled={session.state !== 'idle'} onClick={() => setSure(true)}>{m.undone ? 'Try again' : 'Undo'}</Button>)}
      </header>
      {m.undone && <p className="soft">{m.undone.restored.length ? `Undone: ${m.undone.restored.length === 1 ? '1 file is' : `${m.undone.restored.length} files are`} as before.` : 'Nothing was undone.'}</p>}
      {m.back?.left.map((l) => <p key={l.path} className="failed">{l.path} was left alone. {l.why}</p>)}
      {m.undone?.left.map((l) => <p key={l.path} className="failed">{l.path} was left alone. {l.why}</p>)}
      {all && m.changes.map((c) => {
        const diff = files?.find((f) => f.path === c.path)?.diff
        return (
          <div key={c.path} className="fold">
            <button type="button" aria-expanded={open === c.path} onClick={() => void show(c.path)}><span className="path">{c.path}</span><em>{KIND[c.kind]}{c.addedLines + c.removedLines > 0 && `, ${[c.addedLines && `${c.addedLines} added`, c.removedLines && `${c.removedLines} removed`].filter(Boolean).join(', ')}`}</em></button>
            {open === c.path && files && (diff ? <Remarked chat={session.id} path={c.path} lines={readDiff(diff)} /> : <p className="soft output">This file isn't text, or it is too large to compare.</p>)}
          </div>
        )
      })}
      {lastChange && <Waiting chat={session.id} open={all ? open : null} />}
    </section>
  )
}
