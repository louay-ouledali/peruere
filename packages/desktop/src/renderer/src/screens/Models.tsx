import { Trials } from '../ui/Trials.tsx'
import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { Fit, InstalledModel, ModelSpec, Suggestion } from '@app/shared'
import { client } from '../lib/client.ts'
import { useModels } from '../lib/models.ts'
import { attempt, go, into, refreshEngines, refreshModels, saveSettings, up, useApp, useParts } from '../lib/store.ts'
import { bytes, pace, words } from '../lib/format.ts'
import { Button, Page, Row, Sure } from '../ui/basics.tsx'
import { DownloadRow } from '../ui/DownloadRow.tsx'
import { Maker } from '../ui/Maker.tsx'
import { Ways } from '../ui/Shown.tsx'
import { AccountRow, useAccounts } from './Accounts.tsx'
import { CodeRow, CodeTest, useCodeExams } from './CodeTest.tsx'
import { Roles } from './Roles.tsx'
import { hasSide } from '../lib/side.ts'
import { LocalModels } from '../work/index.ts'

/** The figure, and below it what it means. */
function speedOf(speed: { write: number; from: string }): { value: string; label: string } {
  const { n, per } = pace(speed.write), own = speed.from === 'measured'
  return { value: `${n} ${n === 1 ? 'word' : 'words'}`, label: per === 'second' ? (own ? 'per second, measured here' : 'per second, an estimate') : own ? 'per minute, measured here' : 'per minute, an estimate' }
}

const weight = (m: ModelSpec): number => m.files.reduce((n, f) => n + f.bytes, 0)

/** The AI that runs on this computer. */
export function Models(): ReactNode {
  const { catalog, models, downloads, engines, settings, deep } = useParts('catalog', 'models', 'downloads', 'engines', 'settings', 'deep')
  const [fits, setFits] = useState<Record<string, Fit>>({}), [ideas, setIdeas] = useState<Suggestion[]>([]), [all, setAll] = useState(false)
  const every = useModels(), patience = settings?.patience
  useEffect(() => { if (patience) void attempt(async () => setIdeas(await client.ask('tuning.suggest', { patience }))) }, [patience, catalog])
  useEffect(() => { void attempt(async () => setFits(Object.fromEntries((await Promise.all(models.map((m) => client.ask('tuning.fit', { modelId: m.id })))).map((f) => [f.modelId, f])))) }, [models, settings])
  if (!settings) return null
  if (deep === 'roles') return <Roles />
  if (deep === 'code') return <CodeTest />
  if (deep === 'others') return <Page title="For other programs"><LocalModels /></Page>
  const one = deep?.startsWith('m/') ? models.find((m) => m.id === deep.slice(2)) : undefined
  if (one) return <OneModel m={one} fit={fits[one.id]} />
  const active = Object.values(downloads).filter((d) => d.state !== 'done')
  const mine = [...models].sort((a, b) => Number(b.id === settings.mainModelId) - Number(a.id === settings.mainModelId)), main = mine.find((m) => m.id === settings.mainModelId), others = mine.filter((m) => m !== main), shown = all ? others : others.slice(0, 4), fit = main && fits[main.id]
  const does = (id: string): string => [id === settings.mainModelId ? 'Your main model.' : id === settings.smallModelId ? 'For simple work.' : '', fits[id] && fits[id].placement !== 'none' ? `Writes ${fits[id].speed.from === 'measured' ? '' : 'about '}${words(fits[id].speed.write)}.` : ''].filter(Boolean).join(' ')
  const wanted = ideas.flatMap((s) => { const m = catalog.find((c) => c.id === s.specId); return m && !models.some((x) => x.specId === m.id) && !active.some((d) => d.id === m.id) ? [{ s, m }] : [] }).slice(0, 2)
  return (
    <Page lead="The AI that runs on this computer. Free, and nothing leaves it.">
      {engines.installed.length === 0 && <EngineRow />}
      <AnimatePresence initial={false}>{active.map((d) => <motion.div key={d.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}><DownloadRow d={d} /></motion.div>)}</AnimatePresence>
      {main && <section className="model-main">
        <Maker name={main.name} size={54} />
        <div><h2>{main.name}</h2><p>Your main model{main.id === settings.smallModelId ? ', also for simple work' : ''}</p></div>
        <Button small onClick={() => into(`m/${main.id}`)}>Tests and more</Button>
        <dl>{[...(fit && fit.placement !== 'none' ? [Object.values(speedOf(fit.speed)), [LIVES[fit.placement], 'is where it runs']] : []), [bytes(main.bytes), main.downloaded ? 'on the disk' : 'on the disk, added by you']].map(([value, name]) => <div key={name}><dd>{value}</dd><dt>{name}</dt></div>)}</dl>
      </section>}
      {main && others.length > 0 && <h2 className="part">Also here</h2>}
      {shown.map((m) => (
        <Row key={m.id} sign={<Maker name={m.name} size={38} />} title={m.name} text={`${does(m.id)} ${bytes(m.bytes)}${m.downloaded ? '' : ', added by you'}.`.trim()} open={() => into(`m/${m.id}`)}>
          {settings.mainModelId !== m.id && <Button small onClick={() => void saveSettings({ mainModelId: m.id })}>Make it the main one</Button>}
        </Row>
      ))}
      {others.length > shown.length && <p className="shop-note"><button type="button" className="link alone" onClick={() => setAll(true)}>Show {others.length - shown.length} more</button></p>}
      <Trials />
      {wanted.length > 0 && <><h2 className="part">Good for this computer</h2><div className="ideas">{wanted.map(({ s, m }) => <div key={m.id}><Maker name={m.name} maker={m.maker} size={40} /><h3>{IDEA[s.role]}</h3><p><b>{m.name}</b><br />{m.summary} {bytes(weight(m))}.</p><Button small onClick={() => void attempt(() => client.ask('downloads.start', { modelId: m.id }))}>Download</Button></div>)}</div></>}
      <Ways all={[
        { icon: 'search', title: 'The store', text: 'Every model, with the speed you can expect on this computer.', go: () => go('store') },
        { icon: 'cloud', title: 'Models in the cloud', text: 'Stronger ones at a company, when you want them.', go: () => go('connections') },
        every.length > 1 && { icon: 'people', title: 'Who does what', text: 'Which model begins with chats, folders and the computer.', go: () => into('roles') },
        models.length > 0 && hasSide() && { icon: 'plug', title: 'For other programs', text: 'Editors and tools on this computer can use your models too.', go: () => into('others') },
      ]} />
    </Page>
  )
}
const RUNS: Record<Fit['placement'], string> = { card: 'the graphics card', split: 'the graphics card and in the RAM', processor: 'the processor', none: '' }
const LIVES: Record<Fit['placement'], string> = { card: 'Graphics card', split: 'Card and RAM', processor: 'Processor', none: '' }
const IDEA: Record<Suggestion['role'], string> = { default: 'Answers first', strong: 'For hard tasks', pictures: 'Sees pictures' }

