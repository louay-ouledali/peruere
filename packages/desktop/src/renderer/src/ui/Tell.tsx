import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { dayOf, FIRST_BOT, type AskItem, type NewsItem } from '@app/shared'
import { client } from '../lib/client.ts'
import { useAway } from '../lib/away.ts'
import { moreTime, rung } from '../lib/shelf.ts'
import { attempt, notify, useApp, useParts } from '../lib/store.ts'
import { CameOut, useFollowed } from '../work/Follow.tsx'
import { freshOf, openNews, putAway, questionOf, setQuiet, STAYS, useTold } from '../lib/tell.ts'
import { sameDayText, soonText } from '../lib/times.ts'
import { Button, Switch } from './basics.tsx'
import { BotFace } from './BotFace.tsx'
import { Icon, IconButton, type IconName } from './Icons.tsx'
import { Drawn } from './Logo.tsx'
import './tell.css'

/** A few words about what was just done. They stand above the message box and go by themselves. Something that went wrong stays a little longer. */
export function Whisper(): ReactNode {
  const { notice, offer, bad } = useParts('notice', 'offer', 'bad'), [rests, setRests] = useState(false)
  useEffect(() => {
    if (!notice || rests) return
    const t = setTimeout(() => useApp.setState({ notice: null }), (bad ? 5_000 : 2_200) + Math.min(9_000, notice.length * 55) + (offer ? 2_500 : 0))
    return () => clearTimeout(t)
  }, [notice, offer, bad, rests])
  const away = (): void => { setRests(false); useApp.setState({ notice: null }) }
  return (
    <AnimatePresence mode="wait">
      {notice && <motion.div key={notice} className={`whisper ${bad ? 'bad' : ''}`} role={bad ? 'alert' : 'status'} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.16 }} onMouseEnter={() => setRests(true)} onMouseLeave={() => setRests(false)}>
        <span>{notice}</span>
        {offer && <button type="button" onClick={() => { away(); offer.run() }}>{offer.name}</button>}
        {bad && <IconButton icon="close" look="small" tip="Close" tipAt="above" onClick={away} />}
      </motion.div>}
    </AnimatePresence>
  )
}

const SIGN: Record<NewsItem['kind'], IconName> = { asks: 'asks', bot: 'bot', reminder: 'clock', done: 'done', failed: 'close', follow: 'eye', download: 'download', team: 'people', phone: 'phone', quiet: 'moon' }
const DOES: Record<NewsItem['go']['to'], string> = { chat: 'Open the chat', bot: 'Open', followed: 'Have a look', models: 'Open the models', team: 'Open the team', phone: 'Have a look', research: 'Read it' }
/** Who tells it: the face of a bot, or a sign for what it is. */
function Who({ n, size }: { n: NewsItem; size: number }): ReactNode {
  const bot = useApp((s) => (n.botId && n.botId !== FIRST_BOT ? s.bots.find((b) => b.id === n.botId) : undefined))
  return bot ? <BotFace of={bot} size={size} /> : <Icon name={SIGN[n.kind]} />
}

