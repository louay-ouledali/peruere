import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { RESEARCH_SOURCES, type Effort, type Message, type ReportKind, type Research, type ResearchCard, type ResearchGuess, type ResearchQuestion, type ResearchSize, type Session, type ToolCall } from '@app/shared'
import { client } from '../lib/client.ts'
import { aboutTime, progressText, SIZE, STAGES, stageOf } from '../lib/progress.ts'
import { guessFor } from '../lib/research.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'
import { Ring } from './Ring.tsx'
import { saveAs } from './Files.tsx'
import { Markdown } from './Markdown.tsx'
import { OpenOnly } from './Web.tsx'

/** How large it will be: three choices, each with what it means in pages and time. */
export function Sizes({ value, guesses, onPick }: { value: ResearchSize; guesses?: ResearchGuess[]; onPick: (s: ResearchSize) => void }): ReactNode {
  return (
    <div className="sizes" role="radiogroup" aria-label="How large">
      {(Object.keys(SIZE) as ResearchSize[]).map((s) => {
        const g = guesses?.find((x) => x.size === s)
        return <button key={s} type="button" role="radio" aria-checked={s === value} onClick={() => onPick(s)}><b>{SIZE[s]}</b><span>Up to {RESEARCH_SOURCES[s]} pages</span><span>{g?.seconds ? aboutTime(g.seconds).replace(/^a/, 'A') : 'Time not known'}</span></button>
      })}
    </div>
  )
}
/** The same, for a model that is chosen but did not begin yet. */
export function ModeSizes({ session, modelId, effort, value, onPick }: { session: Session | undefined; modelId: string | null; effort: Effort; value: ResearchSize; onPick: (s: ResearchSize) => void }): ReactNode {
  const [guesses, setGuesses] = useState<ResearchGuess[]>()
  useEffect(() => { let on = true; guessFor(session?.id, modelId, effort).then((g) => { if (on) setGuesses(g) }, () => {}); return () => { on = false } }, [session?.id, session?.modelId, session?.effort, modelId, effort])
  return <><OpenOnly research /><Sizes value={value} guesses={guesses} onPick={onPick} /></>
}

/** The AI proposes one. The task can be changed before it begins. */
export function ResearchAsk({ session, call }: { session: Session; call: ToolCall }): ReactNode {
  const card = call.input as ResearchCard, [task, setTask] = useState(card.task), [size, setSize] = useState(card.size), [sent, setSent] = useState(false)
  const answer = (decision: 'once' | 'no'): void => { setSent(true); void attempt(() => client.ask('tools.answer', { sessionId: session.id, callId: call.id, decision, ...(decision === 'once' && (task !== card.task || size !== card.size) ? { research: { task: task.trim(), size } } : {}) }).catch((e: unknown) => { setSent(false); throw e })) }
  return (
    <motion.section className="ask research-ask" aria-label="Question" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.18 }}>
      <h2>Start a deep research?</h2>
      <textarea className="field" rows={3} value={task} disabled={sent} aria-label="Task" onChange={(e) => setTask(e.target.value)} />
      <Sizes value={size} guesses={card.guesses} onPick={setSize} />
      <OpenOnly research />
      <div className="ask-row"><Button look="main" disabled={sent || !task.trim()} onClick={() => answer('once')}>Start it</Button><Button look="quiet" disabled={sent} onClick={() => answer('no')}>No</Button></div>
    </motion.section>
  )
}

