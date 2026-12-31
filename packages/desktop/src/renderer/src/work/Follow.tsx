import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { create } from 'zustand'
import type { Bot, Followed, FollowKind, FollowPoint, FollowSource, Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, go, into, notify, openSession, up, useApp } from '../lib/store.ts'
import { momentText } from '../lib/times.ts'
import { writeWords } from '../lib/words.ts'
import { Button, Page, Row, Sure } from '../ui/basics.tsx'
import { Icon, IconButton, type IconName } from '../ui/Icons.tsx'
import { useVoiceTools } from '../voice/VoiceTools.tsx'
import { openRehearsal } from './Rehearse.tsx'
import './follow.css'

/** What the bots follow. Asked for once, then the service says what changes. */
const useAll = create<{ all: Followed[] | null }>(() => ({ all: null }))
let asked = false
export function useFollowed(botId?: string): Followed[] {
  const all = useAll((s) => s.all), connected = useApp((s) => s.connected)
  useEffect(() => { if (!connected || asked) return; asked = true; client.on('follow', (x) => useAll.setState({ all: x })); client.ask('follow.list', {}).then((x) => useAll.setState({ all: x }), () => { asked = false }) }, [connected])
  return (all ?? []).filter((f) => !botId || f.botId === botId)
}
const keep = (f: Followed): Followed => { useAll.setState(({ all }) => ({ all: all?.some((x) => x.id === f.id) ? all.map((x) => (x.id === f.id ? f : x)) : [...(all ?? []), f] })); return f }
const ask = (what: () => Promise<Followed>): void => void attempt(async () => { keep(await what()) })

const useAside = create<Record<string, true>>(() => ({}))
/** The thing whose appointment is over and whose bot asks about it. In a chat, what is written next is the answer: only in the newest one with this bot, and not when the user would rather write something else. */
export function useAfter(botId: string | undefined, session: Session | null | undefined): Followed | null {
  const all = useFollowed(botId), aside = useAside(), newest = useApp((s) => s.sessions.filter((x) => x.botId === botId && x.kind === 'chat').reduce<Session | null>((a, b) => (!a || b.createdAt > a.createdAt ? b : a), null)?.id)
  return botId && (!session || session.id === newest || !newest) ? all.findLast((f) => f.asked && !aside[f.id]) ?? null : null
}
export function AfterLine({ of, bot }: { of: Followed; bot: Bot }): ReactNode {
  return <div className="until-on"><span>This gets noted for “{of.title}”</span><button type="button" className="link" onClick={() => useAside.setState({ [of.id]: true })}>Write to {bot.name} instead</button></div>
}
export const sayAfter = async (of: Followed, sessionId: string, words: string): Promise<boolean> => !!await attempt(() => client.ask('follow.heard', { id: of.id, words, sessionId }))

/** What came out of an appointment, written or spoken. */
export function CameOut({ id, text, setText, done }: { id: string; text: string; setText: (t: string) => void; done: (says: string) => void }): ReactNode {
  const area = useRef<HTMLTextAreaElement>(null), now = useRef(text), [busy, setBusy] = useState(false)
  now.current = text
  const { line, button, sheet } = useVoiceTools({ draft: `after:${id}`, text, read: () => now.current, write: (_, change) => setText(change(now.current)), area, session: async () => undefined, busy })
  const send = (): void => { const words = text.trim(); if (!words || busy) return; setBusy(true); void attempt(async () => { const r = await client.ask('follow.heard', { id, words }); setText(''); done(r.says) }).finally(() => setBusy(false)) }
  return (
    <form className="came-out" onSubmit={(e) => { e.preventDefault(); send() }}>
      {line}
      <textarea ref={area} className="field" rows={2} maxLength={4000} aria-label="What came out of it" placeholder="What came out of it?" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
      <div className="came-out-acts">{button}<Button small look="main" type="submit" disabled={busy || !text.trim()}>{busy ? 'Reading it' : 'Send'}</Button></div>
      {sheet}
    </form>
  )
}

