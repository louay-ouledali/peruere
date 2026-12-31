import type { ReactNode } from 'react'
import type { SessionKind, ToolCall } from '@app/shared'
import { KIND } from '../lib/kinds.ts'
import { attempt, useApp, ways } from '../lib/store.ts'

/** A chat that another one leads to. One that is gone keeps its name, but nothing opens. */
export function Link({ to, children }: { to: { id: string; title: string }; children: ReactNode }): ReactNode {
  const there = useApp((s) => s.sessions.some((x) => x.id === to.id))
  return there ? <button type="button" className="link" onClick={() => void attempt(() => ways.open(to.id))}>{children}</button> : null
}
/** Above a message that the AI of another chat wrote. */
export const By = ({ by }: { by: { id: string; title: string } }): ReactNode => <p className="from-plan">Written by the AI of “{by.title}” <Link to={by}>Open that chat</Link></p>
/** Below the step that began another chat. */
export const Went = ({ to }: { to: { id: string; title: string } }): ReactNode => <p className="went"><Link to={to}>Open “{to.title}”</Link></p>

/** What the other chat would get. The user reads the whole task before saying yes. */
export function NewChatCard({ call }: { call: ToolCall }): ReactNode {
  const c = call.input as { title?: string; task?: string; kind?: SessionKind; folder?: string | null; modelName?: string } | null
  return (
    <dl className="new-chat">
      <dt>Name</dt><dd>{c?.title}</dd>
      <dt>Type</dt><dd>{KIND[c?.kind ?? 'chat'].name}{c?.folder ? <> in <span className="path">{c.folder}</span></> : c?.kind === 'work' && ', with pages and programs on this computer'}</dd>
      <dt>Model</dt><dd>{c?.modelName}</dd>
      <dt>Task</dt><dd className="task" tabIndex={0}>{c?.task}</dd>
    </dl>
  )
}
