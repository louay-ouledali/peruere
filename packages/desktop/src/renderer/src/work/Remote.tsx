import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { CommitName, RemoteLook } from '@app/shared'
import { client } from '../lib/client.ts'
import { when } from '../lib/format.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Button, Sure } from '../ui/basics.tsx'
import './remote.css'

/** How the branch stands to the one online. undefined: not known yet, null: no Git, or nothing saved. */
export function useRemote(sessionId: string | null | undefined): { look: RemoteLook | null | undefined; again: () => void } {
  const [got, setGot] = useState<{ id: string; look: RemoteLook | null } | null>(null), connected = useApp((s) => s.connected), turn = useRef(0)
  const again = useCallback((): void => { if (!sessionId || !connected) return; const mine = ++turn.current; client.ask('project.remote', { sessionId }).then((look) => { if (mine === turn.current) setGot({ id: sessionId, look }) }, () => { if (mine === turn.current) setGot((g) => (g?.id === sessionId ? g : { id: sessionId, look: null })) }) }, [sessionId, connected])
  useEffect(() => {
    again()
    const off = client.on('project.changed', (p) => { if (p.sessionId === sessionId) again() })
    window.addEventListener('focus', again)
    return () => { turn.current++; off(); window.removeEventListener('focus', again) }
  }, [again, sessionId])
  return { look: got && got.id === sessionId ? got.look : undefined, again }
}
const many = (n: number): string => (n === 1 ? '1 commit' : `${n.toLocaleString()} commits`)
function stand(r: RemoteLook): string {
  if (!r.there) return `The branch ${r.branch} isn’t at ${r.remote} yet.`
  if (!r.ahead && !r.behind) return `${r.branch} is the same here and at ${r.remote}.`
  return `${[r.ahead ? `${many(r.ahead)} of ${r.branch} ${r.ahead === 1 ? 'is' : 'are'} only on this computer` : '', r.behind ? `${many(r.behind)} ${r.behind === 1 ? 'is' : 'are'} only at ${r.remote}` : ''].filter(Boolean).join(', and ')}.`
}

/** Looks for news, takes them in, and sends what was saved. Each only on a click. Without a frame or a heading of its own. */
export function RemoteView({ sessionId }: { sessionId: string }): ReactNode {
  const { look, again } = useRemote(sessionId), [busy, setBusy] = useState<string | null>(null), [said, setSaid] = useState('')
  useEffect(() => { setSaid('') }, [sessionId])
  if (!look) return null
  // Most projects stay on one computer, and nothing is missing there.
  if (look.problem) return null
  const run = (name: string, work: () => Promise<string>): void => { setBusy(name); setSaid(''); void attempt(async () => setSaid(await work())).finally(() => { setBusy(null); again() }) }
  const send = (anyway?: true): void => run('Sending', async () => { const { commits } = await client.ask('project.send', { sessionId, head: look.head, ...(anyway ? { anyway } : {}) }); return commits ? `${many(commits)} sent.` : 'The branch is there now.' })
  const sends = look.ahead > 0 || !look.there, label = look.ahead ? `Send ${many(look.ahead)}` : 'Send the branch'
  return (
    <div className="remote">
      <p>{stand(look)}{look.asked && <small> Last looked {when(look.asked)}.</small>}</p>
      {look.coming.length > 0 && <Names all={look.coming} count={look.behind} name="What is new there" />}
      {look.going.length > 0 && <Names all={look.going} count={look.ahead} name="What would be sent" />}
      {look.notTake && <p className="soft">{look.notTake}</p>}{look.notSend && look.notSend !== look.notTake && !look.behind && <p className="soft">{look.notSend}</p>}
      {sends && !look.notSend && look.held.length > 0 && <p className="soft">These may hold a password or a key: {look.held.join(', ')}. Once they are sent, others can read them.</p>}
      {sends && !look.notSend && <p className="soft">It goes to {look.address ?? look.remote}.{look.checks ? ' The checks of this project before sending don’t run here.' : ''}</p>}
      <div className="remote-ways">
        {look.behind > 0 && !look.notTake && <Button small look="main" disabled={!!busy} onClick={() => run('Taking in', async () => { const { commits } = await client.ask('project.take', { sessionId }); return `${many(commits)} taken in.` })}>Take in {many(look.behind)}</Button>}
        {sends && !look.notSend && (look.held.length ? <Sure disabled={!!busy} label={label} say="Send these files too?" yes="Send all of it" keep="Don’t send" onYes={() => send(true)} /> : <Button small look="main" disabled={!!busy} onClick={() => send()}>{label}</Button>)}
        <Button small look="quiet" disabled={!!busy} onClick={() => run('Looking for news', async () => { await client.ask('project.fetch', { sessionId }); return '' })}>Look for news</Button>
        <span role="status">{busy ? `${busy}. Git may ask you to sign in.` : said}</span>
      </div>
    </div>
  )
}
function Names({ all, count, name }: { all: CommitName[]; count: number; name: string }): ReactNode {
  const [open, setOpen] = useState(false)
  return <div className="remote-names"><button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}>{name}</button>{open && <ul>{all.map((c) => <li key={c.id}><b>{c.title}</b><small>{c.who}</small></li>)}{count > all.length && <li className="soft">{(count - all.length).toLocaleString()} more</li>}</ul>}</div>
}
