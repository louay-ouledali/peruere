import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { aboutConflict, type ConflictDeed, type ConflictFile, type ConflictPlace, type Conflicts as All } from '@app/shared'
import { client } from '../lib/client.ts'
import { languageOf } from '../lib/paint.ts'
import { putToChat } from '../lib/put.ts'
import { atDesk, openFile } from '../lib/side.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Button, Sure } from '../ui/basics.tsx'
import { Painted } from '../ui/Painted.tsx'
import './changes.css'
import './conflicts.css'

/** What stopped in the project of this chat. undefined: not known yet, null: nothing. */
export function useConflicts(sessionId: string | null | undefined): All | null | undefined {
  const [got, setGot] = useState<{ id: string; all: All | null } | null>(null), connected = useApp((s) => s.connected), turn = useRef(0)
  useEffect(() => {
    if (!sessionId || !connected) return
    const ask = (): void => { const mine = ++turn.current; client.ask('project.conflicts', { sessionId }).then((all) => { if (mine === turn.current) setGot({ id: sessionId, all }) }, () => { if (mine === turn.current) setGot((g) => (g?.id === sessionId ? g : { id: sessionId, all: null })) }) }
    ask()
    const off = client.on('project.changed', (p) => { if (p.sessionId === sessionId) ask() })
    window.addEventListener('focus', ask)
    return () => { turn.current++; off(); window.removeEventListener('focus', ask) }
  }, [sessionId, connected])
  return got && got.id === sessionId ? got.all : undefined
}

const NAME = { merge: 'merge', rebase: 'rebase', 'cherry-pick': 'copied commit', revert: 'commit that was being taken back' }, WHY = { binary: 'It isn’t text, so one of both stays whole.', large: 'It is too large to show, so one of both stays whole.', closed: 'It may hold passwords or keys, so it isn’t shown.', other: 'It is a link or another project. Settle it in the terminal.' }
/** Files with two versions, place by place, and the way on. Without a frame or a heading of its own. Shows nothing when nothing stopped. */
export function Conflicts({ sessionId }: { sessionId: string }): ReactNode {
  const all = useConflicts(sessionId), [busy, setBusy] = useState(false)
  const run = useCallback((work: () => Promise<unknown>): void => { setBusy(true); void attempt(work).finally(() => setBusy(false)) }, [])
  if (!all) return null
  const { files, kind } = all, name = kind ? NAME[kind] : ''
  return (
    <div className="conflicts">
      <p className="changes-from">{files.length ? `${files.length === 1 ? 'One file has' : `${files.length} files have`} two versions${all.other ? `. The other one comes from ${all.other}` : ''}.` : kind && !all.waits ? `All is settled. The ${name} can go on.` : ''}</p>
      {files.map((f) => <Clash key={f.path} f={f} sessionId={sessionId} busy={busy} run={run} />)}
      {all.settled.map((p) => <div key={p} className="changed-row conflict-settled"><span><b>{p.split('/').at(-1)}</b><small>settled</small></span><Sure link disabled={busy} label="Begin anew" say="What you chose in this file is lost." yes="Bring both versions back" onYes={() => run(() => client.ask('project.unsettle', { sessionId, path: p }))} /></div>)}
      {all.waits && <p className="soft">{all.waits}</p>}
      {kind && <div className="conflict-ways">
        <Button small look="main" disabled={busy || files.length > 0 || !!all.waits} onClick={() => run(() => client.ask('project.finish', { sessionId, do: 'go on' }))}>Finish the {kind}</Button>
        <Sure quiet disabled={busy} label="Give it up" say="The project goes back to how it was before. What you settled here is lost." yes={`Give up the ${kind}`} keep="Go on with it" onYes={() => run(() => client.ask('project.finish', { sessionId, do: 'give up' }))} />
      </div>}
    </div>
  )
}