/** Hands a chat to a bot, with a few words if the user had some. */
export async function tellBot(b: Bot, sessionId: string, words?: string): Promise<boolean> {
  const f = await attempt(() => client.ask('follow.tell', { sessionId, botId: b.id, ...(words ? { words } : {}) }))
  if (f) { keep(f); notify(`${b.name} follows “${f.title}” now.`) }
  return !!f
}
/** "@Dawn keep an eye on this": the bot that is meant, and what it is told. */
export function toldTo(text: string, bots: Bot[]): { bot: Bot; words: string } | null {
  if (!text.startsWith('@')) return null
  const b = bots.filter((x) => x.on && text.slice(1, x.name.length + 1).toLowerCase() === x.name.toLowerCase() && !/[\p{L}\p{N}]/u.test(text[x.name.length + 1] ?? ' ')).sort((x, y) => y.name.length - x.name.length)[0]
  return b ? { bot: b, words: text.slice(b.name.length + 1).replace(/^[\s,:.]+/, '').trim() } : null
}

const RANK: Record<FollowPoint['state'], number> = { missing: 0, unsure: 1, open: 2, there: 3, done: 4 }
const SAYS: Record<FollowPoint['state'], string> = { missing: 'Missing', unsure: 'Not sure', open: 'Not checked yet', there: 'There', done: 'Done' }
const SIGN: Record<FollowKind, IconName> = { mail: 'mail', event: 'calendar', chat: 'chat', file: 'report', note: 'book', page: 'globe', words: 'write' }
const isDay = (due: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(due)
const dueText = (due: string | null): string => {
  if (!due) return ''
  const t = momentText(new Date(isDay(due) ? `${due}T23:59` : due), new Date())
  return isDay(due) ? t.replace(/ at 23:59$/, '') : t
}
/** One line: what is missing first, because that is what somebody wants to know. */
export function lineOf(f: Followed): string {
  if (f.looking) return 'Being compared'
  const n = (s: FollowPoint['state']): FollowPoint[] => f.points.filter((p) => p.state === s), miss = n('missing'), unsure = n('unsure').length, ok = n('there').length + n('done').length, due = f.due ? `Due ${dueText(f.due)}` : ''
  const says = miss.length === 1 ? `Missing: ${miss[0]!.text}` : miss.length ? `${miss.length} things are missing` : unsure ? `${unsure === 1 ? 'One thing is' : `${unsure} things are`} not sure` : f.points.length && ok === f.points.length ? 'Everything is there' : f.points.length ? `${f.points.length} ${f.points.length === 1 ? 'point' : 'points'}, not compared yet` : 'Nothing asked yet'
  return [says, due].filter(Boolean).join('. ')
}

const missing = (f: Followed): number => (f.state === 'on' ? f.points.filter((p) => p.state === 'missing').length : 0)
/** How many things are missing in all that one bot follows. */
export const useMissing = (botId: string): { n: number; first: Followed | null } => { const all = useFollowed(botId); return { n: all.reduce((n, f) => n + missing(f), 0), first: all.find((f) => missing(f)) ?? null } }
/** Before the first word to a bot: what it looks after for the user, what lacks something first. */
export function LooksAfter({ b }: { b: Bot }): ReactNode {
  const all = useFollowed(b.id).filter((f) => f.state !== 'done').sort((x, y) => missing(y) - missing(x) || (x.due ?? '9').localeCompare(y.due ?? '9'))
  if (!all.length) return null
  return (
    <div className="looks-after">
      {all.slice(0, 3).map((f) => <button key={f.id} type="button" onClick={() => go('bots', `${b.id}/f/${f.id}`)}><b>{f.title}</b><span className={missing(f) ? 'is-missing' : undefined}>{f.state === 'asks' ? 'Shall it follow this?' : lineOf(f)}</span></button>)}
      {all.length > 3 && <button type="button" className="link alone" onClick={() => go('bots', b.id)}>{all.length - 3} more</button>}
    </div>
  )
}
/** On the page of a bot: what it follows, the most urgent first. */
export function Follows({ b }: { b: Bot }): ReactNode {
  const all = useFollowed(b.id), read = useAll((s) => s.all !== null), [text, setText] = useState(''), [more, setMore] = useState(false)
  const on = all.filter((f) => f.state !== 'done').sort((x, y) => Number(y.state === 'asks') - Number(x.state === 'asks') || (x.due ?? '9').localeCompare(y.due ?? '9')), done = all.filter((f) => f.state === 'done')
  const add = (): void => { const title = text.trim(); if (title) void attempt(async () => { const f = keep(await client.ask('follow.add', { botId: b.id, title })); setText(''); into(`${b.id}/f/${f.id}`) }) }
  return (
    <><h2 className="part">What it follows</h2>
      {read && !on.length && <p className="soft">Something you work on. {b.name} remembers what was asked for it, looks at what you have, and tells you what is missing. In a chat, write “@{b.name}” and what it should look after.</p>}
      {on.map((f) => f.state === 'asks'
        ? <Row key={f.id} title={f.title} text={`${b.name} asks if it shall follow this.${f.due ? ` Due ${dueText(f.due)}.` : ''}`}><Button small look="main" onClick={() => ask(() => client.ask('follow.change', { id: f.id, state: 'on' }))}>Yes, follow it</Button><Button small look="quiet" onClick={() => void attempt(() => client.ask('follow.remove', { id: f.id }))}>No</Button></Row>
        : <Row key={f.id} title={f.title} text={<span className={f.points.some((p) => p.state === 'missing') ? 'is-missing' : ''}>{lineOf(f)}</span>} open={() => into(`${b.id}/f/${f.id}`)} />)}
      <form className="shop-search bot-teach" onSubmit={(e) => { e.preventDefault(); add() }}><input className="field" type="text" maxLength={100} aria-label="Something new to follow" placeholder="Presentation for Thursday" value={text} onChange={(e) => setText(e.target.value)} /><Button type="submit" disabled={!text.trim()}>Follow it</Button></form>
      {done.length > 0 && <p className="shop-note"><button type="button" className="link alone" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Hide what is finished' : `${done.length} finished`}</button></p>}
      {more && done.map((f) => <Row key={f.id} title={f.title} text="Finished" open={() => into(`${b.id}/f/${f.id}`)} />)}</>
  )
}

/** The words a point comes from, or where it was found. Only one of them is open, so the list stays short. */
function Point({ f, p, open, onOpen }: { f: Followed; p: FollowPoint; open: boolean; onOpen: () => void }): ReactNode {
  const from = f.sources.find((s) => s.id === p.source), set = (state: FollowPoint['state']): void => ask(() => client.ask('follow.point.set', { id: f.id, pointId: p.id, state }))
  return (
    <li className={`follow-point ${p.state}`}>
      <button type="button" className="point-head" aria-expanded={open} onClick={onOpen}><i aria-hidden="true">{p.state === 'there' || p.state === 'done' ? <Icon name="done" /> : p.state === 'unsure' ? '?' : ''}</i><span><b>{p.text}</b><small>{SAYS[p.state]}{p.where ? `, ${p.where}` : ''}</small></span><Icon name={open ? 'up' : 'down'} /></button>
      <AnimatePresence initial={false}>{open && <motion.div className="point-more" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }}>
        {p.quote && <p><small>Asked{from?.by ? ` by ${from.by}` : ''}{from ? ` in “${from.title}”` : ''}</small>{p.quote}</p>}
        {p.found && <p><small>Found{p.where ? ` on ${p.where.charAt(0).toLowerCase()}${p.where.slice(1)}` : ''}</small>{p.found}</p>}
        <div>{p.state !== 'done' ? <Button small onClick={() => set('done')}>It is done</Button> : <Button small onClick={() => set('open')}>Look at it again</Button>}<Button small look="quiet" onClick={() => ask(() => client.ask('follow.point.remove', { id: f.id, pointId: p.id }))}>Not needed</Button></div>
      </motion.div>}</AnimatePresence>
    </li>
  )
}
const openSource = (s: FollowSource): void => {
  if (s.kind === 'chat') void openSession(s.ref)
  else if (s.kind === 'file' && !s.ref.startsWith('chat:')) void window.bridge.openFile(s.ref).then((wrong) => { if (wrong) notify('This file could not be opened. It may have been moved.') })
  else if (/^https:/.test(s.ref)) window.open(s.ref, '_blank')
}
const canOpen = (s: FollowSource): boolean => s.kind === 'chat' || (s.kind === 'file' && !s.ref.startsWith('chat:') && 'openFile' in window.bridge) || /^https:/.test(s.ref)

