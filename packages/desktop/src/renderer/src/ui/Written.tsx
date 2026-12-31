import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { AnimatePresence, Reorder, useDragControls } from 'motion/react'
import { create } from 'zustand'
import { giveStandIn } from '../lib/models.ts'
import { gmail, letterText, piecesIn, planText, type Letter, type PlanRow } from '../lib/written.ts'
import { client } from '../lib/client.ts'
import { copyText } from '../lib/copy.ts'
import { putToChat } from '../lib/put.ts'
import { atDesk, hasSide, openSide, useSide } from '../lib/side.ts'
import { backToAnswer, pulled, put, useMoved } from '../lib/shelf.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'
import { Icon, IconButton } from './Icons.tsx'
import { Markdown } from './Markdown.tsx'
import { SaveTo } from './SaveTo.tsx'
import './written.css'

/** What the user changed on a card, by the answer it stands in. The answer itself stays as the model wrote it. */
type Kept = Record<string, { letter?: Letter; rows?: PlanRow[] }>
const useKept = create<Kept>(() => { try { return JSON.parse(localStorage.getItem('cards') ?? '{}') as Kept } catch { return {} } })
useKept.subscribe((all) => { try { localStorage.setItem('cards', JSON.stringify(all)) } catch { /* no room: it stays until the window closes */ } })
const keep = (key: string, card: Kept[string] | null): void => { const { [key]: _, ...rest } = useKept.getState(); useKept.setState(card ? { ...Object.fromEntries(Object.entries(rest).slice(-79)), [key]: card } : rest, true) }

/** The words of an answer, with a card for each letter and each plan in it. */
export function AnswerText({ id, sessionId, text, asked, grows }: { id: string; sessionId: string; text: string; asked: string | undefined; grows: boolean }): ReactNode {
  const all = useMemo(() => piecesIn(text, { ...(asked ? { asked } : {}), grows }), [text, asked, grows])
  if (all.length === 1 && all[0]!.is === 'words') return <Markdown text={text} grows={grows} />
  return <>{all.map((p, i) => (p.is === 'words' ? <Markdown key={i} text={p.text} grows={grows && i === all.length - 1} /> : <Card key={i} at={`${id} ${i}`} sessionId={sessionId} p={p} />))}</>
}
/** A card stands in one place only. While it is beside the chat, one line here says so and brings it back. */
function Card({ at, sessionId, p }: { at: string; sessionId: string; p: Exclude<ReturnType<typeof piecesIn>[number], { is: 'words' }> }): ReactNode {
  const moved = useMoved(sessionId, at), side = useSide((s) => s.open && !s.kind)
  if (moved) return <p className="card-moved"><Icon name={p.is === 'plan' ? 'plan' : 'mail'} /><span>{p.is === 'plan' ? 'The plan' : p.letter.subject || 'The letter'} {moved.place === 'side' ? 'stands beside the chat' : 'stands above the message box'}</span>{moved.place === 'side' && !side && <button type="button" className="link alone" onClick={() => openSide(null)}>Show it</button>}<button type="button" className="link alone" onClick={() => backToAnswer(sessionId, moved.id)}>Bring it back here</button></p>
  return p.is === 'letter' ? <LetterCard at={at} sessionId={sessionId} letter={p.letter} open={p.open} /> : <PlanCard at={at} sessionId={sessionId} rows={p.rows} open={p.open} />
}

/** Sends it when somebody can answer now. Otherwise the words wait in the message box. */
function ask(sessionId: string, words: string): void {
  const s = useApp.getState().sessions.find((x) => x.id === sessionId)
  if (!s || s.state !== 'idle' || !useApp.getState().models.length && !useApp.getState().outside.connections.length) return putToChat(sessionId, words)
  void attempt(async () => { await giveStandIn(s); await client.ask('chat.send', { sessionId, text: words }) })
}
function useCopied(): [boolean, (text: string) => void] {
  const [is, set] = useState(false)
  return [is, (text) => void attempt(async () => { await copyText(text); set(true); setTimeout(() => set(false), 1_500) })]
}
/** Beside the chat, where it stays in view. The card in the answer and the one there are the same. */
function Beside({ onClick }: { onClick: () => boolean }): ReactNode { return hasSide() && atDesk() ? <IconButton icon="side" look="small" tip="Keep it beside the chat" tipAt="to-left" onClick={() => { if (onClick()) openSide(null) }} /> : null }

