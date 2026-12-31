import { useState, type ReactNode } from 'react'
import { PROMPT_LIMITS, type Prompt } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import { usePrompts } from './Suggest.tsx'
import './suggest.css'

/** The prompts behind "/": changing them, and adding one. Without a frame or a heading of its own. */
export function PromptList(): ReactNode {
  const all = usePrompts(), [open, setOpen] = useState<string | null>(null)
  return (
    <div className="prompts">
      {all.map((p) => (open === p.id ? <Edit key={p.id} p={p} onClose={() => setOpen(null)} /> : <button key={p.id} type="button" onClick={() => setOpen(p.id)}><b>{p.name}</b><small>{p.text.replace(/\{\{(.*?)\}\}/g, '$1')}</small></button>))}
      {open === 'new' ? <Edit p={null} onClose={() => setOpen(null)} /> : <button type="button" className="new" onClick={() => setOpen('new')}><b>Add one</b><small>Words of your own.</small></button>}
    </div>
  )
}
function Edit({ p, onClose }: { p: Prompt | null; onClose: () => void }): ReactNode {
  const [name, setName] = useState(p?.name ?? ''), [text, setText] = useState(p?.text ?? ''), [busy, setBusy] = useState(false)
  const act = (work: () => Promise<unknown>): void => { setBusy(true); void attempt(async () => { await work(); onClose() }).finally(() => setBusy(false)) }
  return (
    <form onSubmit={(e) => { e.preventDefault(); act(() => client.ask('prompts.save', { ...(p ? { id: p.id } : {}), name: name.trim(), text: text.trim() })) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }}>
      <input className="field" autoFocus aria-label="Name" placeholder="Name" maxLength={PROMPT_LIMITS.name} value={name} onChange={(e) => setName(e.target.value)} />
      <textarea className="field" aria-label="Words" maxLength={PROMPT_LIMITS.text} value={text} onChange={(e) => setText(e.target.value)} />
      <p>{'Two braces make a blank to fill in, such as {{the text}}.'}</p>
      <div className="prompts-foot"><Button type="submit" look="main" small disabled={busy || !name.trim() || !text.trim()}>Keep it</Button><Button small look="quiet" onClick={onClose}>Cancel</Button>{p && p.from !== 'app' && <Button small look="quiet" disabled={busy} onClick={() => act(() => client.ask('prompts.remove', { id: p.id }))}>{p.from === 'changed' ? 'As it came' : 'Remove'}</Button>}</div>
    </form>
  )
}
