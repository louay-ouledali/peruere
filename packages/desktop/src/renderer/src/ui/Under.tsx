import { listenTo, worthListening } from '../work/Listen.tsx'
import { useState, type ReactNode } from 'react'
import type { Message, Session } from '@app/shared'
import { changedAfter, comeBack, forkFrom, goBack, someOf } from '../lib/back.ts'
import { client } from '../lib/client.ts'
import { copyText } from '../lib/copy.ts'
import { plainName, useModels } from '../lib/models.ts'
import { attempt, useApp } from '../lib/store.ts'
import { beginTranslation } from '../lib/translate.ts'
import { readAloud, stopReading, useReading } from '../talk/read.ts'
import { useTalk } from '../talk/state.ts'
import { Button } from './basics.tsx'
import { IconButton } from './Icons.tsx'
import { More, type Extra } from './More.tsx'
import { Ring } from './Ring.tsx'
import { PAPERS, savePaper } from '../work/paper.ts'
import { unmarked } from '../lib/written.ts'

/** An answer that changed something can't be given again: that would be done twice. The service has the same rule. */
const canRepeat = (m: Message): boolean => !m.steps?.some((s) => s.calls.some((c) => (c.risk !== 'read' || c.tool.startsWith('team_')) && (c.state === 'done' || c.state === 'failed')))

/** What can be done with an answer, and a line about how it came to be. */
export function Under({ session, m, last, children }: { session: Session; m: Message; last: boolean; children?: ReactNode }): ReactNode {
  const free = useApp((s) => s.connected) && session.state === 'idle', back = useBack(session, m), models = useModels(), reads = useReading((s) => s.on === m.id)
  // In a chat with two models, the other one can have a go.
  const other = session.kind === 'chat' && session.pair && m.mix ? (m.mix.by === 'light' ? { to: 'strong' as const, id: session.modelId ?? '' } : { to: 'light' as const, id: session.pair.light }) : null
  if (m.state === 'streaming' || !(m.text || m.stats || m.state !== 'done')) return null
  return (
    <>
      <div className={`under ${last || reads ? '' : 'older'}`}>
        {m.text && <Copy text={unmarked(m.text)} />}
        {last && free && m.versions && canRepeat(m) && <Versions session={session} m={m} of={m.versions} />}
        {last && free && canRepeat(m) && !m.research && !m.task && <IconButton icon="again" look="small" tip="Answer again" tipAt="above" onClick={() => void attempt(() => client.ask('chat.again', { sessionId: session.id }))} />}
        {!last && free && <IconButton icon="back" look="small" tip="Go back to here" tipAt="above" onClick={back.start} />}
        {m.text && !session.unkept && <Aloud session={session} m={m} />}
        <Seldom session={session} m={m} />
        {children}
      </div>
      {other && last && free && canRepeat(m) && !m.research && !m.task && <p className="other"><button type="button" className="link alone" onClick={() => void attempt(() => client.ask('chat.again', { sessionId: session.id, to: other.to }))}>Ask {models.find((x) => x.id === other.id)?.name ?? plainName(other.id)} instead</button></p>}
      {back.question}
    </>
  )
}