/** One thing a bot follows: what is missing, what is there, and what belongs to it. */
export function OneFollowed({ b, id }: { b: Bot; id: string }): ReactNode {
  const f = useFollowed().find((x) => x.id === id), [open, setOpen] = useState<string | null>(null), [paste, setPaste] = useState<string | null>(null), [point, setPoint] = useState(''), [name, setName] = useState<string | null>(null), [busy, setBusy] = useState(false), [came, setCame] = useState(''), [read, setRead] = useState<{ id: string; text: string } | null>(null)
  useEffect(() => { if (useAll.getState().all && !f) up() }, [f])
  if (!f) return null
  const points = [...f.points].sort((x, y) => RANK[x.state] - RANK[y.state]), works = f.sources.some((s) => s.role === 'work'), changed = f.sources.filter((s) => s.changed)
  const goOn = (): void => { setBusy(true); void attempt(async () => { const r = await client.ask('follow.go', { id }); await openSession(r.sessionId); writeWords(r.sessionId, (now) => now || r.words) }).finally(() => setBusy(false)) }
  const addFile = (role: 'work' | 'asks'): void => void attempt(async () => { const path = await window.bridge.pick('document'); if (path) keep(await client.ask('follow.source.add', { id, kind: 'file', ref: path, role })) })
  const change = (c: { title?: string; due?: string | null; quiet?: boolean; less?: boolean; state?: Followed['state'] }): void => ask(() => client.ask('follow.change', { id, ...c }))
  const said = f.said.at(-1), slides = f.sources.filter((s) => s.kind === 'file' && s.role === 'work').map((s) => ({ ref: s.ref, name: s.title }))
  return (
    <Page title={f.title} lead={[f.due ? `Due ${dueText(f.due)}.` : '', f.next ? `You stopped here: ${f.next}` : '', f.state === 'done' ? 'Finished.' : ''].filter(Boolean).join(' ') || undefined}>
      <div className="follow-bar">
        {f.state === 'done' ? <Button onClick={() => change({ state: 'on' })}>Follow it again</Button> : <>
          <Button look="main" disabled={busy} onClick={goOn}>Go on with it</Button>
          {f.coming && Date.parse(f.coming.at) > Date.now() && slides.length > 0 && <Button look="quiet" title={`Say it out loud once before “${f.coming.title}”.`} onClick={() => openRehearsal(undefined, slides)}>Rehearse it</Button>}
          {f.looking ? <Button onClick={() => ask(() => client.ask('follow.stop', { id }))}>Stop comparing</Button> : <Button disabled={!f.points.length || !works} title={!works ? 'Add the file you work on first.' : !f.points.length ? 'Nothing was asked yet.' : undefined} onClick={() => ask(() => client.ask('follow.look', { id }))}>Compare now</Button>}
          <span className="gap" /><Button look="quiet" onClick={() => change({ state: 'done' })}>It is finished</Button></>}
      </div>
      {f.looking && <p className="soft" role="status">{b.name} compares what was asked with what you have. You can go on working, you always come first.</p>}
      {f.waits && !f.looking && <p className="soft">{b.name} looks at it again in a quiet moment.</p>}
      {f.problem && <p className="failed">{f.problem}</p>}
      {!f.looking && changed.length > 0 && <p className="soft">Changed since the last look: {changed.map((s) => s.title).join(', ')}.</p>}
      {said && !f.looking && <blockquote className="follow-said"><p>{said.text}</p><small>{b.name}, {momentText(new Date(said.at), new Date())}. {said.why}</small></blockquote>}
      {f.asked && <CameOut id={f.id} text={came} setText={setCame} done={notify} />}
      <h2 className="part">What was asked</h2>
      {points.length > 0 && <ul className="follow-points">{points.map((p) => <Point key={p.id} f={f} p={p} open={open === p.id} onOpen={() => setOpen(open === p.id ? null : p.id)} />)}</ul>}
      <form className="shop-search bot-teach" onSubmit={(e) => { e.preventDefault(); const t = point.trim(); if (t) { ask(() => client.ask('follow.point.add', { id, text: t })); setPoint('') } }}><input className="field" type="text" maxLength={300} aria-label="Something it has to have" placeholder="Something it has to have" value={point} onChange={(e) => setPoint(e.target.value)} /><Button type="submit" disabled={!point.trim()}>Add</Button></form>
      {paste === null ? <p className="follow-paste"><button type="button" className="link alone" onClick={() => setPaste('')}>Or paste a mail or a task, and {b.name} takes the points from it</button></p>
        : <form className="follow-words" onSubmit={(e) => { e.preventDefault(); const t = paste.trim(); if (t) { ask(() => client.ask('follow.source.add', { id, kind: 'words', ref: '', title: 'Pasted words', role: 'asks', text: t })); setPaste(null) } }}><textarea className="field" rows={6} autoFocus maxLength={20_000} aria-label="A mail or a task" placeholder="Paste it here" value={paste} onChange={(e) => setPaste(e.target.value)} /><div><Button small look="main" type="submit" disabled={!paste.trim()}>Take the points</Button><Button small look="quiet" onClick={() => setPaste(null)}>Cancel</Button></div></form>}
      <h2 className="part">What belongs to it</h2>
      {f.sources.map((s) => <Row key={s.id} title={s.title} sign={<Icon name={SIGN[s.kind]} />} text={[s.role === 'work' ? 'What you work on' : s.role === 'asks' ? 'What was asked' : '', s.by ? `from ${s.by}` : '', s.changed ? 'changed since the last look' : ''].filter(Boolean).join(', ')} {...(canOpen(s) ? { open: () => openSource(s) } : s.kind === 'mail' || s.kind === 'words' || s.kind === 'event' ? { open: () => (read?.id === s.id ? setRead(null) : void attempt(async () => setRead({ id: s.id, text: (await client.ask('follow.source.read', { id, sourceId: s.id })).text || 'Nothing of it was kept.' }))) } : {})} {...(read?.id === s.id ? { below: <p className="follow-read" dir="auto">{read.text}</p> } : {})}><IconButton icon="close" look="small" tip="Take it out" tipAt="to-left" onClick={() => ask(() => client.ask('follow.source.remove', { id, sourceId: s.id }))} /></Row>)}
      {'pick' in window.bridge && <div className="follow-add"><Button small onClick={() => addFile('work')}>Add the file you work on</Button><Button small look="quiet" onClick={() => addFile('asks')}>Add a file with what was asked</Button></div>}
      <h2 className="part">More</h2>
      <Row title="Name">{name === null ? <Button small onClick={() => setName(f.title)}>Change</Button> : <input className="field" autoFocus maxLength={100} value={name} aria-label="Name" onChange={(e) => setName(e.target.value)} onBlur={() => { if (name.trim() && name.trim() !== f.title) change({ title: name.trim() }); setName(null) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.stopPropagation(); setName(null) } }} />}</Row>
      <Row title="Due" text="The day before, it says what is still open."><input className="field" type="date" aria-label="Due" value={f.due?.slice(0, 10) ?? ''} onChange={(e) => change({ due: e.target.value || null })} /></Row>
      <Row title="It writes to you about this" text="Only when something changed or is due."><Button small onClick={() => change({ quiet: !f.quiet })}>{f.quiet ? 'It is quiet. Let it write' : 'Be quiet about it'}</Button></Row>
      <Row title="Less of this" text={f.less ? 'It writes about this only when something is due.' : 'It then writes only when something is due.'}><Button small onClick={() => change({ less: !f.less })}>{f.less ? 'Tell me all of it again' : 'Less of this'}</Button></Row>
      <Row title="Stop following" text="Your files and chats stay."><Sure quiet label="Forget it" yes="Forget it" onYes={() => void attempt(async () => { await client.ask('follow.remove', { id }); go('bots', b.id) })} /></Row>
    </Page>
  )
}
