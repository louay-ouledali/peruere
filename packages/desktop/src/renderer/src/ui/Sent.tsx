import { fenced } from '../lib/fenced.ts'
import { languageOf } from '../lib/paint.ts'
import { Painted } from './Painted.tsx'
import { memo, useMemo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Message, Session } from '@app/shared'
import { unmarked } from '../lib/written.ts'
import { changedAfter, someOf } from '../lib/back.ts'
import { client } from '../lib/client.ts'
import { useEditing } from '../lib/keys.ts'
import { attempt, go, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'
import { about, Files } from './Files.tsx'
import { IconButton } from './Icons.tsx'
import { Notes } from './Notes.tsx'
import { By } from './Other.tsx'
import { Copy, Fork, useBack } from './Under.tsx'

/** A message of the user. What can be done with it appears when the mouse is over it, and on a phone (`far`) with a tap. */
/** The words as they were written, and code in them as code. */
function Mine({ text }: { text: string }): ReactNode {
  const all = useMemo(() => fenced(text), [text])
  return all.length === 1 && !all[0]!.code ? text : all.map((p, i) => (p.code ? <pre key={i}><Painted text={p.text} of={languageOf(`x.${p.of ?? 'txt'}`)} /></pre> : <span key={i}>{p.text}</span>))
}
export const Sent = memo(function Sent({ m, session, far }: { m: Message; session: Session; far?: boolean }): ReactNode {
  const free = useApp((s) => s.connected) && session.state === 'idle', back = useBack(session, m)
  const [edit, setEdit] = useState(false), [tapped, setTapped] = useState(false), asked = useEditing((s) => s.id === m.id)
  useEffect(() => { if (asked) { setEdit(true); useEditing.setState({ id: null }) } }, [asked])
  return (
    <>
      {m.shortened && <Notes line="The model knows everything above from its notes." text={m.shortened.text} />}
      {edit && free ? <Edit session={session} m={m} far={far} onEnd={() => setEdit(false)} /> : (
        <div className={`sent ${tapped ? 'tapped' : ''}`}>
          {m.schedule && <p className="from-plan">Done by itself for <button type="button" className="link" onClick={() => go('schedules', m.schedule!.id)}>{m.schedule.title}</button></p>}
          {m.by && <By by={m.by} />}
          <Files files={m.files} far={far} />
          {m.text && <div className="mine" onClick={far ? () => { if (!getSelection()?.toString()) setTapped(!tapped) } : undefined}><Mine text={unmarked(m.text)} /></div>}
          {!back.question && (!far || tapped || !m.text) && <div className="under">
            {m.text && <Copy text={unmarked(m.text)} />}
            {free && <IconButton icon="rename" look="small" tip="Edit" tipAt="above" onClick={() => setEdit(true)} />}
            {free && <IconButton icon="back" look="small" tip="Go back to here" tipAt="above" onClick={back.start} />}
            <Fork session={session} m={m} tipAt="above to-left" />
          </div>}
          {back.question}
        </div>
      )}
    </>
  )
})

/** The message as it was, to be written anew in its place. */
function Edit({ session, m, far, onEnd }: { session: Session; m: Message; far?: boolean; onEnd: () => void }): ReactNode {
  const [text, setText] = useState(m.text), [files, setFiles] = useState(m.files ?? []), [undo, setUndo] = useState(false), [busy, setBusy] = useState(false)
  const [changed] = useState(() => changedAfter(session, m)), area = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { const a = area.current!; a.focus(); a.setSelectionRange(a.value.length, a.value.length); a.scrollIntoView({ block: 'nearest' }) }, [])
  useLayoutEffect(() => { const a = area.current!; a.style.height = '0'; a.style.height = `${Math.min(a.scrollHeight, 320)}px` }, [text])
  const can = !busy && (!!text.trim() || files.length > 0)
  const send = (): void => {
    if (!can) return
    setBusy(true)
    void attempt(() => client.ask('chat.edit', { sessionId: session.id, messageId: m.id, text: text.trim(), keep: files.map((f) => f.id), ...(undo ? { files: 'undo' as const } : {}) })).then((ok) => { if (!ok) setBusy(false) })
  }
  return (
    <form className="sent edit" onSubmit={(e) => { e.preventDefault(); send() }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onEnd() } }}>
      {files.length > 0 && <ul className="drafts" aria-label="Files of this message">{files.map((f) => <li key={f.id}><div><b title={f.name}>{f.name}</b><span>{about(f)}</span></div><button type="button" aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((x) => x !== f))}>Remove</button></li>)}</ul>}
      <textarea ref={area} rows={1} value={text} aria-label="Your message, to be changed" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (!far && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }} />
      {changed.length > 0 && <label className="tick"><input type="checkbox" checked={undo} onChange={(e) => setUndo(e.target.checked)} /><span>Put {someOf(changed)} back as {changed.length === 1 ? 'it was' : 'they were'} before this message</span></label>}
      <div className="ask-row"><Button small look="quiet" onClick={onEnd}>Cancel</Button><Button small look="main" type="submit" disabled={!can}>{busy ? 'Sending' : 'Send'}</Button></div>
    </form>
  )
}