/** Questions back, before anything is read. Whoever leaves one empty leaves it to the app. */
function Asks({ session, asks }: { session: Session; asks: string[] }): ReactNode {
  const [answers, setAnswers] = useState(() => asks.map(() => '')), [sent, setSent] = useState(false), off = !useApp((s) => s.connected) || sent
  const send = (all: string[]): void => { setSent(true); void attempt(() => client.ask('research.answer', { sessionId: session.id, answers: all }).catch((e: unknown) => { setSent(false); throw e })) }
  return (
    <form className="research-form" onSubmit={(e) => { e.preventDefault(); send(answers.map((a) => a.trim())) }}>
      {asks.map((q, i) => <label key={i}><span>{q}</span><input className="field" value={answers[i]} disabled={sent} onChange={(e) => setAnswers(answers.with(i, e.target.value))} /></label>)}
      <div className="web-acts"><Button small look="main" type="submit" disabled={off || !answers.some((a) => a.trim())}>Go on</Button><Button small disabled={off} onClick={() => send(asks.map(() => ''))}>Decide for me</Button></div>
    </form>
  )
}
const MOST_QUESTIONS = 10
/** The plan, as the user wants it: questions can be changed, taken out and added. */
function Plan({ session, questions }: { session: Session; questions: ResearchQuestion[] }): ReactNode {
  const [all, setAll] = useState(() => questions.map((q) => ({ id: q.id, text: q.text }))), [sent, setSent] = useState(false), off = !useApp((s) => s.connected) || sent, box = useRef<HTMLFormElement>(null)
  const ready = all.map((q) => q.text.trim()).filter(Boolean)
  const add = (): void => { setAll([...all, { id: crypto.randomUUID(), text: '' }]); requestAnimationFrame(() => box.current?.querySelector<HTMLTextAreaElement>('li:last-child textarea')?.focus()) }
  return (
    <form ref={box} className="research-form" onSubmit={(e) => { e.preventDefault(); setSent(true); void attempt(() => client.ask('research.plan', { sessionId: session.id, questions: ready }).catch((x: unknown) => { setSent(false); throw x })) }}>
      <ol className="research-plan">{all.map((q, i) => (
        <li key={q.id}><textarea className="field" rows={2} value={q.text} disabled={sent} aria-label={`Question ${i + 1}`} onChange={(e) => setAll(all.with(i, { ...q, text: e.target.value }))} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (i === all.length - 1 && all.length < MOST_QUESTIONS && q.text.trim()) add() } }} />
          <button type="button" className="link" disabled={sent || all.length === 1} onClick={() => setAll(all.filter((x) => x !== q))}>Remove</button></li>
      ))}</ol>
      <div className="web-acts"><Button small look="main" type="submit" disabled={off || !ready.length}>Start reading</Button><Button small disabled={sent || all.length >= MOST_QUESTIONS} onClick={add}>Add a question</Button></div>
    </form>
  )
}

const STATE: Record<ResearchQuestion['state'], (q: ResearchQuestion) => string> = {
  waiting: () => '', working: (q) => (q.pages ? `Reading, ${q.pages} ${q.pages === 1 ? 'page' : 'pages'}` : 'Searching'), done: (q) => `${q.pages} ${q.pages === 1 ? 'page' : 'pages'}, ${q.notes} ${q.notes === 1 ? 'note' : 'notes'}`, thin: () => 'Little was found',
}
/** Questions while it reads, sections while it writes. `live`: it works right now, so the one it is at turns. */
function List({ all, live }: { all: { id: string; text: string; state: ResearchQuestion['state']; note: string }[]; live: boolean }): ReactNode {
  return <ol className="research-questions">{all.map((q) => <li key={q.id} className={q.state === 'working' && !live ? 'waiting' : q.state}><i>{q.state === 'done' ? <Ring size={18} state="done" /> : q.state === 'working' && live ? <Ring size={18} /> : null}</i><span>{q.text}</span><em>{q.state === 'working' && !live ? 'Not finished' : q.note}</em></li>)}</ol>
}
const asList = (all: ResearchQuestion[]): Parameters<typeof List>[0]['all'] => all.map((q) => ({ ...q, note: STATE[q.state](q) }))
function chapters(all: NonNullable<Research['sections']>): Parameters<typeof List>[0]['all'] {
  const at = all.findIndex((s) => !s.done)
  return all.map((s, i) => ({ id: String(i), text: s.title, state: s.done ? 'done' as const : i === at ? 'working' as const : 'waiting' as const, note: s.done ? 'Written' : i === at ? 'Writing' : '' }))
}

