import { useEffect, useState, type ReactNode } from 'react'
import type { LeftCopy } from '@app/shared'
import { client } from '../lib/client.ts'
import { atDesk } from '../lib/side.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Sure } from '../ui/basics.tsx'
import './tries.css'

const holds = (c: LeftCopy): string => { const all = [c.files ? `${c.files} ${c.files === 1 ? 'file' : 'files'} that ${c.files === 1 ? 'is' : 'are'} new or different` : '', c.commits ? `${c.commits} ${c.commits === 1 ? 'commit' : 'commits'}` : ''].filter(Boolean); return all.length ? `It holds ${all.join(' and ')}.` : 'Nothing in it is different from the project.' }
/** Copies of this project that no chat knows any more. Nothing when there are none. Only a click takes one away. */
export function LeftCopies({ sessionId }: { sessionId: string }): ReactNode {
  const [all, setAll] = useState<LeftCopy[]>([]), [turn, setTurn] = useState(0), [busy, setBusy] = useState(false), connected = useApp((s) => s.connected), desk = atDesk()
  useEffect(() => {
    setAll([])
    if (!connected || !desk) return
    let on = true
    client.ask('copy.left', { sessionId }).then((l) => { if (on) setAll(l) }, () => {})
    return () => { on = false }
  }, [sessionId, connected, desk, turn])
  if (!all.length) return null
  const clear = (c: LeftCopy): void => { setBusy(true); void attempt(() => client.ask('copy.clear', { sessionId, folder: c.folder, sure: { files: c.files, commits: c.commits } })).finally(() => { setBusy(false); setTurn((n) => n + 1) }) }
  return (
    <div className="tries">
      {all.map((c) => (
        <section key={c.folder} aria-label={c.folder}>
          <h4 title={c.folder}>{c.folder.split(/[\\/]/).at(-1)}</h4>
          <p>{c.cut ? 'The app ended while it made this copy.' : 'A copy of this project that no chat uses any more.'} {c.broken ? `Only a part of it is still there, so the app doesn’t touch it. You can delete the folder ${c.folder} yourself.` : holds(c)}</p>
          {!c.broken && <div className="tries-foot"><Sure link label="Take it away" yes="Delete the copy" say={c.files || c.commits ? 'What is in it is lost.' : 'The folder and its branch are deleted.'} disabled={busy} onYes={() => clear(c)} /></div>}
        </section>
      ))}
    </div>
  )
}
