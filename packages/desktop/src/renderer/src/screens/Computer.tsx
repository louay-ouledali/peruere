import { useEffect, useState, type ReactNode } from 'react'
import type { Effort, EngineName, Fit, Tuning } from '@app/shared'
import { client } from '../lib/client.ts'
import { gains, lookAtRaces, raceSays, useRaces } from '../lib/races.ts'
import { hasSide } from '../lib/side.ts'
import { attempt, into, notify, refreshEngines, refreshGrid, saveSettings, useApp, useParts } from '../lib/store.ts'
import { bytes, size, words } from '../lib/format.ts'
import { Button, Choice, Page, Row, Switch } from '../ui/basics.tsx'
import { LockGrid } from '../ui/LockGrid.tsx'
import { MemoryMap } from '../ui/MemoryMap.tsx'
import { Laptop } from '../ui/Scenes.tsx'
import { Drawn, Ways } from '../ui/Shown.tsx'
import { InUse } from '../ui/InUse.tsx'
import { Computer } from '../ui/Computer.tsx'
import { EnginePart, PictureProgramPart } from '../ui/EnginePart.tsx'
import { EngineRow } from './Models.tsx'

/** What this computer has, and what it can do with the main model. */
export function ComputerPage(): ReactNode {
  const { models, settings, engine, deep } = useParts('models', 'settings', 'engine', 'deep')
  const own = useApp((s) => (s.meter?.engineRam ? bytes(s.meter.engineRam) : '')), heat = useApp((s) => s.meter?.cardHeat ?? null)
  const main = models.find((m) => m.id === settings?.mainModelId) ?? models[0]
  const [fit, setFit] = useState<Fit | null>(null), [measuring, setMeasuring] = useState(false)
  useEffect(() => { if (main) void attempt(async () => setFit(await client.ask('tuning.fit', { modelId: main.id }))) }, [main?.id, settings])
  if (!settings) return null
  if (deep === 'combinations') return <Combinations />
  if (deep === 'optimizations') return <Optimizations />
  if (deep === 'optimizations/engine') return <EnginePage />
  const loaded = engine.modelId && engine.state !== 'stopped' && engine.state !== 'failed' ? models.find((m) => m.id === engine.modelId)?.name ?? 'A model' : null
  const measure = (id: string): void => { setMeasuring(true); void attempt(async () => { setFit(await client.ask('engine.measure', { modelId: id })); await refreshGrid(id) }).finally(() => setMeasuring(false)) }
  return (
    <Page lead="What your hardware can do. Everything here is only read, nothing in your system is changed.">
      <Computer />
      <InUse />
      <Row title={loaded ? `${loaded} is ${engine.state === 'starting' ? 'loading' : 'in the memory'}` : 'No model is loaded'} text={loaded ? [own && `It takes ${own} of RAM`, heat !== null && settings.level === 'advanced' && `the card is at ${heat} °C`].filter(Boolean).join(', ') || undefined : engine.error ?? 'It loads by itself when you write something.'}>{loaded && <Button small disabled={engine.state === 'answering'} onClick={() => void attempt(() => client.ask('engine.stop'))}>Unload</Button>}</Row>
      {main && fit && fit.placement !== 'none' && <Row title="Speed of your main model" text={`${main.name} writes ${words(fit.speed.write)}. ${fit.speed.from === 'measured' ? 'Measured on this computer.' : 'An estimate, until it has run here.'}`}><Button small disabled={measuring || engine.state === 'answering'} onClick={() => measure(main.id)}>{measuring ? 'Measuring' : 'Measure'}</Button></Row>}
      <EnginePart />
      <PictureProgramPart />
      <Ways all={[
        { icon: 'grid', title: 'All combinations', text: 'Every effort with every amount it reads at once, and how long it takes.', go: () => into('combinations') },
        settings.level !== 'vibe' && { icon: 'tune', title: 'Optimizations', text: 'How the model uses your card, your RAM and your processor.', go: () => into('optimizations') },
      ]} />
      <h2 className="part">While it works</h2>
      <Row title="Most time for thinking" text="Each time a model thinks. After that it has to answer. “Usual” is five minutes, and no limit for “Longest”."><Choice name="think" value={String(settings.thinkSeconds ?? 0)} onChange={(v) => void saveSettings({ thinkSeconds: v === 'usual' ? v : Number(v) || null })} options={THINKING.map(([value, label]) => ({ value: String(value), label }))} /></Row>
      <Row title="Keep the screen on while it works" text="Many laptops slow the graphics card down when the screen goes off." more="This lasts only as long as the work, and changes no setting of your system. It can’t wake a screen that is already off, so a bot or your phone may get slow answers at night." below={<Drawn name="Keep the screen on while it works" value={settings.screenOn} onChange={(screenOn) => void saveSettings({ screenOn })} all={[{ value: 'plugged', label: 'When plugged in', draw: <Laptop on plug /> }, { value: 'always', label: 'Always', draw: <Laptop on /> }, { value: 'never', label: 'Never', draw: <Laptop on={false} /> }]} />} />
      <Row title="Go past the limits" text={`Opens the slow combinations, and lets a model go on when the memory of this computer is almost full. ${engine.heat?.watched === false ? 'The temperature of your card can’t be read here, so heat stops nothing.' : 'It still stops when the card stays too hot.'}`}><Switch label="Go past the limits" on={settings.overload} onChange={(overload) => void saveSettings({ overload })} /></Row>
    </Page>
  )
}

