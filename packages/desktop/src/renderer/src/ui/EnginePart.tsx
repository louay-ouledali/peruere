import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { EngineUpdate, EngineUpdates } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes } from '../lib/format.ts'
import { atDesk } from '../lib/side.ts'
import { loadDraw, tellDraw, useDraw } from '../lib/draw.ts'
import { attempt, notify, refreshEngines, saveSettings, useApp, useParts } from '../lib/store.ts'
import { Button, Choice, Row } from './basics.tsx'
import { DownloadRow } from './DownloadRow.tsx'
import { Fold } from './Fold.tsx'

const MADE_FOR: Record<string, string> = { cuda: 'made for your NVIDIA card', vulkan: 'made for any graphics card', metal: 'made for your Apple computer', rocm: 'made for your AMD card', sycl: 'made for your Intel card', cpu: 'made for your processor' }
const HOW: Record<EngineUpdates, string> = { ask: 'The app tells you, and waits for your yes.', self: 'It gets them by itself, when the computer is quiet.', never: 'The app does not look for new versions.' }

/** The program that runs the models: which one, whether a newer one is here, and the way back. */
export function EnginePart(): ReactNode {
  const { engines, settings } = useParts('engines', 'settings'), downloads = useApp((s) => s.downloads)
  const [all, setAll] = useState<EngineUpdate[]>([]), [again, setAgain] = useState(0)
  const have = engines.installed[0], fetching = Object.values(downloads).find((d) => d.kind === 'engine' && d.state !== 'done' && d.state !== 'cancelled')
  useEffect(() => client.on('engines.changed', ({ problem }) => { if (problem) notify(problem); setAgain((n) => n + 1); void refreshEngines() }), [])
  useEffect(() => { void attempt(async () => setAll(await client.ask('engines.updates'))) }, [again, have?.id, settings?.engineUpdates, fetching?.id])
  if (!settings) return null
  const u = all.find((x) => x.id === have?.id), how = settings.engineUpdates, newer = how !== 'never' && !fetching ? u?.newest : null
  const add = (): void => void attempt(async () => { const folder = await window.bridge.pick('folder'); if (folder) { await client.ask('engines.add', { folder }); await refreshEngines() } })
  // What the app says about it, when it is more than what it was made for: a test on this computer.
  const tested = u?.useHere && !u.useHere.startsWith('Made for') ? u.useHere : ''
  const line = fetching ? `Getting it, ${fetching.totalBytes ? Math.floor((fetching.bytes / fetching.totalBytes) * 100) : 0}% is here`
    : !have ? 'A program is needed to run the models.'
    : `${have.engine} ${have.version}, ${MADE_FOR[have.backend] ?? have.backend}${newer ? `. ${newer.version} is here` : ''}`
  const act = !have && !fetching && engines.best ? <Button small look="main" onClick={() => void attempt(() => client.ask('downloads.start', { engineId: engines.best!.id }))}>Download the engine</Button>
    : newer && u ? <Button small look="main" title="It is tried with your model first. The old one stays until the new one works." onClick={() => void attempt(async () => { await client.ask('engines.update', { id: u.id, version: newer.version }); setAgain((n) => n + 1) })}>Get {newer.version}, {bytes(newer.bytes)}</Button> : null
  return (
    <Fold id="engine" title="Engine" line={line} act={act} finds={['New versions', 'The one before', 'Add your own']}>
      {fetching && <DownloadRow d={fetching} />}
      {u?.problem && <p className="failed">{u.problem}</p>}
      {tested && <p className="soft">{tested}</p>}
      {have && <Row title="New versions" text={HOW[how]}><Choice name="engine-updates" value={how} onChange={(engineUpdates) => void saveSettings({ engineUpdates })} options={[{ value: 'ask', label: 'Ask me' }, { value: 'self', label: 'By itself' }, { value: 'never', label: 'Never' }]} /></Row>}
      {u?.back && <Row title="The one before" text={`${u.back.version}. It is kept for a week after the new one works.`}><Button small onClick={() => void attempt(async () => { await client.ask('engines.back', { id: u.id }); await refreshEngines(); setAgain((n) => n + 1) })}>Go back to it</Button></Row>}
      {atDesk() && <Row title="Add your own" text="A program made by somebody else can do on your computer whatever you can."><Button small onClick={add}>From a folder</Button></Row>}
    </Fold>
  )
}

/** The program that draws, built like the block above. How new versions come is set there for both. */
export function PictureProgramPart(): ReactNode {
  const state = useDraw((s) => s.state), asked = useApp((s) => s.deep === 'pictures-program'), here = useRef<HTMLDivElement>(null)
  useEffect(() => void loadDraw(), [])
  // Whoever comes from a model that needs it sees this block at once.
  useEffect(() => { if (asked && state?.program) here.current?.scrollIntoView({ block: 'center' }) }, [asked, !!state?.program])
  const p = state?.program
  if (!p) return null
  const update = p.state === 'here' ? p.update : undefined
  const line = p.state === 'coming' ? 'Getting it' : p.state === 'missing' ? 'It comes with the first picture model you get.'
    : `stable-diffusion.cpp ${p.version ?? ''}${p.staged ? `. ${p.staged} is ready and is tried with your next picture` : update ? `. ${update.version} is here` : '. No newer one is known'}`
  return (
    <div ref={here}>
      <Fold id="pictures-program" title="Program for pictures" line={line} act={update ? <Button small look="main" onClick={() => tellDraw(() => client.ask('draw.update'))}>Get {update.version}, {bytes(update.bytes)}</Button> : null}>
        {p.updateProblem && <p className="failed">{p.updateProblem}</p>}
        <p className="soft">A newer version can draw with more kinds of picture models. Whether the app looks for one is set under Engine, at New versions.</p>
      </Fold>
    </div>
  )
}
