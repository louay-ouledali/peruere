import { useEffect, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { create } from 'zustand'
import { dayOf, type BotInput, type BotTool, type Did, type DidKind, type Message, type ScheduleCard, type Session, type Steered, type SteerShown, type ToolCall } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, openSession, useApp } from '../lib/store.ts'
import { sameDayText } from '../lib/times.ts'
import { Button, Page, Switch } from '../ui/basics.tsx'
import { BotFace } from '../ui/BotFace.tsx'
import { Icon, type IconName } from '../ui/Icons.tsx'
import './steer.css'

const useAnswer = (session: Session, call: ToolCall): [boolean, (decision: 'once' | 'no', more?: { bot?: BotInput }) => void] => {
  const [sent, setSent] = useState(false)
  return [sent, (decision, more) => { setSent(true); void attempt(() => client.ask('tools.answer', { sessionId: session.id, callId: call.id, decision, ...more }).catch((e: unknown) => { setSent(false); throw e })) }]
}
const rises = { initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: 10 }, transition: { duration: 0.18 } }

/** The AI wants to change something in the app that is more than a look. */
export function SteerAsk({ session, call }: { session: Session; call: ToolCall }): ReactNode {
  const all = (call.input as { changes?: SteerShown[] } | null)?.changes ?? [], [sent, answer] = useAnswer(session, call)
  return (
    <motion.section className="ask" aria-label="Question" {...rises}>
      <h2>{all.length === 1 ? 'Change this in the app?' : 'Change these in the app?'}</h2>
      <ul className="steer-list">{all.map((c) => <li key={c.key}><b>{c.name}</b><span><s>{c.was}</s><span>{c.now}</span></span></li>)}</ul>
      <div className="ask-row"><Button look="main" disabled={sent} onClick={() => answer('once')}>Change {all.length === 1 ? 'it' : 'them'}</Button><Button disabled={sent} onClick={() => answer('no')}>No</Button></div>
    </motion.section>
  )
}

/** A bot the AI wants to set up, as a whole. What it may do can be switched off before the yes. */
export function BotAsk({ session, call, tools, does }: { session: Session; call: ToolCall; tools: Record<BotTool, { name: string; icon: IconName }>; does: (s: ScheduleCard) => string }): ReactNode {
  const input = call.input as { bot: BotInput; does?: ScheduleCard }, [bot, setBot] = useState(input.bot), [sent, answer] = useAnswer(session, call), services = useApp((s) => s.sessions.length >= 0 ? bot.reads : [])
  const flip = (t: BotTool, on: boolean): void => setBot({ ...bot, tools: on ? input.bot.tools.filter((x) => x === t || bot.tools.includes(x)) : bot.tools.filter((x) => x !== t) })
  return (
    <motion.section className="ask bot-ask" aria-label="Question" {...rises}>
      <header><BotFace of={{ id: bot.name }} size={44} /><div><h2>Set up {bot.name}?</h2>{bot.line && <p>{bot.line}</p>}</div></header>
      {bot.character && <p className="bot-ask-says">{bot.character}</p>}
      {input.does && <p><b>By itself</b> {does(input.does)}</p>}
      {input.bot.tools.length > 0 && <ul>{input.bot.tools.map((t) => <li key={t}><Icon name={tools[t].icon} /><span>{tools[t].name}</span><Switch label={tools[t].name} on={bot.tools.includes(t)} onChange={(on) => flip(t, on)} /></li>)}
        {input.bot.reads.map((r) => <li key={r}><Icon name="plug" /><span>Read {r} by itself</span><Switch label={`Read ${r} by itself`} on={services.includes(r)} onChange={(on) => setBot({ ...bot, reads: on ? [...bot.reads, r] : bot.reads.filter((x) => x !== r) })} /></li>)}</ul>}
      <div className="ask-row"><Button look="main" disabled={sent} onClick={() => answer('once', { bot })}>Set it up</Button><Button disabled={sent} onClick={() => answer('no')}>No</Button></div>
    </motion.section>
  )
}