const BACKEND: Record<string, string> = { cuda: 'NVIDIA cards', vulkan: 'any graphics card', metal: 'Apple computers', rocm: 'AMD cards', sycl: 'Intel cards', cpu: 'the processor' }
export function EngineRow(): ReactNode {
  const { engines } = useParts('engines')
  const have = engines.installed[0]
  const addFolder = (): void => void attempt(async () => { const folder = await window.bridge.pick('folder'); if (folder) { await client.ask('engines.add', { folder }); await refreshEngines() } })
  if (have) return <Row title="Engine" text={`${have.engine} ${have.version}, made for ${BACKEND[have.backend] ?? have.backend}. This program runs the models.`} />
  return (
    <Row title="Engine needed" text="A separate program runs the models. The app chooses the version made for your computer.">
      {engines.best && <Button small look="main" onClick={() => void attempt(() => client.ask('downloads.start', { engineId: engines.best!.id }))}>Download the engine</Button>}
      <Button small onClick={addFolder}>Use one I have</Button>
    </Row>
  )
}

function Remove({ id, own }: { id: string; own: boolean }): ReactNode {
  const remove = (): void => void attempt(async () => { await client.ask('models.remove', { id, deleteFiles: !own }); await refreshModels(); if (useApp.getState().deep === `m/${id}`) up() })
  return <Sure quiet label="Remove" say={own ? 'Forget it? Your file stays.' : 'Delete the file for good?'} yes={own ? 'Forget' : 'Delete'} onYes={remove} />
}
/** One model: what it is, what the app found out about it, and the way out. All tests of a model stand here and nowhere else. */
function OneModel({ m, fit }: { m: InstalledModel; fit: Fit | undefined }): ReactNode {
  const { settings } = useParts('settings'), [code, setCode] = useCodeExams(), [accounts, setAccounts] = useAccounts(), c = code?.models.find((x) => x.modelId === m.id), a = accounts?.models.find((x) => x.modelId === m.id), main = settings?.mainModelId === m.id
  return (
    <Page title={m.name} sign={<Maker name={m.name} size={44} />} lead={[main ? 'Your main model.' : settings?.smallModelId === m.id ? 'For simple work.' : '', fit && fit.placement !== 'none' ? `Runs on ${RUNS[fit.placement]}.` : '', `${bytes(m.bytes)}${m.downloaded ? '' : ', added by you'}.`].filter(Boolean).join(' ')}>
      {!main && <Row title="Main model" text="It then begins every new chat."><Button small onClick={() => void saveSettings({ mainModelId: m.id })}>Make it the main one</Button></Row>}
      <h2 className="part">What it can do</h2>
      <Row title="Speed" text={fit && fit.placement !== 'none' ? `${words(fit.speed.write)}, ${fit.speed.from === 'measured' ? 'measured here' : 'an estimate until it is measured'}.` : 'Not known yet.'}><Button small onClick={() => go('better', 'measure')}>Measure it</Button></Row>
      {code && c && <CodeRow m={c} all={code} set={setCode} title="Code" />}
      {accounts && a && <AccountRow m={a} all={accounts} set={setAccounts} title="Your accounts" />}
      <h2 className="part">Remove it</h2>
      <Row title={m.downloaded ? 'Delete the file' : 'Forget it'} text={m.downloaded ? `Frees ${bytes(m.bytes)}. You can fetch it again.` : 'Your own file stays where it is.'}><Remove id={m.id} own={!m.downloaded} /></Row>
    </Page>
  )
}