/** One card at a time, at the top. The ring of the logo around the face is the time it has left. While a hand is on it, the ring stands still, and it shows what can be done. */
export function Tells(): ReactNode {
  const cards = useTold((s) => s.cards), open = useTold((s) => s.open), n = open ? undefined : cards[0], more = cards.length - 1
  // Whatever comes while the list is open stands in the list.
  useEffect(() => { if (open && cards.length) useTold.setState({ cards: [] }) }, [open, cards])
  return <AnimatePresence mode="popLayout">{n && <Card key={n.id} n={n} more={more} />}</AnimatePresence>
}
/** The one question behind an entry, when a press can answer it. */
function useQuestion(n: NewsItem): Question {
  const [ask, setAsk] = useState<Question>(null)
  useEffect(() => { if (n.kind === 'asks' && n.go.id) void questionOf(n.go.id).then(setAsk, () => {}) }, [n])
  return ask
}
type Question = { callId: string; q: AskItem } | null
/** What can be done about one entry without leaving: answer its choices, write back, or go there. */
function Acts({ n, ask, text, setText, away, open }: { n: NewsItem; ask: Question; text: string; setText: (t: string) => void; away: () => void; open: (n: NewsItem) => void }): ReactNode {
  const stays = STAYS.has(n.kind), writes = n.kind === 'bot' && n.go.to === 'chat' && !!n.go.id
  const after = useFollowed().find((f) => n.kind === 'follow' && f.id === n.go.id && f.asked)
  const answer = (pick: number): void => void attempt(async () => { await client.ask('chat.choose', { sessionId: n.go.id!, callId: ask!.callId, answers: [{ picks: [pick] }] }); putAway(n.id) })
  const send = (): void => { const t = text.trim(); if (t) void attempt(async () => { await client.ask('chat.send', { sessionId: n.go.id!, text: t }); setText(''); putAway(n.id); void client.ask('news.seen', { ids: [n.id] }).catch(() => {}); notify('Sent.') }) }
  if (after && n.says.endsWith('What came out of it?')) return <><CameOut id={after.id} text={text} setText={setText} done={(says) => { putAway(n.id); void client.ask('news.seen', { ids: [n.id] }).catch(() => {}); notify(says) }} /><Button small onClick={() => open(n)}>{DOES[n.go.to]}</Button></>
  if (ask) return ask.q.options.map((o, i) => <Button key={i} small title={o.says} onClick={() => answer(i)}>{o.label}</Button>)
  if (writes) return <form onSubmit={(e) => { e.preventDefault(); send() }}><input className="field" placeholder={`Write back to ${n.title}`} aria-label="Write back" value={text} onChange={(e) => setText(e.target.value)} /><IconButton icon="send" look="small main" tip="Send" type="submit" disabled={!text.trim()} /></form>
  const timer = n.kind === 'reminder' ? rung(n.scheduleId) : undefined
  if (n.kind === 'reminder') return <><Button small look="main" onClick={away}>Done</Button>{timer && <Button small onClick={() => void attempt(async () => { if (await moreTime(timer, 5)) away() })}>5 more minutes</Button>}{n.go.id && <Button small onClick={() => open(n)}>{DOES[n.go.to]}</Button>}</>
  if (n.kind === 'follow' && n.go.id) return <><Button small look="plain" onClick={() => open(n)}>{DOES[n.go.to]}</Button><Button small look="quiet" title="It then writes about this only when something is due. You can take it back on its page." onClick={() => void attempt(async () => { await client.ask('follow.change', { id: n.go.id!, less: true }); away(); notify(`“${n.title}” writes only when something is due now.`) })}>Less of this</Button></>
  return <Button small look={stays ? 'main' : 'plain'} onClick={() => open(n)}>{n.kind === 'asks' ? 'Answer' : DOES[n.go.to]}</Button>
}
function Card({ n, more }: { n: NewsItem; more: number }): ReactNode {
  const [on, setOn] = useState(false), [text, setText] = useState(''), ask = useQuestion(n), stays = STAYS.has(n.kind), box = useRef<HTMLElement>(null)
  const away = (): void => { putAway(n.id); if (stays) void client.ask('news.seen', { ids: [n.id] }).catch(() => {}) }
  const wide = on || !!text || stays
  return (
    <motion.section ref={box} layout="position" className={`tell ${wide ? 'on' : ''} ${stays ? 'stays' : ''}`} role="status" aria-label={n.title} data-more={more > 0 || undefined} initial={{ opacity: 0, y: -28, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -18, scale: 0.97 }} transition={{ type: 'spring', stiffness: 420, damping: 34 }}
      onMouseEnter={() => setOn(true)} onMouseLeave={() => setOn(false)} onFocus={() => setOn(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOn(false) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); away() } }}>
      <button type="button" className="tell-says" title={DOES[n.go.to]} onClick={() => openNews(n)}>
        <span className="tell-who"><Drawn of="ring-small" className="tell-ring" /><Who n={n} size={27} /></span>
        <span className="tell-text"><b dir="auto">{n.title}</b><span dir="auto">{ask ? ask.q.question : n.says}</span></span>
      </button>
      <IconButton icon="close" look="small" tip="Put it away" onClick={away} />
      {!stays && <i className="tell-time" aria-hidden="true" onAnimationEnd={away} />}
      <AnimatePresence initial={false}>{wide && <motion.div className="tell-acts" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.16 }}><div>
        {n.why && <p className="tell-why" dir="auto">{n.why}</p>}
        <Acts n={n} ask={ask} text={text} setText={setText} away={away} open={openNews} />
        {more > 0 && <button type="button" className="link" onClick={() => useTold.setState({ open: true })}>{more === 1 ? 'One more' : `${more} more`}</button>}
      </div></motion.div>}</AnimatePresence>
    </motion.section>
  )
}

