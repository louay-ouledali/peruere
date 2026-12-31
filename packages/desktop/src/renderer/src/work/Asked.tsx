import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { create } from 'zustand'
import type { AskedCheck, ChatFile, FollowPoint, Message, Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { useDraftsOf } from '../lib/files.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import { Icon } from '../ui/Icons.tsx'
import { LookAtChanges } from '../ui/Project.tsx'
import { Ring } from '../ui/Ring.tsx'
import { RunOpen, useProven } from './Proven.tsx'
import './follow.css'
import './asked.css'

/** What was held against the order, by chat. Asked for once per chat, then the service says what it finds. */
const useAll = create<Record<string, AskedCheck[]>>(() => ({}))
const put = (c: AskedCheck): void => useAll.setState((all) => (all[c.sessionId] ? { [c.sessionId]: [...all[c.sessionId]!.filter((x) => x.id !== c.id && (x.messageId ?? '') !== (c.messageId ?? '')), ...(c.gone ? [] : [c])] } : {}))
const NONE: AskedCheck[] = []
let listens = false
export function useChecks(sessionId: string | null | undefined): AskedCheck[] {
  const connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!connected) { useAll.setState({}, true); return }
    if (!listens) { listens = true; client.on('asked', put) }
    if (sessionId && !useAll.getState()[sessionId]) void client.ask('asked.list', { sessionId }).then((x) => useAll.setState({ [sessionId]: x }), () => {})
  }, [sessionId, connected])
  return useAll((s) => (sessionId && s[sessionId]) || NONE)
}
const start = async (i: { sessionId: string; messageId?: string; files?: string[]; text?: string }): Promise<void> => { const c = await client.ask('asked.check', i); useAll.setState((all) => ({ [c.sessionId]: all[c.sessionId] ?? [] })); put(c) }

const SAYS: Record<FollowPoint['state'], string> = { missing: 'Missing', unsure: 'Look at it yourself', open: 'Comes next', there: 'There', done: 'Done' }
const RANK: FollowPoint['state'][] = ['missing', 'unsure', 'open', 'there', 'done']
/** The result in one sentence. */
function askedWords(c: AskedCheck): string {
  const n = c.points.length, of = (s: FollowPoint['state']): number => c.points.filter((p) => p.state === s).length, missing = of('missing'), unsure = of('unsure'), left = of('open')
  if (c.looking) return n ? `Comparing with what was asked, ${n - left} of ${n}` : 'Reading what was asked'
  if (!n || (c.problem && left === n)) return c.problem ?? 'Nothing to check was found in what was asked.'
  if (missing) return missing === n ? (n === 1 ? 'What was asked is missing' : `All ${n} things asked for are missing`) : `${missing} of ${n} things asked for ${missing === 1 ? 'is' : 'are'} missing`
  return unsure ? `Nothing is missing for certain, but look at ${unsure === 1 ? 'one point' : `${unsure} points`} yourself` : n === 1 ? 'What was asked is there' : `All ${n} things asked for are there`
}
function CheckView({ c, onAgain }: { c: AskedCheck; onAgain?: () => void }): ReactNode {
  const [open, setOpen] = useState<string | null>(null), [chosen, setWhole] = useState<boolean | null>(null), whole = chosen ?? !c.itself, [sent, setSent] = useState(false), free = useApp((s) => s.sessions.find((x) => x.id === c.sessionId)?.state === 'idle')
  // What the app looked at by itself is one line, and below it only what is missing.
  const points = !whole ? (c.looking ? [] : c.points.filter((p) => p.state === 'missing')) : c.looking ? c.points : [...c.points].sort((a, b) => RANK.indexOf(a.state) - RANK.indexOf(b.state)), lacks = c.points.filter((p) => p.state === 'missing')
  const goOn = (): void => { setSent(true); void attempt(() => client.ask('chat.send', { sessionId: c.sessionId, text: `This is still missing:\n${lacks.map((p) => `- ${p.text}`).join('\n')}\n\nPlease add it.` })).then(() => setSent(false)) }
  return (
    <section className={`asked-check ${c.itself ? 'itself' : ''}`} aria-label="Held against what was asked" aria-live="polite">
      <header>{c.looking && <Ring size={22} />}{c.itself && !c.looking ? <button type="button" className={`asked-line ${lacks.length ? 'lacks' : ''}`} aria-expanded={whole} onClick={() => setWhole(!whole)}><span>{askedWords(c)}</span><Icon name={whole ? 'up' : 'down'} /></button> : <b>{askedWords(c)}</b>}{c.looking && <button type="button" className="link" onClick={() => void attempt(() => client.ask('asked.stop', { id: c.id }))}>Stop</button>}</header>
      {c.problem && c.points.some((p) => p.state !== 'open') && <p className="soft">{c.problem}</p>}
      {points.length > 0 && <ul className="follow-points">{points.map((p) => (
        <li key={p.id} className={`follow-point ${p.state}`}>
          <button type="button" className="point-head" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}><i aria-hidden="true">{p.state === 'there' || p.state === 'done' ? <Icon name="done" /> : p.state === 'unsure' ? '?' : ''}</i><span><b dir="auto">{p.text}</b><small>{SAYS[p.state]}{p.where ? `, ${p.where}` : ''}</small></span><Icon name={open === p.id ? 'up' : 'down'} /></button>
          <AnimatePresence initial={false}>{open === p.id && <motion.div className="point-more" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }}>
            {p.quote && <p><small>Asked</small>{p.quote}</p>}
            {p.found ? <p><small>Found</small>{p.found}</p> : p.state !== 'open' && <p><small>Found</small>Nothing that says so.</p>}
          </motion.div>}</AnimatePresence>
        </li>
      ))}</ul>}
      {!c.looking && (whole || lacks.length > 0) && <p className="asked-acts">{lacks.length > 0 && <Button small look="main" disabled={!free || sent} onClick={goOn}>{lacks.length === 1 ? 'Add it' : 'Add what is missing'}</Button>}{onAgain && whole && <Button small look="quiet" disabled={!free} onClick={onAgain}>Check again</Button>}</p>}
    </section>
  )
}

