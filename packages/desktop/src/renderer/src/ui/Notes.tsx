import { useState, type ReactNode } from 'react'
import type { Message } from '@app/shared'
import { useApp, ways } from '../lib/store.ts'
import { Logo } from './Logo.tsx'
import { Markdown } from './Markdown.tsx'

/** What the model wrote down about an earlier part, folded away. */
export function Notes({ line, text, children }: { line: string; text: string; children?: ReactNode }): ReactNode {
  const [open, setOpen] = useState(false)
  return (
    <section className="notes" aria-label="Notes of the model">
      <div className="notes-line said"><span>{line}</span><button type="button" className="link alone" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide the notes' : 'Read the notes'}</button>{children}</div>
      {open && <Markdown text={text} />}
    </section>
  )
}

/** The first line of a chat that goes on from another one. */
export function Before({ m }: { m: Message }): ReactNode {
  const from = m.continues!, there = useApp((s) => s.sessions.some((x) => x.id === from.id))
  return <Notes line={`This goes on from “${from.title}”.`} text={m.text}>{there && <button type="button" className="link" onClick={() => void ways.open(from.id)}>Open that chat</button>}</Notes>
}

/** Everything above this line was copied from another chat. */
export function From({ from }: { from: { id: string; title: string } }): ReactNode {
  const there = useApp((s) => s.sessions.some((x) => x.id === from.id))
  return <div className="returned said"><span>Everything above comes from “{from.title}”.</span>{there && <button type="button" className="link" onClick={() => void ways.open(from.id)}>Open that chat</button>}</div>
}

/** While the model writes such notes there is no answer to look at. */
export const Noting = (): ReactNode => <div className="mark noting" role="status"><Logo size={46} loading /><span className="thinking live">Writing down what matters</span></div>