function Clash({ f, sessionId, busy, run }: { f: ConflictFile; sessionId: string; busy: boolean; run: (work: () => Promise<unknown>) => void }): ReactNode {
  const cut = f.path.lastIndexOf('/') + 1, act = (deed: ConflictDeed, place?: string): void => run(() => client.ask('project.settle', { sessionId, path: f.path, mark: f.mark, do: deed, ...(place ? { place } : {}) })), whole = !f.places.length && f.only !== 'other'
  return (
    <section className="conflict-file">
      <p className="conflict-name" title={f.path}><b>{f.path.slice(cut)}</b>{cut > 0 && <small>{f.path.slice(0, cut - 1)}</small>}</p>
      {f.places.map((p) => <Place key={p.id} p={p} path={f.path} sessionId={sessionId} busy={busy} act={act} />)}
      {f.broken && <p className="soft">Some marks in this file can’t be read. Look at it, or ask the AI to put it in order.</p>}
      {whole && <>
        <p className="soft">{f.gone === 'both' ? 'Both sides took this file away.' : f.gone ? `${f.gone === 'mine' ? 'You' : 'The other side'} took this file away, and ${f.gone === 'mine' ? 'the other side' : 'you'} changed it.` : f.only ? WHY[f.only as keyof typeof WHY] : 'No place with two versions is left in it.'}</p>
        <div className="changed-foot">
          {f.gone === 'both' ? <Button small disabled={busy} onClick={() => act('mine')}>Take it away</Button> : <>
            {!f.gone && !f.only && !f.broken && <Button small disabled={busy} onClick={() => act('done')}>It’s right as it is</Button>}
            <Button small disabled={busy} onClick={() => act('mine')}>{f.gone === 'mine' ? 'Take it away' : f.gone ? 'Keep mine' : 'Take all of mine'}</Button>
            <Button small disabled={busy} onClick={() => act('theirs')}>{f.gone === 'theirs' ? 'Take it away' : f.gone ? 'Keep the other one' : 'Take all of the other one'}</Button>
          </>}
        </div>
      </>}
      {!f.only && f.gone !== 'both' && atDesk() && <Button small look="quiet" onClick={() => openFile(sessionId, { path: f.path, ...(f.places[0] ? { from: f.places[0].from, to: f.places[0].to } : {}) })}>Open the file</Button>}
    </section>
  )
}
function Place({ p, path, sessionId, busy, act }: { p: ConflictPlace; path: string; sessionId: string; busy: boolean; act: (deed: ConflictDeed, place: string) => void }): ReactNode {
  const [was, setWas] = useState(false)
  return (
    <div className="conflict-place" role="group" aria-label={`Line ${p.from}`}>
      <Side name="Mine" text={p.mine} path={path} /><Side name="The other one" text={p.theirs} path={path} />
      {was && p.was !== undefined && <Side name="Before both" text={p.was} path={path} />}
      <div className="changed-foot">
        <Button small disabled={busy} onClick={() => act('mine', p.id)}>Take mine</Button><Button small disabled={busy} onClick={() => act('theirs', p.id)}>Take the other one</Button><Button small disabled={busy} onClick={() => act('both', p.id)}>Keep both</Button>
        <Button small look="quiet" onClick={() => putToChat(sessionId, aboutConflict(path, p))}>Ask the AI</Button>
        {p.was !== undefined && <Button small look="quiet" aria-expanded={was} onClick={() => setWas(!was)}>{was ? 'Hide how it was' : 'How it was'}</Button>}
      </div>
    </div>
  )
}
const MOST = 300
function Side({ name, text, path }: { name: string; text: string; path: string }): ReactNode {
  const lines = text ? text.replace(/\r?\n$/, '').split(/\r?\n/) : []
  return <div className="conflict-side"><p>{name}</p>{lines.length ? <div className="diff" tabIndex={0} role="group" aria-label={name}><div>{lines.slice(0, MOST).map((l, i) => <code key={i}><Painted text={l || ' '} of={languageOf(path)} /></code>)}{lines.length > MOST && <p>{lines.length - MOST} more lines</p>}</div></div> : <p className="soft">Nothing stands here.</p>}</div>
}