const useAll = create<Record<string, Steered[]>>(() => ({}))
let listens = false
/** What the AI changed in the app with this answer. One press sets it back. */
export function SteeredLines({ session, m }: { session: Session; m: Message }): ReactNode {
  const calls = m.steps?.flatMap((s) => s.calls).filter((c) => c.tool === 'change_app' || c.tool === 'make_bot').map((c) => c.id) ?? [], some = calls.length > 0, connected = useApp((s) => s.connected), all = useAll((s) => s[session.id])
  useEffect(() => {
    if (!some || !connected) return
    if (!listens) { listens = true; client.on('steered', (x) => useAll.setState((a) => ({ [x.sessionId]: [...(a[x.sessionId] ?? []).filter((o) => o.id !== x.id), x] }))) }
    if (!useAll.getState()[session.id]) void client.ask('steer.list', { sessionId: session.id }).then((x) => useAll.setState({ [session.id]: [...x].reverse() }), () => {})
  }, [some, connected, session.id])
  const mine = (all ?? []).filter((x) => calls.includes(x.callId))
  if (!mine.length) return null
  return (
    <section className="proof steered" aria-label="Changed in the app">{mine.map((x) => (
      <div key={x.id} className="soft said"><span>{x.key === 'bot' ? <>Set up the bot {x.now}.</> : <>{x.name}: {x.back ? `${x.was} again` : `now ${x.now}`}.</>}</span>{x.back ? x.key === 'bot' && <span>You took it back.</span> : <button type="button" className="link" onClick={() => void attempt(() => client.ask('steer.back', { id: x.id }))}>{x.key === 'bot' ? 'Take it back' : `Back to ${x.was}`}</button>}</div>
    ))}</section>
  )
}

const SIGN: Record<DidKind, IconName> = { files: 'code', account: 'plug', setting: 'tune', memory: 'brain', bot: 'bot', schedule: 'clock', command: 'terminal', program: 'code' }
/** Everything the AI did, over all chats, newest first. */
export function DidPage(): ReactNode {
  const [all, setAll] = useState<Did[] | null>(null), [more, setMore] = useState(true), [busy, setBusy] = useState<string | null>(null), connected = useApp((s) => s.connected), MOST = 60
  useEffect(() => { if (connected) void attempt(async () => { const x = await client.ask('did.list', { most: MOST }); setAll(x); setMore(x.length === MOST) }) }, [connected])
  const further = (): void => void attempt(async () => { const x = await client.ask('did.list', { before: all!.at(-1)!.at, most: MOST }); setAll([...all!, ...x.filter((n) => !all!.some((o) => o.id === n.id))]); setMore(x.length === MOST) })
  const back = (d: Did): void => { setBusy(d.id); void attempt(async () => { const x = await client.ask('did.back', { id: d.id }); setAll((a) => a!.map((o) => (o.id === x.id ? x : o))) }).then(() => setBusy(null)) }
  const today = dayOf(new Date()), days = [...Map.groupBy(all ?? [], (d) => dayOf(new Date(d.at)))]
  return (
    <Page title="What the AI did" lead="In all chats, newest first. Most of it can be taken back here.">
      {all && !all.length && <p className="soft">Nothing yet. As soon as the AI changes a file, a setting or something in your accounts, it stands here.</p>}
      {days.map(([day, list]) => (
        <section key={day} className="all-did"><h2 className="part">{day === today ? 'Today' : sameDayText(new Date(list[0]!.at), new Date()).replace(/^./, (c) => c.toUpperCase())}</h2>
          <ul>{list.map((d) => (
            <li key={d.id} className={d.back === 'done' ? 'back' : ''}><Icon name={SIGN[d.kind]} />
              <div><b dir="auto">{d.text}</b><small>{new Date(d.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} in <button type="button" className="link" onClick={() => void attempt(() => openSession(d.sessionId))}>{d.title}</button></small></div>
              {d.back === 'can' ? <Button small disabled={busy !== null} onClick={() => back(d)}>Take it back</Button> : <small className="did-why">{d.back === 'done' ? 'Taken back' : d.back}</small>}</li>
          ))}</ul></section>
      ))}
      {all && all.length > 0 && more && <p><Button small onClick={further}>Show older ones</Button></p>}
    </Page>
  )
}
