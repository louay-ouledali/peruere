import { useEffect, useState, type ReactNode } from 'react'
import type { LocalDoor } from '@app/shared'
import { client } from '../lib/client.ts'
import { copyText } from '../lib/copy.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Button, Row, Switch } from '../ui/basics.tsx'
import './local.css'

/** The models of this computer for other programs: off at first, with an address and a key. Without a heading of its own. Only at the computer. */
export function LocalModels(): ReactNode {
  const [d, setD] = useState<LocalDoor | null>(null), [key, setKey] = useState(''), [port, setPort] = useState<string | null>(null), [busy, setBusy] = useState(false), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!connected || !window.bridge.side) return
    let on = true
    client.ask('local.get').then((x) => { if (on) setD(x) }, () => {})
    const off = client.on('local', setD)
    return () => { on = false; off() }
  }, [connected])
  if (!d) return null
  const act = (work: () => Promise<void>): void => { setBusy(true); void attempt(work).finally(() => setBusy(false)) }
  const set = (c: { on?: boolean; port?: number }): void => act(async () => { const { newKey, ...now } = await client.ask('local.set', c); setD(now); if (newKey) setKey(newKey); setPort(null) })
  const copy = (text: string, what: string): void => void attempt(async () => { await copyText(text); notify(`${what} is copied.`) }), n = Number(port), good = port !== null && Number.isInteger(n) && n >= 1_024 && n <= 65_535
  return (
    <div className="local-door">
      <Row title="Let other programs use your models" text="It works for programs on this computer that can speak with OpenAI." more="Nobody else can reach them, and they see none of your chats and files. A program needs the address and the key below."><Switch on={d.on} label="Let other programs use your models" onChange={(on) => { if (!busy) set({ on }) }} /></Row>
      {d.on && <>
        {d.problem && <p role="alert">{d.problem}</p>}
        <div className="local-line"><span>Address</span><code>{d.address}</code><button type="button" className="link" onClick={() => copy(d.address, 'The address')}>Copy</button>{port === null && <button type="button" className="link" onClick={() => setPort(String(d.port))}>Change</button>}</div>
        {port !== null && <form className="local-line" onSubmit={(e) => { e.preventDefault(); if (good && !busy) set({ port: n }) }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setPort(null) } }}><input className="field" autoFocus aria-label="Number of the address" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))} /><Button type="submit" small disabled={busy || !good}>Use it</Button></form>}
        {key ? <><div className="local-line"><span>Key</span><code>{key}</code><button type="button" className="link" onClick={() => copy(key, 'The key')}>Copy</button></div><p>Copy it now. It is not shown again, but you can make another one.</p></>
          : <div className="local-line"><span>Key</span><button type="button" className="link" disabled={busy} title="The old one stops working" onClick={() => act(async () => { setKey((await client.ask('local.key')).newKey) })}>{d.key ? 'Make another key' : 'Make a key'}</button></div>}
      </>}
    </div>
  )
}
