import type { ReactNode } from 'react'
import type { Download } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes } from '../lib/format.ts'
import { attempt } from '../lib/store.ts'
import { Button } from './basics.tsx'
import { Ring } from './Ring.tsx'

export function DownloadRow({ d }: { d: Download }): ReactNode {
  const share = d.totalBytes ? d.bytes / d.totalBytes : 0
  const left = d.bytesPerSecond > 0 ? (d.totalBytes - d.bytes) / d.bytesPerSecond : 0
  const act = (method: 'downloads.pause' | 'downloads.resume' | 'downloads.cancel'): void => void attempt(() => client.ask(method, { id: d.id }))
  const text = { waiting: 'Waiting for its turn', running: `${bytes(d.bytes)} of ${bytes(d.totalBytes)}, ${bytes(d.bytesPerSecond)} per second${left > 5 ? `, ${left < 90 ? `${Math.round(left)} seconds` : `${Math.round(left / 60)} minutes`} left` : ''}`, paused: `Paused at ${bytes(d.bytes)} of ${bytes(d.totalBytes)}`, checking: 'Checking that the file is complete and unchanged', done: 'Done', cancelled: 'Cancelled', failed: d.error ?? 'The download failed' }[d.state]
  return (
    <div className="download">
      <Ring size={32} label={`${d.label}, loading`} state={d.state === 'failed' ? 'failed' : d.state === 'done' ? 'done' : d.state === 'running' || d.state === 'checking' ? 'runs' : 'waits'} {...(d.state === 'checking' ? {} : { part: share })} />
      <div><h3>{d.label}</h3><p className={d.state === 'failed' ? 'failed' : ''}>{text}</p></div>
      <div className="row-side">
        {d.state === 'running' && <Button small onClick={() => act('downloads.pause')}>Pause</Button>}
        {(d.state === 'paused' || d.state === 'failed') && <Button small onClick={() => act('downloads.resume')}>Continue</Button>}
        <Button small look="quiet" onClick={() => act('downloads.cancel')}>Cancel</Button>
      </div>
    </div>
  )
}
