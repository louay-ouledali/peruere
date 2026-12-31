import { useEffect, useState, type ReactNode } from 'react'
import type { Download, Suggestion } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes } from '../lib/format.ts'
import { aboutTime } from '../lib/progress.ts'
import { attempt, go, saveSettings, useParts } from '../lib/store.ts'
import { useAsked } from '../lib/words.ts'
import { Button } from './basics.tsx'
import { Ring } from './Ring.tsx'

/** What stands at the box while the first model is on its way. */
export function comingWords(all: Download[], asked: boolean): { text: string; can: 'see' | 'go on' | 'again' } {
  const job = all.find((d) => d.kind === 'model') ?? all[0]!, bad = all.find((d) => d.state === 'failed'), held = all.find((d) => d.state === 'paused')
  if (bad) return { text: `${bad.kind === 'engine' ? 'The program that runs the models' : bad.label} did not arrive. ${bad.error ?? ''}`.trim(), can: 'again' }
  if (held) return { text: `${job.label} is paused.`, can: 'go on' }
  const speed = all.reduce((n, d) => n + (d.state === 'running' ? d.bytesPerSecond : 0), 0), left = all.reduce((n, d) => n + d.totalBytes - d.bytes, 0)
  return { text: `${job.label} is on its way${speed > 0 && left / speed > 5 ? `, ${aboutTime(left / speed)} left` : ''}. ${asked ? 'Your question is sent as soon as it is here.' : 'You can write already.'}`, can: 'see' }
}

/** At the box while there is no model at all: the one that suits this computer, one press away. */
export function NoAnswer({ of }: { of: string }): ReactNode {
  const { catalog, engines, settings, downloads } = useParts('catalog', 'engines', 'settings', 'downloads'), asked = useAsked((s) => s.id === of)
  const [best, setBest] = useState<Suggestion | null>(null), [busy, setBusy] = useState(false), patience = settings?.patience
  useEffect(() => {
    let on = true
    if (patience) void client.ask('tuning.suggest', { patience }).then((l) => { if (on) setBest(l.find((x) => x.role === 'default') ?? l[0] ?? null) }, () => {})
    return () => { on = false }
  }, [patience])
  const jobs = Object.values(downloads).filter((d) => d.state !== 'done')
  if (jobs.length) {
    const { text, can } = comingWords(jobs, asked), size = jobs.reduce((n, d) => n + d.totalBytes, 0)
    return (
      <div className="no-answer">
        <Ring size={26} label="Coming" state={can === 'see' ? 'runs' : can === 'again' ? 'failed' : 'waits'} part={size ? jobs.reduce((n, d) => n + d.bytes, 0) / size : 0} />
        <p>{text}</p>
        {can === 'see' ? <Button onClick={() => go('models')}>See the download</Button>
          : <Button look="main" onClick={() => void attempt(async () => { for (const d of jobs) if (d.state === 'paused' || d.state === 'failed') await client.ask('downloads.resume', { id: d.id }) })}>{can === 'again' ? 'Try again' : 'Go on'}</Button>}
      </div>
    )
  }
  const m = best && catalog.find((x) => x.id === best.specId)
  const size = m ? [...m.files, ...(engines.installed.length ? [] : engines.best?.files ?? [])].reduce((n, f) => n + f.bytes, 0) : 0
  const fetch = async (): Promise<void> => {
    setBusy(true)
    // The first one is also the one that answers from now on.
    await attempt(async () => { await client.ask('downloads.start', { modelId: m!.id }); await saveSettings({ mainModelId: m!.id }) })
    setBusy(false)
  }
  return (
    <div className="no-answer">
      <p>{asked ? 'A model has to answer this.' : 'A model has to answer.'} {m ? `${m.name} suits this computer best.` : 'Choose your first one.'}</p>
      <Button look={m ? 'quiet' : 'main'} onClick={() => go('store')}>{m ? 'Other ways' : 'Open the store'}</Button>
      {m && <Button look="main" disabled={busy} onClick={() => void fetch()}>Download {bytes(size)}</Button>}
    </div>
  )
}
