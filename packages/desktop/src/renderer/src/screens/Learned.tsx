import { useEffect, useState, type ReactNode } from 'react'
import type { Learned, LearnedStep, WorkKind } from '@app/shared'
import { client } from '../lib/client.ts'
import { plainName, useModels } from '../lib/models.ts'
import { attempt, saveSettings, useParts } from '../lib/store.ts'
import { useWindows } from '../lib/system.ts'
import { momentText } from '../lib/times.ts'
import { Button, Page, Row, Sure, Switch } from '../ui/basics.tsx'
import { Icon } from '../ui/Icons.tsx'
import { EFFORT } from '../ui/LockGrid.tsx'
import { Signs } from '../ui/Shown.tsx'
import { Bars } from '../ui/Tiles.tsx'
import { useClash } from '../ui/Clash.tsx'

const KIND: Record<WorkKind, string> = { talk: 'small talk', words: 'texts and translations', facts: 'questions', news: 'news', sums: 'calculations', code: 'code', plan: 'plans and comparisons', document: 'documents', pictures: 'pictures', work: 'work with files' }
const WEIGHT = ['easy', 'middle', 'hard'], STATE: Record<LearnedStep['state'], string> = { watching: 'It still watches whether that is good.', kept: 'It stayed good.', back: 'It got worse, so the app took it back.' }
const ORDER = ['off', 'short', 'low', 'high', 'max']
const at = (iso: string): string => momentText(new Date(iso), new Date()), first = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1), many = (n: number, one: string, more: string): string => `${n.toLocaleString()} ${n === 1 ? one : more}`

export function useLearned(): [Learned | null, (l: Learned) => void] {
  const [learned, set] = useState<Learned | null>(null)
  useEffect(() => { void client.ask('learned.get').then(set, () => {}); return client.on('learned', set) }, [])
  return [learned, set]
}
/** One line for the page before. */
export const learnedLine = (l: Learned | null, on: boolean): string => (!on ? 'Turned off.' : l?.fault ? 'Its small tasks are off, because your computer noted a fault.' : l?.steps.length ? `${many(l.steps.length, 'change', 'changes')} so far. The last one ${at(l.steps[0]!.at)}.` : 'Nothing changed so far. It needs some answers first.')

/** What the app learned about its models by itself. Quiet, but not secret. */
export function LearnedPage(): ReactNode {
  const held = useClash('learns')
  const idle = useClash('tries')
  const { settings } = useParts('settings'), [learned, set] = useLearned(), models = useModels(), windows = useWindows()
  if (!settings || !learned) return null
  const { learns, tries } = settings, { answers, tries: own, steps, harder, lastTry, fault, trying } = learned, name = (id: string): string => models.find((m) => m.id === id)?.name ?? plainName(id)
  return (
    <Page title="Learning" lead="Auto learns how much thinking your models need for which work.">
      <Signs all={[['gauge', 'It keeps', 'Numbers, and what kind of work it was'], ['lock', 'It never keeps', 'Your words, or the names of your files'], ['chip', 'It stays here', 'Nothing of it leaves this computer']]} />
      <Row below={held} title="Learn from my answers" text="It notices which answers were not good enough." more="That is when you ask again, go back, stop it or say that it is wrong, or when another model had to take over."><Switch on={learns} label="Learn from my answers" onChange={(on) => void saveSettings({ learns: on })} /></Row>
      {learns && !windows && <p className="soft">Trying small tasks while you are away works on Windows only for now.</p>}
      {learns && windows && <Row below={idle} title="Try small tasks when I’m away" text="It stops as soon as you are back, and never uses your chats." more="Only with a model that is loaded already, plugged in, with a cool card and the screen on, after 5 minutes without mouse and keyboard, shortly before the model would be unloaded anyway, and 10 minutes a day at most."><Switch on={tries} label="Try small tasks when I’m away" onChange={(on) => void saveSettings({ tries: on })} /></Row>}
      {learns && tries && fault && <Row title="The small tasks are off" text={`Your computer noted a fault of the graphics card or the hardware ${at(fault)}, or the computer went down while one was running. So the app tries nothing until you say so.`}><Button small onClick={() => void attempt(async () => set(await client.ask('learned.again')))}>Turn on again</Button></Row>}
      <h2 className="part">What it learned</h2>
      {steps.length > 0 && <div className="learnt">{steps.map((s, i) => (
        <article key={s.at + i}>
          <b>{first(KIND[s.kind])}, {WEIGHT[s.weight]}</b><span>{name(s.modelId)}, {at(s.at)}</span>
          <p className={s.state === 'back' ? 'undone' : ''}><span><Bars n={ORDER.indexOf(s.from)} of={4} />{EFFORT[s.from].name}</span><Icon name="right" /><span className="now"><Bars n={ORDER.indexOf(s.to)} of={4} />{EFFORT[s.to].name}</span></p>
          <small>{STATE[s.state]}</small>
        </article>))}</div>}
      {harder.length > 0 && <Row title="Harder than it looks" text={`${first(harder.map((k) => KIND[k]).join(', '))}. Such tasks had to be handed over often, so Auto takes them more seriously now.`} />}
      {!steps.length && !harder.length && <p className="soft">Nothing yet. It takes at least 8 answers of the same kind before anything changes.</p>}
      <Row title="What it has seen" text={`${many(answers, 'answer', 'answers')} and ${many(own, 'small task', 'small tasks')}. ${trying ? 'It is trying something right now.' : lastTry ? `The last time ${at(lastTry.at)}: ${name(lastTry.modelId)} solved ${lastTry.right} of ${lastTry.tasks}.` : 'It has not tried anything by itself yet.'} Old ones count less and less.`}>
        {(answers > 0 || own > 0 || steps.length > 0) && <Sure label="Forget" yes="Forget all of it" onYes={() => void attempt(async () => set(await client.ask('learned.forget')))} />}
      </Row>
    </Page>
  )
}
