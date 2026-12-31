import { useEffect, useRef, useState, type ReactNode } from 'react'
import { BRAND, NOT_IN_IT, WHOLE_NAMES, type FoundWhole, type WholePart } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, notify } from '../lib/store.ts'
import { Button, Row } from '../ui/basics.tsx'
import './marks.css'

const size = (bytes: number): string => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1e3))} kB` : `${Math.round(bytes / 1e6)} MB`), day = (at: string): string => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })

/** Everything of the user into one file. Only at the computer. */
export function EverythingOut(): ReactNode {
  const [files, setFiles] = useState(true), [busy, setBusy] = useState(false)
  const save = (): void => { setBusy(true); void attempt(async () => {
    const path = await window.bridge.saveAs(`${BRAND.name} everything.zip`)
    if (!path) return
    const r = await client.ask('whole.write', { path, files })
    notify(`Saved, ${size(r.bytes)}.${r.left ? ` ${r.left === 1 ? 'One file' : `${r.left} files`} had no room or ${r.left === 1 ? 'is' : 'are'} no longer there.` : ''}${r.short ? ` ${r.short === 1 ? 'One chat was' : `${r.short} chats were`} too long, so only the newest messages are in it.` : ''}`)
  }).finally(() => setBusy(false)) }
  return (
    <Row title="Everything" text="Chats, memory, bots, prompts, collections, notes and looks in one file. It is not locked: whoever has it can read it." more={NOT_IN_IT} below={
      <label className="whole-line"><input type="checkbox" checked={files} disabled={busy} onChange={(e) => setFiles(e.target.checked)} /><span>With the files from chats and collections</span></label>
    }><Button small disabled={busy} onClick={save}>{busy ? 'Saving' : 'Save'}</Button></Row>
  )
}
/** And back again. The user sees what is in it and chooses. What is here already stays as it is. */
export function EverythingIn(): ReactNode {
  const [found, setFound] = useState<FoundWhole | null>(null), [on, setOn] = useState<ReadonlySet<WholePart>>(new Set()), [busy, setBusy] = useState(false), held = useRef<string | null>(null)
  const act = (work: () => Promise<void>): void => { setBusy(true); void attempt(work).finally(() => setBusy(false)) }
  const drop = (): void => { const token = held.current; held.current = null; setFound(null); if (token) void client.ask('whole.drop', { token }).catch(() => {}) }
  // Left without a choice, the file doesn't stay in memory.
  useEffect(() => () => { if (held.current) void client.ask('whole.drop', { token: held.current }).catch(() => {}) }, [])
  const pick = (): void => act(async () => {
    const path = await window.bridge.pick('whole')
    if (!path) return
    const f = await client.ask('whole.read', { path })
    // What replaces something is off until the user wants it.
    held.current = f.token; setFound(f); setOn(new Set(f.parts.filter((p) => p.fresh && p.part !== 'settings').map((p) => p.part)))
  })
  const row = (below?: ReactNode): ReactNode => <Row title="Everything" text={`A file that ${BRAND.name} saved. You choose what comes in, and what is here stays as it is.`} {...(below ? { below } : {})}>{!below && <Button small disabled={busy} onClick={pick}>{busy ? 'Reading' : 'Choose a file'}</Button>}</Row>
  if (!found) return row()
  const fresh = found.parts.filter((p) => p.fresh), flip = (part: WholePart): void => setOn((was) => { const next = new Set(was); if (!next.delete(part)) next.add(part); return next })
  const take = (): void => act(async () => {
    const token = found.token; held.current = null
    try { const { left } = await client.ask('whole.take', { token, parts: [...on] }); notify(`It is here now.${left ? ` ${left === 1 ? 'One thing' : `${left} things`} could not come along.` : ''}`) } finally { setFound(null) }
  })
  return row(
    <div className="chats-in">
      <p>Saved on {day(found.at)}.{found.left ? ` ${found.left === 1 ? 'One thing' : `${found.left} things`} in it could not be read.` : ''} {fresh.length ? 'Bots and what they do come in turned off.' : 'Everything in it is here already.'}</p>
      {fresh.length > 0 && <div className="chats-in-list">{found.parts.map((p) => <label key={p.part}><input type="checkbox" checked={on.has(p.part)} disabled={busy || !p.fresh} onChange={() => flip(p.part)} /><span>{WHOLE_NAMES[p.part]}</span><em>{p.part === 'settings' ? 'replaces how it looks and sounds here' : p.fresh === p.all ? p.all : p.fresh ? `${p.fresh} of ${p.all} are new` : 'all here already'}</em></label>)}</div>}
      {on.has('memory') && found.facts.length > 0 && <details><summary>Read what comes into the memory</summary><ul className="whole-facts">{found.facts.map((f, i) => <li key={i}>{f}</li>)}</ul></details>}
      <div className="chats-in-foot">
        {fresh.length > 0 && <Button small look="main" disabled={busy || !on.size} onClick={take}>{busy ? 'Bringing it in' : 'Bring it in'}</Button>}
        <button type="button" className="link" disabled={busy} onClick={drop}>{fresh.length ? 'Cancel' : 'Close'}</button>
      </div>
    </div>
  )
}