/** A letter, mail or message. It can be edited in its place, looked at by the model, and taken to Gmail. The app itself never sends it. */
export function LetterCard({ at, sessionId, letter, open, beside }: { at: string; sessionId: string; letter: Letter; open: boolean; /** It stands beside the chat, where the heading is drawn already. */ beside?: boolean }): ReactNode {
  const mine = useKept((s) => s[at]?.letter), now = mine ?? letter, area = useRef<HTMLTextAreaElement>(null), [copied, copy] = useCopied(), [busy, setBusy] = useState(false), [done, setDone] = useState(false), [saves, setSaves] = useState(false)
  const google = useApp((s) => s.services.some((x) => x.id === 'google-mail' && x.state === 'on')), microsoft = useApp((s) => s.services.some((x) => x.id === 'outlook-mail' && x.state === 'on')), joined = google || microsoft, changed = !!mine && letterText(mine) !== letterText(letter)
  // An answer goes to the drafts of the service that has the mail.
  const outlook = now.answers?.service === 'outlook-mail' && microsoft ? true : now.answers?.service === 'google-mail' && google ? false : !google && microsoft
  const set = (c: Partial<Letter>): void => { setDone(false); keep(at, { letter: { ...now, ...c } }) }
  useLayoutEffect(() => { const a = area.current; if (!a) return; const fit = (): void => { a.style.height = '0'; a.style.height = `${a.scrollHeight}px` }; fit(); const o = new ResizeObserver(fit); o.observe(a.parentElement!); return () => o.disconnect() }, [now.text])
  const toGmail = (): void => void attempt(async () => {
    if (joined) { setBusy(true); try { await client.ask('services.draft', { ...(now.to ? { to: now.to } : {}), subject: now.subject, text: now.text, ...(now.answers ? { answers: now.answers } : {}) }); setDone(true); notify(`The draft is in your ${outlook ? 'Outlook' : 'Gmail'}. It is not sent.`) } finally { setBusy(false) } return }
    const { url, whole } = gmail(now)
    if (!whole) { await copyText(now.text); notify('Gmail opens. The letter is long, so it was copied: paste it there.') }
    window.open(url, '_blank', 'noreferrer')
  })
  const field = (name: string, of: 'to' | 'subject', hint: string): ReactNode => <label><span>{name}</span><input type="text" spellCheck={of === 'subject'} placeholder={hint} readOnly={open} value={now[of]} onChange={(e) => set({ [of]: e.target.value })} /></label>
  return (
    <section className={`card letter-card ${beside ? 'bare' : ''}`} aria-label="Letter">
      {!beside && <header title="Pull it to the side or into the message" {...pulled({ kind: 'letter', at, letter: now })}><h4>{now.subject || 'Your letter'}</h4>{changed && <span>Changed by you</span>}<IconButton icon={copied ? 'done' : 'copy'} look="small" tip={copied ? 'Copied' : 'Copy'} tipAt="to-left" onClick={() => copy(now.text)} />{!open && <Beside onClick={() => put(sessionId, { kind: 'letter', at, letter: now })} />}</header>}
      {field('To', 'to', 'Address')}{field('Subject', 'subject', 'What it is about')}
      <textarea ref={area} aria-label="The letter" readOnly={open} rows={3} value={now.text} onChange={(e) => set({ text: e.target.value })} />
      {!open && <footer>
        <Button look="main" disabled={busy || done || !now.text.trim()} onClick={toGmail}>{busy ? 'One moment' : done ? `It is in ${outlook ? 'Outlook' : 'Gmail'}` : joined ? `Draft in ${outlook ? 'Outlook' : 'Gmail'}` : 'Open in Gmail'}</Button>
        <Button aria-expanded={saves} onClick={() => setSaves(!saves)}>Save to</Button>
        {changed && <Button onClick={() => ask(sessionId, `I changed the letter. Look at my version: is everything right and well said? Tell me briefly what isn’t, then give me the whole mended letter.${now.answers ? ' Leave the first line of the block as it is.' : ''}\n\n\`\`\`mail\n${now.answers ? `Answers: ${now.answers.service} ${now.answers.item}\n` : ''}${letterText(now)}\n\`\`\``)}>Check my changes</Button>}
        {changed && <Button look="quiet" onClick={() => keep(at, null)}>Undo</Button>}
      </footer>}
      {saves && !open && <SaveTo sessionId={sessionId} title={now.subject || 'Letter'} text={now.text} onDone={() => setSaves(false)} />}
    </section>
  )
}