const THINKING = [['usual', 'Usual'], [60, '1 min'], [300, '5 min'], [900, '15 min'], [0, 'No limit']] as const

/** Which model a page is about. The main one first. */
function useChosen(): { id: string | null; pick: ReactNode } {
  const { models, catalog, settings } = useParts('models', 'catalog', 'settings')
  const options = models.length ? models.map((m) => ({ id: m.id, name: m.name })) : catalog.map((m) => ({ id: m.id, name: m.name }))
  const [chosen, setChosen] = useState<string | null>(null)
  const id = chosen ?? options.find((o) => o.id === settings?.mainModelId)?.id ?? options[0]?.id ?? null
  return { id, pick: options.length > 1 && <Row title="Model"><select className="field" aria-label="Model" value={id ?? ''} onChange={(e) => setChosen(e.target.value)}>{options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Row> }
}

function Combinations(): ReactNode {
  const { settings, hardware, grids } = useParts('settings', 'hardware', 'grids'), { id, pick: which } = useChosen()
  const [fit, setFit] = useState<Fit | null>(null)
  const [pick, setPick] = useState<{ effort: Effort; contextTokens: number }>({ effort: 'low', contextTokens: 32_768 })
  const grid = id ? grids[id] : undefined
  useEffect(() => { if (id && !grid) void attempt(() => refreshGrid(id)) }, [id, grid])
  useEffect(() => { if (id) void attempt(async () => setFit(await client.ask('tuning.fit', { modelId: id, contextTokens: pick.contextTokens }))) }, [id, pick.contextTokens, settings])
  if (!settings) return null
  return (
    <Page title="All combinations" lead="More effort and reading more at once both cost time. The lit ones stay within the wait you accept. In a chat you choose the effort below the message box, and the memory with the ring in its head.">
      {which}
      {grid && <LockGrid grid={grid} effort={pick.effort} contextTokens={pick.contextTokens} plain={settings.level === 'vibe'} onPick={(effort, contextTokens) => setPick({ effort, contextTokens })} />}
      <Row title="How long may a first answer take?"><Choice name="patience" value={settings.patience} onChange={(patience) => void saveSettings({ patience })} options={[{ value: 'fast', label: '2 minutes' }, { value: 'balanced', label: '10 minutes' }, { value: 'patient', label: 'No limit' }]} /></Row>
      {fit && hardware && <div className="lives"><h3>Where it lives</h3><p className="soft">{fit.summary}</p><MemoryMap fit={fit} hardware={hardware} /></div>}
    </Page>
  )
}

function Optimizations(): ReactNode {
  const { models, catalog, settings, hardware } = useParts('models', 'catalog', 'settings', 'hardware'), { id, pick: which } = useChosen()
  const [fit, setFit] = useState<Fit | null>(null)
  useEffect(() => { if (id) void attempt(async () => setFit(await client.ask('tuning.fit', { modelId: id }))) }, [id, settings])
  if (!settings || !fit) return null
  const own = (id && settings.tuning[id]) || {}
  const tune = (change: Partial<Tuning>): void => {
    if (!id) return
    const next = Object.fromEntries(Object.entries({ ...own, ...change }).filter(([, v]) => v !== undefined)) as Partial<Tuning>
    void saveSettings({ tuning: { ...settings.tuning, [id]: next } })
  }
  const mine = models.find((m) => m.id === id), spec = catalog.find((c) => c.id === (mine ? mine.specId : id)), canDraft = spec ? spec.drafts !== 'none' : !!mine?.facts.drafts
  return (
    <Page title="Optimizations" lead="The app picks these for your hardware. Yours win when you change them.">
      {which}
      {canDraft && <Row title="Draft words ahead" text="A small helper guesses the next words and the model checks them. Faster writing, same answers."><Switch label="Draft words ahead" on={fit.tuning.drafts} onChange={(drafts) => tune({ drafts })} /></Row>}
      <Row title="Pack what it has read" text="Uses less RAM, so it can read more at once. Strong compression can cost some accuracy."><Choice name="kv" value={fit.tuning.kvPrecision} onChange={(kvPrecision) => tune({ kvPrecision })} options={[{ value: 'f16', label: 'Off' }, { value: 'q8', label: 'Half' }, { value: 'q4', label: 'Strong' }]} /></Row>
      <Row title="Limit the model's RAM" text={fit.tuning.ramLimitBytes ? `The model keeps at most ${bytes(fit.tuning.ramLimitBytes)}, so your other programs stay quick.` : 'Not needed for this model, or turned off.'}>
        <Choice name="ram" value={own.ramLimitBytes === undefined ? 'auto' : own.ramLimitBytes === null ? 'off' : 'own'} onChange={(v) => tune({ ramLimitBytes: v === 'auto' ? undefined : v === 'off' ? null : Math.round((hardware?.memory.totalBytes ?? 32e9) * 0.3) })} options={[{ value: 'auto', label: 'Automatic' }, { value: 'own', label: 'Lower' }, { value: 'off', label: 'No limit' }]} />
      </Row>
      {settings.level === 'advanced' && <>
        <Row title="Processor threads" text="More is not always faster: slow cores can hold the fast ones back."><Stepper value={fit.tuning.threads === 'auto' ? 8 : fit.tuning.threads} min={1} max={hardware?.cpu.threads ?? 32} onChange={(threads) => tune({ threads })} /></Row>
        <Row title="Reading batch" text={`${fit.tuning.batchTokens.toLocaleString()} tokens at a time. Larger reads long texts faster and needs more memory on the card.`}><Choice name="batch" value={String(fit.tuning.batchTokens)} onChange={(v) => tune({ batchTokens: Number(v) })} options={['512', '1024', '2048', '4096', '8192'].map((v) => ({ value: v, label: v === '512' ? v : size(Number(v)) }))} /></Row>
        <Row title="Run on" text="Automatic uses the graphics card when it helps."><Choice name="backend" value={fit.tuning.backend === 'cpu' ? 'cpu' : 'auto'} onChange={(v) => tune({ backend: v })} options={[{ value: 'auto', label: 'Automatic' }, { value: 'cpu', label: 'Processor only' }]} /></Row>
      </>}
      {hasSide() && <Row title="Engine" text="The program that runs your models." open={() => into('optimizations/engine')} />}
      {Object.keys(own).length > 0 && <Button small look="quiet" onClick={() => { if (id) { const { [id]: _, ...rest } = settings.tuning; void saveSettings({ tuning: rest }) } }}>Go back to the automatic settings</Button>}
    </Page>
  )
}

/** Which program runs the models. The usual one is right for nearly all of them, so the choice stands down here and nowhere in a chat. */
function EnginePage(): ReactNode {
  const { models, catalog, settings, engines, better } = useParts('models', 'catalog', 'settings', 'engines', 'better'), races = useRaces((s) => s.all)
  const [fits, setFits] = useState<Record<string, Fit>>({}), [testing, setTesting] = useState<string | null>(null)
  useEffect(lookAtRaces, [])
  useEffect(() => {
    let current = true
    void Promise.allSettled(models.map((m) => client.ask('tuning.fit', { modelId: m.id }))).then((results) => {
      if (!current) return
      setFits(Object.fromEntries(results.flatMap((r) => r.status === 'fulfilled' ? [[r.value.modelId, r.value]] : [])))
    })
    return () => { current = false }
  }, [models, settings])
  if (!settings) return null
  const usual = engines.installed[0], other = engines.special[0], chosen = (id: string): EngineName | 'auto' => settings.tuning[id]?.engine ?? 'auto'
  const large = models.filter((m) => better?.job?.raceModelId === m.id || gains(m, catalog.find((c) => c.id === m.specId), fits[m.id])), known = models.every((m) => fits[m.id])
  const choose = (id: string, engine: EngineName | 'auto'): void => {
    const { engine: _, ...rest } = settings.tuning[id] ?? {}, own = engine === 'auto' ? rest : { ...rest, engine }, { [id]: __, ...others } = settings.tuning
    void saveSettings({ tuning: Object.keys(own).length ? { ...others, [id]: own } : others })
  }
  const add = (): void => void attempt(async () => {
    const folder = await window.bridge.pick('folder')
    if (!folder) return
    const made = await client.ask('engines.add', { folder })
    await refreshEngines()
    if (made.engine !== 'ik_llama.cpp') notify(`This folder holds ${made.engine}. It was added too.`)
  })
  const test = (modelId: string): void => { setTesting(modelId); void attempt(() => client.ask('engines.race', { modelId })).finally(() => setTesting(null)) }
  return (
    <Page title="Engine" lead="The program that runs your models. The usual one is right for nearly all of them.">
      {usual ? <Row title="llama.cpp" text={`For every model. Version ${usual.version}.`}><span className="soft">In use</span></Row> : <EngineRow />}
      <Row title="ik_llama.cpp" text="Can be faster with models that are larger than your graphics card.">{other ? <span className="soft">{models.some((m) => chosen(m.id) === 'ik_llama.cpp') ? 'In use' : 'Installed'}</span> : <Button small onClick={add}>Use one I have</Button>}</Row>
      <h2 className="part">Models larger than your card</h2>
      {large.map((m) => {
        const race = races?.find((r) => r.modelId === m.id), runs = better?.job?.raceModelId === m.id
        return (
          <Row key={m.id} title={m.name} text={runs ? <>{`${better?.job?.step || 'Testing both engines'}. This takes a few minutes, and the computer gets warm.`}{race && ` ${raceSays(race)}`}</> : raceSays(race)}>
            {runs ? <Button small onClick={() => void attempt(() => client.ask('better.stop'))}>Stop</Button> : other && <Button small disabled={!better || !!testing || !!better?.job} title={better?.job ? 'Something is being measured already.' : undefined} onClick={() => test(m.id)}>{race ? 'Test again' : 'Test it'}</Button>}
            <select className="field" aria-label={`Engine for ${m.name}`} value={chosen(m.id)} disabled={runs} onChange={(e) => choose(m.id, e.target.value as EngineName | 'auto')}>
              <option value="auto">The app chooses</option><option value="llama.cpp">llama.cpp</option><option value="ik_llama.cpp" disabled={!other}>ik_llama.cpp</option>
            </select>
          </Row>
        )
      })}
      {known && !large.length && <p className="soft">None of your models would gain from the second engine.</p>}
    </Page>
  )
}

function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (v: number) => void }): ReactNode {
  return <div className="stepper"><button type="button" aria-label="Less" disabled={value <= min} onClick={() => onChange(value - 1)}>−</button><b>{value}</b><button type="button" aria-label="More" disabled={value >= max} onClick={() => onChange(value + 1)}>+</button></div>
}
