import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { create } from 'zustand'
import { answerText, type AskAnswer, type AskItem, type Session, type ToolCall } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import { Icon, IconButton } from '../ui/Icons.tsx'
import './askme.css'

const itemsOf = (call: ToolCall): AskItem[] => (call.input as { questions?: AskItem[] } | null)?.questions ?? []
const NOTHING: AskAnswer = { picks: [] }
/** How far the user is with the questions of each call. The message box writes into it too: own words are written where all words are written. */
const useAt = create<Record<string, { at: number; said: AskAnswer[] }>>(() => ({}))
const now = (call: ToolCall): { at: number; said: AskAnswer[] } => useAt.getState()[call.id] ?? { at: 0, said: itemsOf(call).map(() => NOTHING) }
const send = (session: Session, call: ToolCall, answers: AskAnswer[] | null): Promise<unknown> => client.ask('chat.choose', { sessionId: session.id, callId: call.id, answers })
/** Answers the question that is open now. After the last one everything goes to the AI. */
async function say(session: Session, call: ToolCall, a: AskAnswer): Promise<void> {
  const { at, said } = now(call), all = said.map((x, n) => (n === at ? a : x)), last = at >= said.length - 1
  useAt.setState({ [call.id]: { at: last ? at : at + 1, said: all } })
  if (last) await send(session, call, all.some((x) => x.picks.length || x.words) ? all : null)
}
/** What stands in the message box as an answer. What was chosen already stays chosen. */
export const sayOwn = (session: Session, call: ToolCall, words: string): Promise<void> => { const { at, said } = now(call); return say(session, call, { picks: said[at]?.picks ?? [], words }) }

/** The AI asks, with answers to choose from. One question at a time. */
export function AskMe({ session, call, far }: { session: Session; call: ToolCall; far?: boolean }): ReactNode {
  const all = itemsOf(call), kept = useAt((s) => s[call.id]), at = kept?.at ?? 0, a = kept?.said[at] ?? NOTHING, q = all[at], [sent, setSent] = useState(false), last = at === all.length - 1
  const run = (x: AskAnswer): void => { if (last) setSent(true); void attempt(() => say(session, call, x).catch((e: unknown) => { setSent(false); throw e })) }
  const keep = (x: AskAnswer, to = at): void => { const n = now(call); useAt.setState({ [call.id]: { at: to, said: n.said.map((o, i) => (i === at ? x : o)) } }) }
  const pick = (n: number): void => {
    if (sent || !q) return
    const had = now(call).said[at]?.picks ?? []
    if (q.several) keep({ picks: had.includes(n) ? had.filter((x) => x !== n) : [...had, n].sort((x, y) => x - y) })
    // One press is the whole answer. A short look at what was pressed, then the next one.
    else { keep({ picks: [n] }); setTimeout(() => run({ picks: [n] }), 160) }
  }
  // At the desk the numbers work at once. While somebody writes, a number is a number.
  const press = useRef(pick); press.current = pick
  useEffect(() => {
    if (far) return
    const key = (e: globalThis.KeyboardEvent): void => {
      const on = document.activeElement as HTMLElement | null, writes = !!on && (on.isContentEditable || (/^(INPUT|TEXTAREA|SELECT)$/.test(on.tagName) && !!(on as HTMLInputElement).value)), n = Number(e.key) - 1
      if (writes || e.ctrlKey || e.metaKey || e.altKey || !(n >= 0 && n < (q?.options.length ?? 0))) return
      e.preventDefault(); press.current(n)
    }
    window.addEventListener('keydown', key, true)
    return () => window.removeEventListener('keydown', key, true)
  }, [far, q])
  if (!q) return null
  return (
    <motion.section className="ask ask-me" aria-label="A question for you" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.18 }}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={at} className="ask-one" initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -10 }} transition={{ duration: 0.13 }}>
          <header><h2 dir="auto">{q.question}</h2>{all.length > 1 && <span aria-label={`Question ${at + 1} of ${all.length}`}>{at > 0 && <IconButton icon="back" look="small" tip="The question before" onClick={() => keep(a, at - 1)} />}{at + 1} of {all.length}</span>}</header>
          <div className="ask-options" role={q.several ? 'group' : 'radiogroup'} aria-label={q.question}>
            {q.options.map((o, n) => { const on = a.picks.includes(n); return (
              <button key={n} type="button" role={q.several ? 'checkbox' : 'radio'} aria-checked={on} disabled={sent} onClick={() => pick(n)}>
                <i aria-hidden="true">{on ? <Icon name="done" /> : far ? '' : n + 1}</i><span dir="auto"><b>{o.label}</b>{o.says && <small>{o.says}</small>}</span>
              </button>) })}
          </div>
          <footer>
            <p className="soft">{q.several ? 'Choose as many as you like, or write your own answer below.' : 'Or write your own answer below.'}</p>
            <Button look="quiet" disabled={sent} title="It takes what it thinks is best, and tells you" onClick={() => run(NOTHING)}>You decide</Button>
            {q.several && <Button look="main" disabled={sent || !a.picks.length} onClick={() => run(a)}>{last ? 'Answer' : 'Next'}</Button>}
          </footer>
        </motion.div>
      </AnimatePresence>
    </motion.section>
  )
}

/** What was asked and answered stays in the chat, short. While it is open, the card asks. */
export function AskedLines({ call }: { call: ToolCall }): ReactNode {
  if (call.state === 'asking' || call.state === 'waiting') return null
  return <div className="asked-lines">{itemsOf(call).map((q, n) => <p key={n} dir="auto"><span>{q.question}</span><b>{call.state === 'done' || call.state === 'running' ? answerText(q, call.answers?.[n]) ?? 'Left to the AI' : 'Not answered'}</b></p>)}</div>
}
