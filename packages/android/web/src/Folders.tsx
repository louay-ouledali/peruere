import { useEffect, useState, type ReactNode } from 'react'
import { create } from 'zustand'
import { client } from '@desk/lib/client.ts'
import { wrong } from '@desk/lib/format.ts'
import { Button } from '@desk/ui/basics.tsx'
import { Item, Sheet } from './ui.tsx'

/** Choosing a folder on the computer. The desktop asks Windows, the phone asks the computer, after one finger. */
const useAsked = create<{ done: ((path: string | null) => void) | null }>(() => ({ done: null }))
export const pickFolder = (): Promise<string | null> => new Promise((done) => { useAsked.getState().done?.(null); useAsked.setState({ done: (p) => { useAsked.setState({ done: null }); done(p) } }) })

interface Here { at: string | null; up: string | null; folders: { name: string; path: string }[] }
export function Folders(): ReactNode {
  const done = useAsked((s) => s.done)
  return <Sheet open={!!done} title="Choose a folder" tall onClose={() => done?.(null)}><List onPick={(p) => done?.(p)} /></Sheet>
}
function List({ onPick }: { onPick: (path: string) => void }): ReactNode {
  const [here, setHere] = useState<Here | null>(null), [problem, setProblem] = useState(''), [busy, setBusy] = useState(true)
  const go = (at: string | null): void => { setBusy(true); setProblem(''); client.ask('pocket.folders', { at }).then(setHere, (e: unknown) => setProblem(wrong(e))).finally(() => setBusy(false)) }
  useEffect(() => go(null), [])
  return (
    <>
      {here?.at && <p className="path soft">{here.at}</p>}
      {problem && <p className="failed" role="alert">{problem}</p>}
      {!here && problem && <Button onClick={() => go(null)}>Try again</Button>}
      {!here && !problem && <p className="soft">Asking your computer</p>}
      {here && <div className="folders">
        {here.at !== null && <Item title="One level up" disabled={busy} onClick={() => go(here.up)} />}
        {here.folders.map((f) => <Item key={f.path} title={f.name} text={here.at === null ? f.path : undefined} disabled={busy} onClick={() => go(f.path)} />)}
        {!here.folders.length && <p className="soft">There are no folders in here.</p>}
      </div>}
      {here?.at && <div className="up-end"><Button look="main" disabled={busy} onClick={() => onPick(here.at!)}>Use this folder</Button></div>}
    </>
  )
}