const evening = (): string => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0); return d.toISOString() }
/** What was new stays marked while the list is open, and counts as seen once it closes. */
export function useSeen(open: boolean): { current: Set<string> } {
  const was = useRef(new Set<string>()), there = useTold((s) => !!s.items)
  useEffect(() => { if (!open) { was.current = new Set(); return } was.current = new Set((useTold.getState().items ?? []).filter((n) => !n.seen).map((n) => n.id)); if (was.current.size) void client.ask('news.seen', { ids: 'all' }).catch(() => {}) }, [open, there])
  return was
}
export function Quiet({ onChosen }: { onChosen?: () => void }): ReactNode {
  const quiet = useTold((s) => s.quiet), still = !!quiet.until && Date.parse(quiet.until) > Date.now()
  const until = (at: string): void => { onChosen?.(); void setQuiet(at, quiet.lets) }
  return (
    <div className="news-quiet">
      {still ? <div className="said"><b>Quiet until {soonText(new Date(quiet.until!), new Date())}</b><button type="button" className="link" onClick={() => void setQuiet(null)}>End it now</button></div>
        : <div><Button small onClick={() => until(new Date(Date.now() + 3_600_000).toISOString())}>One hour</Button><Button small onClick={() => until('appointment')}>This meeting</Button><Button small onClick={() => until(evening())}>Until tomorrow</Button></div>}
      <label>Questions still come through<Switch label="Questions still come through" on={quiet.lets === 'asks'} onChange={(on) => { const lets = on ? 'asks' : 'nothing'; if (still) void setQuiet(quiet.until, lets); else useTold.setState({ quiet: { ...quiet, lets } }) }} /></label>
    </div>
  )
}
/** Everything that came, by day. `acts`: what can be done stands under each entry that needs something, as there are no cards. */
export function Entries({ was, open = openNews, acts }: { was: { current: Set<string> }; open?: (n: NewsItem) => void; acts?: boolean }): ReactNode {
  const items = useTold((s) => s.items), today = dayOf(new Date())
  const groups = [...Map.groupBy(items ?? [], (n) => { const d = dayOf(new Date(n.at)); return d === today ? 'Today' : sameDayText(new Date(n.at), new Date()).replace(/^./, (c) => c.toUpperCase()) })]
  return (
    <div className="news-all">
      {items && !items.length && <p className="soft">Nothing yet. When a bot writes to you, a long answer is ready or something needs you, it stands here.</p>}
      {groups.map(([day, all]) => <section key={day} aria-label={day}><h3>{day}</h3>{all.map((n) => (
        <div key={n.id} className={`news-one ${was.current.has(n.id) || !n.seen ? 'new' : ''}`}><button type="button" title={DOES[n.go.to]} onClick={() => open(n)}><span className="news-who"><Who n={n} size={26} /></span><b dir="auto">{n.title}</b><time>{new Date(n.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time><span dir="auto">{n.says}</span></button>
          <IconButton icon="close" look="small" tip="Take it out" tipAt="to-left" onClick={() => void attempt(() => client.ask('news.remove', { ids: [n.id] }))} />
          {acts && (n.kind === 'asks' || (n.kind === 'bot' && n.go.to === 'chat' && !!n.go.id)) && <Under n={n} open={open} />}</div>))}</section>)}
    </div>
  )
}
function Under({ n, open }: { n: NewsItem; open: (n: NewsItem) => void }): ReactNode {
  const ask = useQuestion(n), [text, setText] = useState('')
  return <div className="tell-acts"><div>{ask && <p>{ask.q.question}</p>}<Acts n={n} ask={ask} text={text} setText={setText} away={() => putAway(n.id)} open={open} /></div></div>
}
/** In the lower right corner, on every page: how much is new, and all of it when pressed. A moon stands there while it is quiet. */
export function News(): ReactNode {
  const { items, quiet, open } = useTold(), box = useRef<HTMLDivElement>(null), [choose, setChoose] = useState(false), dates = useApp((s) => s.connected)
  const count = freshOf(items).length, still = !!quiet.until && Date.parse(quiet.until) > Date.now()
  const close = (): void => { useTold.setState({ open: false }); setChoose(false) }
  useAway(box, open, close)
  const was = useSeen(open)
  if (!dates) return null
  return (
    <div className="news" ref={box}>
      <button type="button" className="corner-button" aria-label={still ? `Quiet until ${soonText(new Date(quiet.until!), new Date())}` : count ? `${count} new` : 'What came'} aria-expanded={open} aria-haspopup="dialog" onClick={() => (open ? close() : useTold.setState({ open: true }))}><Icon name={still ? 'moon' : 'bell'} /><span>{still ? 'Quiet' : 'Alerts'}</span>{count > 0 && <b>{count > 99 ? '99' : count}</b>}</button>
      <AnimatePresence>{open && <motion.section className="news-list" role="dialog" aria-label="What came" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} transition={{ duration: 0.15 }}>
        <header><h2>What came</h2><IconButton icon="moon" look="small" tip={still ? 'Quiet time' : 'Be quiet for a while'} tipAt="to-left" aria-pressed={choose || still} onClick={() => setChoose(!choose)} />{!!items?.length && <IconButton icon="remove" look="small" tip="Clear the list" tipAt="to-left" onClick={() => void attempt(() => client.ask('news.remove', { ids: items.map((n) => n.id) }))} />}</header>
        {(choose || still) && <Quiet onChosen={() => setChoose(false)} />}
        <Entries was={was} />
      </motion.section>}</AnimatePresence>
    </div>
  )
}
