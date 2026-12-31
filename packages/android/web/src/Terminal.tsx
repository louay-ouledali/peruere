import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Terminal } from '@app/shared'
import { client } from '@desk/lib/client.ts'
import { folderName } from '@desk/lib/project.ts'
import { attempt, useApp } from '@desk/lib/store.ts'
import { draw, guess, type Screen } from '@desk/terminal/screen.ts'
import { Button } from '@desk/ui/basics.tsx'
import '@xterm/xterm/css/xterm.css'
import { pickFolder } from './Folders.tsx'
import { Head, Item } from './ui.tsx'

/** Keys a phone's keyboard doesn't have. Ctrl waits for the next letter. */
const KEYS = [['Esc', '\x1b'], ['Tab', '\t'], ['Ctrl', ''], ['Up', '\x1b[A'], ['Down', '\x1b[B'], ['Left', '\x1b[D'], ['Right', '\x1b[C']] as const
const letters = [['C', '\x03'], ['D', '\x04'], ['L', '\x0c'], ['R', '\x12'], ['Z', '\x1a']] as const

/** Terminals on the computer. One finger opens one, or takes up one that runs already. */
export function Terminals({ folder }: { folder: string | null }): ReactNode {
  const connected = useApp((s) => s.connected)
  const [all, setAll] = useState<Terminal[]>([]), [now, setNow] = useState<string | null>(null), [busy, setBusy] = useState(false)
  // After a cut the new line knows none of them, so the finger is asked for again.
  useEffect(() => { setNow(null); if (!connected) return; const stop = client.on('terminals', setAll); void attempt(async () => setAll(await client.ask('terminals.list'))); return stop }, [connected])
  const run = (what: () => Promise<void>): void => { setBusy(true); void attempt(what).finally(() => setBusy(false)) }
  const open = (): void => run(async () => { const f = folder ?? await pickFolder(); if (f) setNow((await client.ask('terminals.open', { folder: f, ...guess(innerWidth - 16, innerHeight - 260) })).id) })
  const t = all.find((x) => x.id === now)
  return (
    <div className="screen">
      <Head back title={t ? t.title : 'Terminal'}>{t && <Button look="quiet" onClick={() => run(async () => { await client.ask('terminals.close', { id: t.id }); setNow(null) })}>End</Button>}</Head>
      {t ? <Shown key={t.id} id={t.id} /> : (
        <div className="scroll">
          {!connected ? <p className="soft empty">Your computer has to answer first.</p> : <>
            {all.filter((x) => !folder || x.folder === folder).map((x) => <Item key={x.id} title={x.title} text={`${folderName(x.folder)}${x.state === 'closed' ? ', ended' : ''}`} disabled={busy} onClick={() => run(async () => { await client.ask('terminals.read', { id: x.id }); setNow(x.id) })} />)}
            <div className="stack"><p className="soft">What you type here runs on your computer at once, without a question.</p><Button look="main" disabled={busy} onClick={open}>Open a terminal</Button></div>
          </>}
        </div>
      )}
    </div>
  )
}

function Shown({ id }: { id: string }): ReactNode {
  const into = useRef<HTMLDivElement>(null), screen = useRef<Screen | null>(null), [ctrl, setCtrl] = useState(false)
  useEffect(() => { const s = draw(id, into.current!, () => {}); screen.current = s; s.show(); return () => s.end() }, [id])
  const type = (data: string): void => { void client.ask('terminals.write', { id, data }).catch(() => {}); setCtrl(false); screen.current?.focus() }
  return (
    <>
      <div className="term"><div ref={into} /></div>
      <div className="keys">{ctrl ? <>{letters.map(([n, d]) => <button key={n} type="button" onClick={() => type(d)}>Ctrl {n}</button>)}<button type="button" onClick={() => setCtrl(false)}>Back</button></> : KEYS.map(([n, d]) => <button key={n} type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => (d ? type(d) : setCtrl(true))}>{n}</button>)}</div>
    </>
  )
}