/** A research from its first question to its report. It stands where the answer will be. */
export function ResearchAnswer({ m, session }: { m: Message; session: Session }): ReactNode {
  const r = m.research!, head = /^\s*# .*(\n|$)/.exec(m.text)?.[0] ?? ''
  return <><Progress m={m} session={session} />{m.text && <div className="report" data-report={m.id}>{head && <Markdown text={head} />}<Contents r={r} id={m.id} /><Markdown text={m.text.slice(head.length)} /><Save m={m} session={session} /></div>}</>
}
function Progress({ m, session }: { m: Message; session: Session }): ReactNode {
  const r = m.research!, [open, setOpen] = useState(false), [busy, setBusy] = useState(false), at = stageOf(r), connected = useApp((s) => s.connected), live = r.state === 'working'
  const act = (what: () => Promise<unknown>): void => { setBusy(true); void attempt(what).finally(() => setBusy(false)) }
  if (r.state === 'done') return (
    <section className="research" aria-label="Research">
      <button type="button" className="thinking" aria-expanded={open} onClick={() => setOpen(!open)}>{`${r.pagesRead} ${r.pagesRead === 1 ? 'page' : 'pages'} read for ${r.questions.length} ${r.questions.length === 1 ? 'question' : 'questions'}, ${r.sourcesUsed} used`}</button>
      <AnimatePresence initial={false}>{open && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} style={{ overflow: 'hidden' }}><List all={asList(r.questions)} live={false} />{r.wishes.length > 0 && <Wishes all={r.wishes} />}</motion.div>}</AnimatePresence>
    </section>
  )
  const asks = r.state === 'needs-you' && r.phase === 'task' ? r.asks : undefined, plan = r.state === 'needs-you' && r.phase === 'plan', free = connected && !busy && (live || session.state === 'idle')
  return (
    <section className="research" aria-label="Research">
      <ol className="research-stages" aria-label="How far it is">{STAGES.map((s, i) => <li key={s} className={i < at ? 'over' : i === at ? 'here' : ''} aria-current={i === at ? 'step' : undefined}>{s}</li>)}</ol>
      <h3>{asks ? (asks.length === 1 ? 'One question first' : 'A few questions first') : plan ? 'This is what it will look into' : r.state === 'paused' ? (m.state === 'failed' ? 'It stopped' : 'Paused') : r.state === 'failed' ? 'It could not be finished' : r.doing ?? 'Working'}</h3>
      {asks ? <Asks key={asks.join()} session={session} asks={asks} /> : plan ? <><OpenOnly research /><Plan session={session} questions={r.questions} /></> : <>
        {m.state === 'failed' && m.error && <p className="failed">{m.error}</p>}
        {progressText(r) && <p className="soft">{progressText(r)}.</p>}
        {r.sections ? <List all={chapters(r.sections)} live={live} /> : r.questions.length > 0 && <List all={asList(r.questions)} live={live} />}
        {r.wishes.length > 0 && <Wishes all={r.wishes} />}
        {live && r.phase === 'read' && r.sourcesUsed > 0 && <div className="web-acts"><Button small disabled={!free} onClick={() => act(() => client.ask('research.finish', { sessionId: session.id }))}>Write the report now</Button></div>}
        {r.state === 'paused' && <div className="web-acts"><Button small look="main" disabled={!free} onClick={() => act(() => client.ask('research.goOn', { sessionId: session.id }))}>Go on</Button>{r.phase === 'read' && r.sourcesUsed > 0 && <Button small disabled={!free} onClick={() => act(() => client.ask('research.finish', { sessionId: session.id }))}>Write from what is there</Button>}</div>}
      </>}
    </section>
  )
}
function Wishes({ all }: { all: string[] }): ReactNode { return <p className="research-wishes">You added: {all.map((w, i) => <span key={i}>{w}</span>)}</p> }

const KINDS: { as: ReportKind; name: string }[] = [{ as: 'pdf', name: 'PDF' }, { as: 'docx', name: 'Word' }, { as: 'html', name: 'Web page' }]
/** The report as a file, with the addresses of its sources. */
function Save({ m, session }: { m: Message; session: Session }): ReactNode {
  const connected = useApp((s) => s.connected), [busy, setBusy] = useState<ReportKind | null>(null)
  if (m.state !== 'done') return null
  const save = (as: ReportKind): void => { setBusy(as); void attempt(async () => { if (await saveAs(await client.ask('research.save', { sessionId: session.id, messageId: m.id, as }))) notify('Saved.') }).finally(() => setBusy(null)) }
  return <div className="report-save" role="group" aria-label="Save the report"><span>Save as</span>{KINDS.map((k) => <Button key={k.as} small disabled={!connected || !!busy} onClick={() => save(k.as)}>{busy === k.as ? 'One moment' : k.name}</Button>)}</div>
}

/** Where a long report goes, to jump there. */
function Contents({ r, id }: { r: Research; id: string }): ReactNode {
  if (r.state !== 'done' || !r.sections || r.sections.length < 3) return null
  const jump = (title: string): void => [...document.querySelectorAll<HTMLElement>(`[data-report="${id}"] h2, [data-report="${id}"] h3`)].find((h) => h.textContent.trim() === title.trim())?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })
  return <nav className="research-contents" aria-label="Contents">{r.sections.map((s) => <button key={s.title} type="button" className="link" onClick={() => jump(s.title)}>{s.title}</button>)}</nav>
}
