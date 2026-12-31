import { useRef, useState, type ReactNode } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { client } from '../lib/client.ts'
import { attempt, notify } from '../lib/store.ts'
import { Button } from './basics.tsx'
import { PARTS } from './Markdown.tsx'

export interface Brought { name: string; text: string }
const LARGEST = 1_000_000
/** Reads the first Markdown or text file of a drop or a choice. */
export async function readPlanFile(files: Iterable<File> | null | undefined): Promise<Brought | null> {
  const f = [...(files ?? [])].find((x) => /\.(md|markdown|txt)$/i.test(x.name))
  if (!f) { notify('Only a Markdown or text file can be a plan.'); return null }
  if (f.size > LARGEST) { notify('This file is too large for a plan.'); return null }
  return { name: f.name.replace(/\.txt$/i, '.md'), text: await f.text() }
}
const titleOf = (text: string): string => /^#{1,6}\s+(.+)$/m.exec(text)?.[1]?.slice(0, 80) ?? 'plan'

/** A plan the user brings along. It is shown first, and kept only after a click. */
export function Insert({ id, brought, onBring, onKept, onClose }: { id: string; brought: Brought | null; onBring: (b: Brought | null) => void; onKept: (path: string) => void; onClose: () => void }): ReactNode {
  const [text, setText] = useState(''), [busy, setBusy] = useState(false), file = useRef<HTMLInputElement>(null)
  const show = (t: string): void => { if (t.trim()) onBring({ name: titleOf(t), text: t }) }
  const keep = (): void => { if (!brought) return; setBusy(true); void attempt(async () => onKept((await client.ask('plan.insert', { sessionId: id, ...brought })).path)).finally(() => setBusy(false)) }
  return (
    <>
      <div className="plan-bar">
        <h3>{brought ? 'Is this your plan?' : 'Insert a plan'}</h3>
        <Button small look="quiet" disabled={busy} onClick={onClose}>Cancel</Button>
        {brought ? <Button small look="main" disabled={busy} onClick={keep}>Keep it</Button> : <><Button small onClick={() => file.current?.click()}>Choose a file</Button><Button small disabled={!text.trim()} onClick={() => show(text)}>Show it</Button></>}
      </div>
      {brought ? <div className="plan-text"><div className="prose"><ReactMarkdown remarkPlugins={[remarkGfm]} components={PARTS}>{brought.text}</ReactMarkdown></div></div>
        : <textarea className="plan-edit" aria-label="Your plan" placeholder="Paste it here, or drop a file" autoFocus spellCheck={false} value={text} onPaste={(e) => { const t = e.clipboardData.getData('text/plain'); if (!text && t.trim()) { e.preventDefault(); show(t) } }} onChange={(e) => setText(e.target.value)} />}
      <input ref={file} type="file" accept=".md,.markdown,.txt" hidden onChange={(e) => { void readPlanFile(e.target.files).then((b) => { if (b) onBring(b) }); e.target.value = '' }} />
    </>
  )
}
