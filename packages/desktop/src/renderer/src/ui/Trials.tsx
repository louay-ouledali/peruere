import { useEffect, useState, type ReactNode } from 'react'
import type { InstalledModel } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes } from '../lib/format.ts'
import { attempt, refreshModels, useApp } from '../lib/store.ts'
import { Button, Row, Sure } from './basics.tsx'
import { Maker } from './Maker.tsx'

/** Models that are here but not offered in chats yet: each is tried with a short chat first, and one that failed says why. */
export function Trials(): ReactNode {
  const models = useApp((s) => s.models), downloads = useApp((s) => s.downloads), done = Object.values(downloads).filter((d) => d.state === 'done').length
  const [all, setAll] = useState<InstalledModel[]>([]), [trying, setTrying] = useState<string | null>(null), [again, setAgain] = useState(0)
  useEffect(() => client.on('models.chatCheck', () => { setAgain((n) => n + 1); void refreshModels() }), [])
  useEffect(() => { void attempt(async () => setAll(await client.ask('models.library'))) }, [models, done, again])
  const waiting = all.filter((m) => m.chatCheck)
  if (!waiting.length) return null
  const tryIt = (id: string): void => { setTrying(id); void attempt(async () => { await client.ask('models.tryChat', { id }); await refreshModels() }).finally(() => { setTrying(null); setAgain((n) => n + 1) }) }
  return (
    <><h2 className="part">Not in your chats yet</h2>
      {waiting.map((m) => { const failed = m.chatCheck!.state === 'failed'; return (
        <Row key={m.id} sign={<Maker name={m.name} size={38} />} title={m.name} text={trying === m.id ? 'Trying a short chat. This can take a minute.' : failed ? m.chatCheck!.problem ?? 'It could not chat.' : `It is tried with a short chat before your chats offer it. ${bytes(m.bytes)}.`}>
          <Button small disabled={!!trying} onClick={() => tryIt(m.id)}>{failed ? 'Try again' : 'Try now'}</Button>
          <Sure label="Delete" yes="Delete it" disabled={trying === m.id} onYes={() => void attempt(async () => { await client.ask('models.remove', { id: m.id, deleteFiles: m.downloaded }); setAgain((n) => n + 1) })} />
        </Row>) })}
    </>
  )
}