/** Under an answer that changed files: every way to check it, in one row, and whether it holds everything that was asked for. `faults`: only the computer can look for them. */
export function AskedOf({ session, m, last, faults }: { session: Session; m: Message; last: boolean; faults?: boolean }): ReactNode {
  const rests = last && m.state !== 'streaming' && session.state === 'idle', folder = session.kind === 'work' && !!session.folder, open = useProven(folder && rests && !m.task ? session.id : null)?.open.filter((x) => x.command !== m.until?.check) ?? []
  const works = session.kind === 'work' && !!session.folder && !session.unkept, c = useChecks(works ? session.id : null).find((x) => x.messageId === m.id), [busy, setBusy] = useState(false)
  const check = (): void => { setBusy(true); void attempt(() => start({ sessionId: session.id, messageId: m.id })).then(() => setBusy(false)) }
  // What was checked stands for the files as this answer left them. While they are taken back, it would not be true.
  if (!folder || m.state === 'streaming' || m.undone?.restored.length) return null
  return (
    <>
      {rests && <p className="checks">
        <RunOpen sessionId={session.id} open={open} />
        {faults && !m.task && !!m.changes?.length && <LookAtChanges id={session.id} />}
        {works && !c && !!m.changes?.length && <Button small look="quiet" disabled={busy} onClick={check}>Check against what I asked</Button>}
      </p>}
      {works && c && <CheckView c={c} {...(last ? { onAgain: check } : {})} />}
    </>
  )
}
/** What was checked by hand in this chat: files against a mail, a task or a contract. */
export function AskedHere({ sessionId }: { sessionId: string }): ReactNode {
  const c = useChecks(sessionId).find((x) => !x.messageId)
  return c ? <article className="answer asked-here"><CheckView c={c} /></article> : null
}

/** Files on one side, on the other what somebody asked for. */
export function CheckStart({ session, onDone }: { session: Session; onDone: () => void }): ReactNode {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), drafts = useDraftsOf(session.id), messages = useApp((s) => s.messages[session.id])
  const files = [...new Map([...drafts.flatMap((d) => (d.file ? [d.file] : [])), ...[...(messages ?? [])].reverse().flatMap((m) => m.files ?? [])].filter((f) => f.kind !== 'picture').map((f): [string, ChatFile] => [f.id, f])).values()].slice(0, 12)
  const [off, setOff] = useState<string[]>([]), [paths, setPaths] = useState<string[]>([]), chosen = files.filter((f) => !off.includes(f.id)), work = session.kind === 'work' && !!session.folder, some = chosen.length + paths.length > 0
  // What was attached a moment ago is what is meant. Older files of the chat are there to be chosen.
  useEffect(() => { const now = new Set(drafts.map((d) => d.file?.id)); if (now.size) setOff(files.filter((f) => !now.has(f.id)).map((f) => f.id)); else setOff(files.slice(1).map((f) => f.id)) }, [])
  const pick = async (): Promise<void> => { const p = await window.bridge.pick('document'); if (p) setPaths((x) => [...new Set([...x, p])]) }
  const go = (): void => { setBusy(true); void attempt(async () => { await start({ sessionId: session.id, ...(some ? { files: [...chosen.map((f) => `chat:${f.id}`), ...paths] } : {}), ...(text.trim() ? { text: text.trim() } : {}) }); onDone() }).then(() => setBusy(false)) }
  return (
    <form className="until check-start" onSubmit={(e) => { e.preventDefault(); go() }}>
      <label><span>What was asked for</span><textarea className="field" rows={5} autoFocus maxLength={60_000} placeholder="Paste the mail, the task or the contract" value={text} onChange={(e) => setText(e.target.value)} /></label>
      <fieldset><legend>Where it should be</legend>
        {files.map((f) => <label key={f.id} className="check-file"><input type="checkbox" checked={!off.includes(f.id)} onChange={(e) => setOff(e.target.checked ? off.filter((x) => x !== f.id) : [...off, f.id])} /><span>{f.name}</span></label>)}
        {paths.map((p) => <label key={p} className="check-file"><input type="checkbox" checked onChange={() => setPaths(paths.filter((x) => x !== p))} /><span title={p}>{p.split(/[\\/]/).at(-1)}</span></label>)}
        {work && !some && <p>The last changes in this folder are looked at.</p>}
        {'pick' in window.bridge && <button type="button" className="link" onClick={() => void attempt(pick)}>{files.length + paths.length ? 'Another file' : 'Choose a file'}</button>}
      </fieldset>
      <div className="until-foot"><Button type="submit" look="main" small disabled={busy || !text.trim() || (!some && !work)}>Check it</Button></div>
    </form>
  )
}