const newId = (): string => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
/** A plan whose steps can be ticked, moved with the mouse or with Alt and the arrows, reworded and added to. */
export function PlanCard({ at, sessionId, rows, open, beside }: { at: string; sessionId: string; rows: PlanRow[]; open: boolean; beside?: boolean }): ReactNode {
  const title = useApp((s) => s.sessions.find((x) => x.id === sessionId)?.title), mine = useKept((s) => s[at]?.rows), now = mine ?? rows, [copied, copy] = useCopied(), [writes, setWrites] = useState<string | null>(null), box = useRef<HTMLElement>(null), [, measure] = useState(0), [saves, setSaves] = useState(false)
  const steps = now.filter((r) => !r.head), done = steps.filter((r) => r.done).length, changed = !!mine && planText(mine.map((r) => ({ ...r, done: false }))) !== planText(rows.map((r) => ({ ...r, done: false })))
  const set = (all: PlanRow[]): void => { if (!open) keep(at, { rows: all }) }
  /** Always begins with how it is this moment. Two changes can come before anything is drawn again, and the second must not take the first one back. */
  const alter = (how: (all: PlanRow[]) => PlanRow[]): void => set(how(useKept.getState()[at]?.rows ?? rows)), only = (id: string, c: Partial<PlanRow>): void => alter((all) => all.map((x) => (x.id === id ? { ...x, ...c } : x)))
  const move = (i: number, by: number): void => { const to = i + by; if (to < 0 || to >= now.length) return; const all = [...now], [r] = all.splice(i, 1); all.splice(to, 0, r!); set(all); requestAnimationFrame(() => box.current?.querySelector<HTMLElement>(`[data-row="${r!.id}"] .grip`)?.focus()) }
  const add = (after: string | null, head: boolean): void => { const r = { id: newId(), head, text: '', done: false }; alter((all) => { const i = after ? all.findIndex((x) => x.id === after) : -1, next = [...all]; next.splice(i < 0 ? all.length : i + 1, 0, r); return next }); setWrites(r.id) }
  const write = (id: string, text: string): void => { setWrites((w) => (w === id ? null : w)); if (text.trim()) only(id, { text: text.trim() }); else alter((all) => all.filter((x) => x.id !== id)) }
  let n = 0
  return (
    <section className={`card plan-card ${beside ? 'bare' : ''}`} aria-label="Plan" ref={box}>
      {!beside && <header title="Pull it to the side or into the message" {...pulled({ kind: 'plan', at, rows: now })}><h4>Plan</h4><span>{done ? `${done} of ${steps.length} done` : `${steps.length} steps`}</span><IconButton icon={copied ? 'done' : 'copy'} look="small" tip={copied ? 'Copied' : 'Copy'} tipAt="to-left" onClick={() => copy(planText(now))} />{!open && <Beside onClick={() => put(sessionId, { kind: 'plan', at, rows: now })} />}</header>}
      <i className="plan-bar-fill" style={{ width: `${steps.length ? (done / steps.length) * 100 : 0}%` }} aria-hidden="true" />
      <Reorder.Group as="ol" axis="y" values={now} onReorder={set}>
        <AnimatePresence initial={false}>
          {now.map((r, i) => { n = r.head ? 0 : n + 1; return <Row key={r.id} r={r} n={n} still={open} writes={writes === r.id} onWrite={(on) => setWrites(on ? r.id : null)} onMove={(by) => move(i, by)} onHold={() => measure((x) => x + 1)} onText={(text) => write(r.id, text)} onNext={() => add(r.id, false)} onTick={() => only(r.id, { done: !r.done })} onDrop={() => alter((all) => all.filter((x) => x.id !== r.id))} /> })}
        </AnimatePresence>
      </Reorder.Group>
      {!open && <footer>
        <Button small onClick={() => add(null, false)}>Add a step</Button><Button small onClick={() => add(null, true)}>Add a heading</Button>
        <span className="gap" />
        {changed && <Button small look="quiet" onClick={() => keep(at, null)}>Undo</Button>}
        {changed && <Button small onClick={() => ask(sessionId, `I changed the plan. Does it still work like this? Tell me briefly what doesn’t, then give me the whole plan again.\n\n\`\`\`plan\n${planText(now)}\n\`\`\``)}>Check my changes</Button>}
        <Button small aria-expanded={saves} onClick={() => setSaves(!saves)}>Save to</Button>
      </footer>}
      {saves && !open && <SaveTo sessionId={sessionId} title={title || 'Plan'} text={planText(now)} rows={now} onDone={() => setSaves(false)} />}
    </section>
  )
}
function Row({ r, n, still, writes, onWrite, onMove, onHold, onText, onNext, onTick, onDrop }: { r: PlanRow; n: number; still: boolean; writes: boolean; onWrite: (on: boolean) => void; onMove: (by: number) => void; /** Drawn once more, so every step is measured before one moves. Right after another chat they sometimes aren't yet, and the first drag would do nothing. */ onHold: () => void; onText: (text: string) => void; onNext: () => void; onTick: () => void; onDrop: () => void }): ReactNode {
  const hold = useDragControls(), over = useRef(false), [text, setText] = useState(r.text), [first, ...more] = r.text.split('\n')
  useEffect(() => { setText(r.text); over.current = false }, [r.text, writes])
  /** Leaving the field says the words too, also right after a key has said them. */
  const say = (words: string): void => { if (over.current) return; over.current = true; onText(words) }
  const keys = (e: KeyboardEvent): void => { if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); onMove(e.key === 'ArrowUp' ? -1 : 1) } }
  const grab = (e: PointerEvent): void => { if (!still && !e.button && !(e.target as HTMLElement).closest('input, textarea, .tick-box, .row-acts')) { e.preventDefault(); onHold(); hold.start(e) } }
  return (
    <Reorder.Item as="li" value={r} data-row={r.id} dragListener={false} dragControls={hold} className={`${r.head ? 'plan-head' : 'plan-step'} ${r.done ? 'done' : ''}`} whileDrag={{ scale: 1.02, zIndex: 5 }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.16 }} onKeyDown={keys} onPointerDown={grab} onDoubleClick={() => { if (!still) onWrite(true) }}>
      {!still && <button type="button" className="grip" aria-label={`Move “${first}”. Alt and the arrows move it too`} title="Drag it to another place"><Icon name="grip" /></button>}
      {!r.head && <button type="button" className="tick-box" role="checkbox" aria-checked={r.done} aria-label={first} disabled={still} onClick={onTick}>{r.done ? <Icon name="done" /> : n}</button>}
      {writes ? <textarea className="field" autoFocus rows={Math.max(1, text.split('\n').length)} aria-label={r.head ? 'Heading' : 'Step'} placeholder={r.head ? 'A heading' : 'What is to be done'} value={text} onChange={(e) => setText(e.target.value)} onBlur={() => say(text)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); const goes = !!text.trim() && !r.text; say(text); if (goes) onNext() } if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); say(r.text) } }} />
        : <div className="plan-words"><b>{first}</b>{more.map((m, i) => <small key={i}>{m}</small>)}</div>}
      {!still && !writes && <span className="row-acts"><button type="button" aria-label={`Change “${first}”`} title="Change the words" onClick={() => onWrite(true)}><Icon name="rename" /></button><button type="button" aria-label={`Remove “${first}”`} title="Remove" onClick={onDrop}><Icon name="close" /></button></span>}
    </Reorder.Item>
  )
}