/** What one does with an answer now and then. */
function Seldom({ session, m }: { session: Session; m: Message }): ReactNode {
  const connected = useApp((s) => s.connected), [busy, setBusy] = useState(false)
  if (!connected || session.unkept) return null
  const run = (what: Promise<unknown>): void => { setBusy(true); void what.finally(() => setBusy(false)) }
  const items: Extra[] = [{ name: 'New chat from here', act: () => run(forkFrom(session, m)) }, ...(m.text && session.state === 'idle' ? [{ name: 'Translate', act: () => beginTranslation(session.id, m.id) }] : []), ...(worthListening(m) ? [{ name: 'Listen as a talk of two', act: () => listenTo(session.id, m.id) }] : []), ...(m.text ? PAPERS.map((p) => ({ name: `Save as ${p.name}`, act: () => run(savePaper(session.id, p.as, m.id)) })) : [])]
  return busy ? <Ring size={18} /> : <More under items={items} />
}
/** The same message was answered more than once. What stands here is what counts, so another one is the one the chat goes on with. */
function Versions({ session, m, of }: { session: Session; m: Message; of: NonNullable<Message['versions']> }): ReactNode {
  const [busy, setBusy] = useState(false), n = of.ids.length
  const to = (at: number): void => { setBusy(true); void attempt(() => client.ask('chat.pick', { sessionId: session.id, messageId: m.id, was: of.ids[at]! })).finally(() => setBusy(false)) }
  return (
    <span className="versions" role="group" aria-label="Answers to this message">
      <IconButton icon="before" look="small" tip="The answer before" tipAt="above" disabled={busy || of.at === 0} onClick={() => to(of.at - 1)} />
      <span aria-live="polite">{of.at + 1} of {n}</span>
      <IconButton icon="after" look="small" tip="The next answer" tipAt="above" disabled={busy || of.at === n - 1} onClick={() => to(of.at + 1)} />
    </span>
  )
}
/** Only where the voice for the talks is there. Nobody sees a button that would first need a download. */
function Aloud({ session, m }: { session: Session; m: Message }): ReactNode {
  const ready = useTalk((s) => s.status?.voice.state === 'ready' && !s.live), connected = useApp((s) => s.connected), on = useReading((s) => s.on === m.id), wakes = useReading((s) => s.on === m.id && !s.says)
  if (!ready || !connected) return null
  return <>{on ? <IconButton icon="stop" look="small" tip="Stop reading" tipAt="above" onClick={stopReading} /> : <IconButton icon="sound" look="small" tip="Read aloud" tipAt="above" onClick={() => void readAloud(session.id, m.id)} />}{wakes && <Ring size={18} />}</>
}

export function Copy({ text }: { text: string }): ReactNode {
  const [done, setDone] = useState(false)
  return <IconButton icon={done ? 'done' : 'copy'} look="small" tip={done ? 'Copied' : 'Copy'} tipAt="above" onClick={() => void attempt(async () => { await copyText(text); setDone(true); setTimeout(() => setDone(false), 1_300) })} />
}
export function Fork({ session, m, tipAt = 'above' }: { session: Session; m: Message; tipAt?: 'above' | 'above to-left' }): ReactNode {
  const connected = useApp((s) => s.connected), [busy, setBusy] = useState(false)
  return connected && !session.unkept && <IconButton icon="fork" look="small" tip="New chat from here" tipAt={tipAt} disabled={busy} onClick={() => { setBusy(true); void forkFrom(session, m).finally(() => setBusy(false)) }} />
}

/** Going back needs no question, because it can be taken back. Only files in a folder do. */
export function useBack(session: Session, m: Message): { start: () => void; question: ReactNode } {
  const [names, setNames] = useState<string[] | null>(null), [busy, setBusy] = useState(false)
  const go = (files?: 'undo'): void => { setBusy(true); void goBack(session, m, files).finally(() => { setBusy(false); setNames(null) }) }
  return {
    start: () => { const changed = changedAfter(session, m); if (changed.length) setNames(changed); else go() },
    question: names && (
      <section className="back-ask" role="group" aria-label="Files that changed after this">
        <p>After this, the AI changed {someOf(names)}. What should happen to {names.length === 1 ? 'this file' : 'these files'}?</p>
        <div className="ask-row"><Button small look="quiet" disabled={busy} onClick={() => setNames(null)}>Cancel</Button><Button small disabled={busy} onClick={() => go()}>Leave as {names.length === 1 ? 'it is' : 'they are'}</Button><Button small look="main" disabled={busy} onClick={() => go('undo')}>Put back as before</Button></div>
      </section>
    ),
  }
}

/** At the end of a chat whose rest is out of sight. It goes with the next message. */
export function Returned({ session }: { session: Session }): ReactNode {
  const free = useApp((s) => s.connected) && session.state === 'idle'
  return session.back && free ? <div className="returned said"><span>You went back to this place.</span><button type="button" className="link" onClick={() => void comeBack(session)}>Bring the rest back</button></div> : null
}
