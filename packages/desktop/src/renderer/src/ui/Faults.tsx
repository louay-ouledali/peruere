import { useMemo, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import type { Message, Session } from '@app/shared'
import { putToChat } from '../lib/put.ts'
import { LOOK, mendWords, placeOf, readFaults, type Fault } from '../lib/faults.ts'
import { openFile } from '../lib/side.ts'
import { Button } from './basics.tsx'
import { Markdown } from './Markdown.tsx'

/** The answer of the last look at the changes, when it named faults. */
export function lookOf(messages: Message[]): { id: string; faults: Fault[] } | null {
  const m = messages.findLast((x) => x.task?.title === LOOK && x.state === 'done'), faults = m ? readFaults(m.text) : []
  return m && faults.length ? { id: m.id, faults } : null
}
const KEY = 'faults-done', MOST = 400
const kept = (): string[] => { try { const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [] } catch { return [] } }
/** One list for the side and the middle, so a part that is carried over knows the same. */
const useGone = create<{ all: string[] }>(() => ({ all: kept() }))
/** Which ones the user is through with: mended, or none at all. Kept on this computer, by the answer and its place in it. */
export function useFaultsLeft(look: ReturnType<typeof lookOf>): { left: { fault: Fault; i: number }[]; done: (all: number[]) => void } {
  const gone = useGone((s) => s.all)
  return { left: look?.faults.flatMap((fault, i) => (gone.includes(`${look.id} ${i}`) ? [] : [{ fault, i }])) ?? [], done: (all) => { const now = [...kept(), ...all.map((i) => `${look!.id} ${i}`)].slice(-MOST); localStorage.setItem(KEY, JSON.stringify(now)); useGone.setState({ all: now }) } }
}

/** Right below the answer that names them, so nobody has to look for the list first. */
export function MendHere({ session, m, put = putToChat }: { session: Session; m: Message; /** Writes the words into the message box. */ put?: (sessionId: string, words: string) => void }): ReactNode {
  const look = useMemo(() => lookOf([m]), [m]), { left, done } = useFaultsLeft(look)
  if (!left.length || session.kind !== 'work') return null
  return <p className="mend-here"><Button small onClick={() => { put(session.id, mendWords(left.map((x) => x.fault))); done(left.map((x) => x.i)) }}>{left.length === 1 ? 'Mend it' : left.length === look!.faults.length ? `Mend all ${left.length}` : `Mend the other ${left.length}`}</Button></p>
}

/** What the look at the changes found, the worst first. A click shows why. */
export function Faults({ session, left, done }: { session: Session } & ReturnType<typeof useFaultsLeft>): ReactNode {
  // A single one is read at once.
  const [open, setOpen] = useState<number | null>(left.length === 1 ? left[0]!.i : null)
  return (
    <div className="faults">
      {left.map(({ fault: f, i }) => (
        <div key={i}>
          <button type="button" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}><b>{f.name}</b><span>{placeOf(f)}</span></button>
          {open === i && <>
            {f.text && <div className="prose"><Markdown text={f.text} /></div>}
            <p><Button small onClick={() => { putToChat(session.id, mendWords([f])); done([i]) }}>Mend it</Button><Button small onClick={() => openFile(session.id, { path: f.file, ...(f.line ? { from: f.line } : {}) })}>Show the place</Button><Button small look="quiet" onClick={() => done([i])}>Not a fault</Button></p>
          </>}
        </div>
      ))}
    </div>
  )
}
