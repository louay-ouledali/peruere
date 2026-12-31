import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, useIsPresent } from 'motion/react'
import { RESEARCH_SOURCES, type Begins, BRAND, SCHEDULE_LIMITS, wrongTimes, type Effort, type ModelAdvice, type PairOffer, type PermissionLevel, type Schedule, type ScheduleCard, type ScheduleInput, type ScheduleRun, type Session, type SessionKind, type ToolCall, type ResearchSize } from '@app/shared'
import { client } from '../lib/client.ts'
import { rightOf, rightsFor } from '../lib/kinds.ts'
import { NO_PRICE, plainName, useModels } from '../lib/models.ts'
import { SIZE } from '../lib/progress.ts'
import { folderName } from '../lib/project.ts'
import { attempt, go, into, notify, useApp, useParts } from '../lib/store.ts'
import { beginsText, momentText, whenText } from '../lib/times.ts'
import { Button, Choice, Page, Row, Sure, Switch } from '../ui/basics.tsx'
import { EFFORT } from '../ui/LockGrid.tsx'
import { usualWhen, WhenFields } from '../ui/When.tsx'
import { OpenOnly } from '../ui/Web.tsx'
import { Runs, Sheet } from './ScheduleDid.tsx'
import { AlsoWakes, BeginsFields, LacksDay, NightView, PromptTask, unfinished } from '../work/index.ts'

const STATE: Record<ScheduleRun['state'], string> = { waiting: 'Waits for its turn', running: 'Working on it', 'needs-you': 'Needs your answer', done: 'Done', failed: 'Did not work', stopped: 'Stopped', missed: 'Missed' }
const first = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)
/** What a schedule does next, in one line. */
function nextWords(s: Schedule): string {
  const r = s.runs[0]
  if (s.problem) return s.problem
  if (r && ['waiting', 'running', 'needs-you'].includes(r.state)) return r.state === 'waiting' && r.why ? `Waits. ${r.why}` : STATE[r.state]
  if (s.begins && s.on) return r ? `Last ran ${momentText(new Date(r.at), new Date())}` : 'Has not run yet'
  return s.next ? `Next ${momentText(new Date(s.next), new Date())}` : s.on ? 'No time is left' : r ? `Off. Last ran ${momentText(new Date(r.at), new Date())}` : 'Off'
}
/** What begins it: a time, or something that happens. */
const wakeText = (b: Begins, all: Schedule[]): string => { const service = b.kind === 'service' ? useApp.getState().services.find((x) => x.id === b.service) : undefined, news = b.kind === 'service' ? service?.watch?.find((w) => w.id === b.what)?.name : undefined; return beginsText(b, b.kind === 'after' ? all.find((x) => x.id === b.id)?.title : service ? `${news ? news.charAt(0).toLowerCase() + news.slice(1) : 'something new'} in ${service.name}` : undefined) }
const whenOf = (s: Schedule, all: Schedule[]): string => (s.begins ? wakeText(s.begins, all) : whenText(s.when, new Date()))
/** The other things that wake it, after the first one, in the same line. */
const alsoWords = (also: ScheduleInput['also'], all: Schedule[]): string => (also ?? []).map((b) => { const t = wakeText(b, all); return `. Also ${t.charAt(0).toLowerCase()}${t.slice(1)}` }).join('')
/** The commands that turning it on would allow to run by themselves. */
const commandsOf = (s: Pick<ScheduleInput, 'begins' | 'also'>): { command: string; folder: string; every: number }[] => [s.begins, ...s.also ?? []].flatMap((b) => (b?.kind === 'check' ? [b] : []))
const Commands = ({ s }: { s: Pick<ScheduleInput, 'begins' | 'also'> }): ReactNode => <>{commandsOf(s).map((c, i) => <div key={i} className="plan-command"><pre>{c.command}</pre><p>Every {c.every} minutes in <span className="path">{c.folder}</span></p></div>)}</>
/** Turning on one that runs a command is the user's yes to that command, so all of it is shown first. */
function useTurn({ s, label }: { s: Schedule; label: string }): { toggle: ReactNode; ask: ReactNode } {
  const [asked, setAsked] = useState(false), set = (on: boolean): void => { setAsked(false); void attempt(() => change(s.id, { on })) }
  return {
    toggle: <Switch label={label} on={s.on} onChange={(on) => (on && commandsOf(s).length ? setAsked(true) : set(on))} />,
    ask: asked && !s.on ? <div className="plan-allow"><p>Turned on, it runs this by itself:</p><Commands s={s} /><div className="ask-row"><Button small look="main" onClick={() => set(true)}>Turn it on</Button><Button small look="quiet" onClick={() => setAsked(false)}>Leave it off</Button></div></div> : null,
  }
}
/** The answer may be here before the news about it. */
const known = (s: Schedule): void => useApp.setState((x) => ({ schedules: x.schedules.some((o) => o.id === s.id) ? x.schedules.map((o) => (o.id === s.id ? s : o)) : [...x.schedules, s] }))
const change = async (id: string, what: Partial<ScheduleInput> & { on?: boolean }): Promise<void> => known(await client.ask('schedules.change', { id, ...what }))

/** What the new one begins with. The page is built anew for the form, so it can't be kept in it. */
let ready: Partial<ScheduleInput> | null = null
/** The same from another place, such as the store. */
export const beginWith = (from: Partial<ScheduleInput>): void => { ready = from; go('schedules', 'new') }

export function Schedules(): ReactNode {
  const { deep, schedules } = useParts('deep', 'schedules'), [id, page] = (deep ?? '').split('/'), one = schedules.find((s) => s.id === id)
  // It is gone, or was removed on the phone.
  // What bots do has no list of its own: it stands with each bot.
  // On the phone a page that slides away is still there for a moment, and has no say any more.
  const here = useIsPresent()
  useEffect(() => { if (here && deep !== 'new' && deep !== 'night' && !one) go('bots') }, [here, deep, one])
  if (deep === 'night') return <Page title="For the night" lead="Jobs that run one after the other while you sleep."><NightView /></Page>
  if (deep === 'new') return <Page title={ready?.remind ? 'New reminder' : ready?.botId ? 'Something to do' : 'New bot'}><Form {...(ready ? { start: ready } : {})} onSave={async (s) => { const made = await client.ask('schedules.add', s); known(made); go('bots', made.botId ?? null) }} onEnd={() => go('bots', ready?.botId ?? null)} save="Set it up" /></Page>
  if (one) return page ? <Page title={`Change “${one.title}”`}><Form start={one} id={one.id} onSave={async (s) => { await change(one.id, s); into(one.id) }} onEnd={() => into(one.id)} save="Save" /></Page> : <One s={one} />
  return null
}

function One({ s }: { s: Schedule }): ReactNode {
  const models = useModels(), others = useApp((x) => x.schedules), busy = s.runs.some((r) => ['waiting', 'running'].includes(r.state))
  const { toggle, ask } = useTurn({ s, label: 'On' })
  return (
    <Page title={s.title}>
      <Row title={`${whenOf(s, others)}${alsoWords(s.also, others)}`} text={<span className={s.problem ? 'failed' : ''}>{nextWords(s)}</span>}>{toggle}</Row>
      {ask}
      <div className="row plan-task"><div><h3>{s.remind ? 'What it says' : 'What it does'}</h3><p>{s.task}</p></div></div>
      {s.remind ? <Row title="Only a reminder" text="It shows you these words. No model is loaded for it." /> : <Row title={`${models.find((m) => m.id === s.modelId)?.name ?? 'The model is gone'}${s.pair ? ` with ${models.find((m) => m.id === s.pair!.light)?.name ?? plainName(s.pair.light)}` : ''}, ${EFFORT[s.effort].name.toLowerCase()}`} text={`${s.kind === 'work' ? (s.folder ? `Works in ${folderName(s.folder)}` : 'Uses pages and programs') : s.research ? 'Researches and writes a report' : 'Writes an answer'}${s.into === 'same' ? ', all in one chat' : ', in a new chat each time'}.`} />}
      <div className="row plan-acts"><Button small disabled={busy || !!s.problem} onClick={() => void attempt(() => client.ask('schedules.run', { id: s.id }))}>{s.remind ? 'Show it now' : 'Run now'}</Button><Button small onClick={() => into(`${s.id}/change`)}>Change</Button>
        <Sure quiet label="Remove" yes="Remove for good" onYes={() => void attempt(() => client.ask('schedules.remove', { id: s.id }))} /></div>
      <Runs s={s} states={STATE} />
      {!s.remind && <Sheet s={s} />}
    </Page>
  )
}

const WHERE: { value: SessionKind | 'research' | 'remind'; label: string }[] = [{ value: 'chat', label: 'Chat' }, { value: 'research', label: 'Research' }, { value: 'work', label: 'Work' }, { value: 'remind', label: 'Only remind me' }]
/** Everything about a schedule. The page and the card in a chat share it. */
/** `id`: the schedule itself, once it is there. `asked`: the AI offers it, and then only the clock can begin it. */
export function Form({ start, onSave, onEnd, save, id, asked }: { start?: Partial<ScheduleInput>; id?: string; asked?: boolean; onSave: (s: ScheduleInput) => Promise<void>; onEnd: () => void; save: string }): ReactNode {
  const { settings, bots } = useParts('settings', 'bots'), models = useModels()
  const [s, set] = useState<ScheduleInput>(() => {
    const base: ScheduleInput = { title: '', task: '', when: usualWhen(), kind: 'chat', folder: null, modelId: '', effort: 'low', permission: 'ask-risky', web: true, into: 'new', missed: 'run', research: null, pair: null, botId: null, begins: null, also: null, prompt: null, remind: null, quietly: null, rest: null, phone: null, most: null }
    // Only what can be set here. A schedule that is there has more to it.
    return { ...base, ...Object.fromEntries((Object.keys(base) as (keyof ScheduleInput)[]).flatMap((k) => (start?.[k] === undefined ? [] : [[k, k === 'modelId' && start[k] === 'none' ? '' : start[k]]]))) }
  })
  const [hard, setHard] = useState(false), [advice, setAdvice] = useState<ModelAdvice | null>(null), [busy, setBusy] = useState(false), [more, setMore] = useState(!!(start?.quietly || start?.rest || start?.phone || start?.most)), ntfy = useApp((x) => x.services.some((y) => y.id === 'ntfy' && y.state === 'on')), chosen = useRef(!!start?.modelId && start.modelId !== 'none'), [offers, setOffers] = useState<PairOffer[]>([])
  const put = (c: Partial<ScheduleInput>): void => set((x) => ({ ...x, ...c }))
  useEffect(() => {
    let here = true
    void attempt(async () => {
      const a = await client.ask('schedules.advice', { kind: s.kind, folder: !!s.folder, hard, ...(settings?.mainModelId ? { beside: settings.mainModelId } : {}) })
      if (!here) return
      setAdvice(a)
      // Until somebody chooses a model, the suggestion counts.
      if (!chosen.current && a.best) put({ modelId: a.best.modelId, effort: a.best.effort })
    })
    return () => { here = false }
  }, [s.kind, !!s.folder, hard])
  // Who could take the simple part. Asked again for each strong one.
  useEffect(() => { let on = true; setOffers([]); if (s.modelId && models.length > 1) client.ask('pair.offers', { modelId: s.modelId }).then((o) => { if (on) setOffers(o.filter((x) => !x.problem)) }, () => {}); return () => { on = false } }, [s.modelId, models.length])
  const pick = [advice?.best, ...(advice?.others ?? [])].find((p) => p?.modelId === s.modelId), best = advice?.best, gone = !!s.modelId && !models.some((m) => m.id === s.modelId)
  const about = !advice ? 'Looking at your models.' : gone ? 'This model is no longer there.' : best && s.modelId === best.modelId ? best.why : pick ? pick.why : s.modelId ? 'Your choice.' : 'There is no model yet that could do this.'
  const half = [s.begins, ...s.also ?? []].reduce<string | null>((found, b) => found ?? (b ? unfinished(b) : null), null)
  const missing = !s.task.trim() ? 'Write what it should do.' : half ?? (!s.begins && wrongTimes(s.when, new Date()) ? 'Look at the times once more.' : !s.remind && (!s.modelId || gone) ? 'Choose a model.' : null)
  const chosenOne = models.find((m) => m.id === s.modelId), away = chosenOne?.where !== 'here', unpriced = chosenOne?.where === 'cloud' && chosenOne.note === NO_PRICE
  const lid = (part: 'runs' | 'cost', words: string): void => { const n = Number(words.replace(',', '.')), next = { ...s.most, [part]: words && n > 0 ? (part === 'runs' ? Math.round(n) : n) : undefined }; put({ most: next.runs || next.cost ? next : null }) }
  const end = (): void => { const title = s.title.trim() || nameFor(s.task); setBusy(true); void attempt(() => onSave({ ...s, title, task: s.task.trim(), folder: s.kind === 'chat' ? null : s.folder, ...(s.remind && !s.modelId ? { modelId: 'none' } : {}) })).finally(() => setBusy(false)) }
  const folder = async (): Promise<void> => { const f = await window.bridge.pick('folder'); if (f) put({ folder: f }) }
  const rights = rightsFor(!!s.folder), right = rightOf(s.permission, !!s.folder)
  const chooseModel = (
      <Row title="Model" text={<>{about}{best && s.modelId !== best.modelId && <> <button type="button" className="link" onClick={() => { chosen.current = false; put({ modelId: best.modelId, effort: best.effort, pair: null }) }}>Take {best.name}</button></>}{advice?.lighter && <> {advice.lighter.name} from the store would do too: {advice.lighter.why} <button type="button" className="link" onClick={() => go('store')}>See it</button></>}</>}>
        <select className="field" aria-label="Model" value={gone ? '' : s.modelId} onChange={(e) => { chosen.current = true; put({ modelId: e.target.value, pair: null }) }}>
          {(gone || !s.modelId) && <option value="" disabled>Choose a model</option>}
          {[...new Set(models.map((m) => m.group))].map((g) => <optgroup key={g} label={g}>{models.filter((m) => m.group === g).map((m) => <option key={m.id} value={m.id}>{m.name}{m.id === best?.modelId ? ', suggested' : ''}</option>)}</optgroup>)}
        </select>
      </Row>
  )
  return (
    <form className="plan-form" onSubmit={(e) => { e.preventDefault(); if (missing) notify(missing); else end() }}>
      <div className="plan-field"><h3 id="task-of-schedule">{s.remind ? 'What should it remind you of?' : 'What should it do?'}</h3>{!s.prompt && <textarea className="field" aria-labelledby="task-of-schedule" rows={4} maxLength={SCHEDULE_LIMITS.task} value={s.task} placeholder={s.remind ? 'Call the dentist' : 'For example: look up the news about space travel since yesterday, and sum them up in ten lines.'} onChange={(e) => put({ task: e.target.value })} />}{!s.research && !s.remind && <PromptTask value={s.prompt} title={s.title} kind={s.kind} onChange={put} />}</div>
      <div className="plan-field"><h3>When</h3>{!asked && !s.remind && <BeginsFields value={s.begins} {...(id ? { id } : {})} onChange={(begins) => put({ begins, ...(begins?.kind === 'comment' ? { kind: 'work' as const, research: null } : {}) })} />}{!s.begins && <WhenFields when={s.when} onChange={(when) => put({ when })} />}{!s.remind && <LacksDay s={s} />}{!asked && !s.remind && <AlsoWakes value={s.also ?? []} {...(id ? { id } : {})} onChange={(all) => put({ also: all.length ? all : null, ...(all.some((b) => b.kind === 'comment') ? { kind: 'work' as const, research: null } : {}) })} />}</div>
      <Row title="How it works" text={s.remind ? 'It shows you these words at that time. No model is loaded for it.' : s.research ? 'It reads many pages and writes a report with its sources.' : s.kind === 'chat' ? 'It writes an answer, and may search the web.' : s.folder ? 'It uses the files and commands of this folder, pages in its browser, and programs.' : 'It uses pages in its browser and the programs of this computer.'}>
        <Choice name="plan-where" value={s.remind ? 'remind' : s.research ? 'research' : s.kind} options={WHERE} onChange={(v) => { const kind = v === 'research' || v === 'remind' ? 'chat' : v; put({ kind, remind: v === 'remind' ? true : null, ...(v === 'remind' ? { begins: null, also: null, prompt: null, quietly: null, rest: null, most: null } : {}), research: v === 'research' ? 'normal' : null, ...(v === 'research' ? { web: true } : {}) }); if (v === 'research') setHard(true) }} />
      </Row>
      {s.kind === 'work' && <Row title="Folder" text={s.folder ? <span className="path">{s.folder}</span> : 'Only needed for files and commands.'}>{s.folder && <Button small look="quiet" onClick={() => put({ folder: null })}>No folder</Button>}<Button small onClick={() => void attempt(folder)}>{s.folder ? 'Another one' : 'Choose a folder'}</Button></Row>}
      {s.research && <OpenOnly research />}
      {s.research && <Row title="How much it reads" text={`Up to ${RESEARCH_SOURCES[s.research]} pages each time.`}><Choice name="plan-size" value={s.research} options={(Object.keys(SIZE) as ResearchSize[]).map((value) => ({ value, label: SIZE[value] }))} onChange={(research) => put({ research })} /></Row>}
      {!s.remind && (!s.modelId || gone) && advice && chooseModel}
      {!s.remind && <div className="plan-more"><button type="button" aria-expanded={more} onClick={() => setMore(!more)}>{more ? 'Fewer choices' : 'More choices'}</button>{!more && s.modelId && !gone && <p>{models.find((m) => m.id === s.modelId)?.name} does it. {about}</p>}{more && <>
        {(bots.length > 1 || s.botId) && <Row title="Who does it" text={s.botId ? bots.find((b) => b.id === s.botId)?.line ?? '' : 'A new bot, with this name.'}><select className="field" aria-label="Who does it" value={s.botId ?? ''} onChange={(e) => { const b = bots.find((x) => x.id === e.target.value); put({ botId: !b || b === bots[0] ? null : b.id, ...(b && !b.tools.includes('web') ? { web: false, research: null } : {}) }) }}>{s.botId && !bots.some((b) => b.id === s.botId) && <option value={s.botId}>Somebody who is gone</option>}{!s.botId && <option value="">A new bot</option>}{bots.slice(1).filter((b) => b.on || b.id === s.botId).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}{s.botId && !id && <option value="">A new bot</option>}</select></Row>}
        <Row title="Name" text="How it is called in your lists."><input className="field" maxLength={SCHEDULE_LIMITS.title} value={s.title} placeholder={nameFor(s.task) || 'Morning news'} aria-label="Name" onChange={(e) => put({ title: e.target.value })} /></Row>
        <Row title="How hard it is" text="The suggestion for the model follows from it."><Choice name="plan-hard" value={hard ? 'hard' : 'easy'} options={[{ value: 'easy', label: 'Simple' }, { value: 'hard', label: 'Needs thinking' }]} onChange={(v) => setHard(v === 'hard')} /></Row>
        {s.modelId && !gone && chooseModel}
        <Row title="Effort" text={EFFORT[s.effort].hint}><select className="field" aria-label="Effort" value={s.effort} onChange={(e) => put({ effort: e.target.value as Effort })}>{(Object.keys(EFFORT) as Effort[]).map((e) => <option key={e} value={e}>{EFFORT[e].name}</option>)}</select></Row>
        {(offers.length > 0 || s.pair) && <Row title="Simple work" text={s.pair ? (s.pair.leaves === 'words' ? 'The light model does it, and the strong one sees no files and no pages.' : 'The light model does it.') : 'A light model can take it, next to the one above.'}><select className="field" aria-label="Who does the simple work" value={s.pair?.light ?? ''} onChange={(e) => { const o = offers.find((x) => x.modelId === e.target.value); put({ pair: o ? { light: o.modelId, leaves: s.pair?.leaves && o.leaves.includes(s.pair.leaves) ? s.pair.leaves : 'needed', limitUsd: s.pair?.limitUsd ?? null } : null }) }}><option value="">The same model</option>{s.pair && !offers.some((o) => o.modelId === s.pair!.light) && <option value={s.pair.light}>{models.find((m) => m.id === s.pair!.light)?.name ?? plainName(s.pair.light)}</option>}{offers.map((o) => <option key={o.modelId} value={o.modelId}>{o.name}</option>)}</select></Row>}
        {s.pair && offers.find((o) => o.modelId === s.pair!.light)?.here && <Row title="Only words leave this computer" text="The strong model gets the task, the plan and short reports, and no file or page word for word."><Switch label="Only words leave this computer" on={s.pair.leaves === 'words'} onChange={(on) => put({ pair: { ...s.pair!, leaves: on ? 'words' : 'needed' } })} /></Row>}
        {s.kind !== 'chat' && <Row title="What it may do alone" text={`${right.text} When it has to ask, it waits for you.`}><select className="field" aria-label="What it may do alone" value={right.level} onChange={(e) => put({ permission: e.target.value as PermissionLevel })}>{rights.map((r) => <option key={r.level} value={r.level}>{r.name}</option>)}</select></Row>}
        {!s.research && <Row title="Search the web" text="It may look things up."><Switch label="Search the web" on={s.web} onChange={(web) => put({ web })} /></Row>}
        <Row title="Only speak up when it matters" text="A run that ends without anything to tell you stays quiet."><Switch label="Only speak up when it matters" on={!!s.quietly} onChange={(on) => put({ quietly: on ? true : null })} /></Row>
        {!away && <Row title="Free the graphics card after each run" text="The model leaves the memory of this computer again, if this run loaded it."><Switch label="Free the graphics card after each run" on={!!s.rest} onChange={(on) => put({ rest: on ? true : null })} /></Row>}
        {(ntfy || s.phone) && <Row title="Send to my phone" text="What it tells you goes to your phone too, through ntfy."><Switch label="Send to my phone" on={!!s.phone} onChange={(on) => put({ phone: on ? true : null })} /></Row>}
        <Row title="At most" text={`For one day. Empty means no limit, and a run that has begun goes on to its end.${s.most?.cost && unpriced ? ' Nobody knows what this model costs, so only the number of runs counts.' : ''}`}><label className="begins-count"><input className="field" type="number" min={1} max={SCHEDULE_LIMITS.mostRuns} aria-label="Runs a day at most" value={s.most?.runs ?? ''} onChange={(e) => lid('runs', e.target.value)} />runs</label>{(away || s.most?.cost) && <label className="begins-count"><input className="field" type="number" min={0} step={0.1} max={SCHEDULE_LIMITS.mostCost} aria-label="Dollars a day at most" value={s.most?.cost ?? ''} onChange={(e) => lid('cost', e.target.value)} />dollars</label>}</Row>
        <Row title="Chats" text={s.into === 'same' ?'It remembers the runs before.' : 'Each run begins without what came before, which is faster.'}><Choice name="plan-into" value={s.into} options={[{ value: 'new', label: 'A new one each time' }, { value: 'same', label: 'All in one' }]} onChange={(v) => put({ into: v })} /></Row>
        {!s.begins && <Row title={`When ${BRAND.name} was closed`} text={s.missed === 'run' ? 'A missed run is done once, as soon as it is open again.' : 'A missed run is left out.'}><Choice name="plan-missed" value={s.missed} options={[{ value: 'run', label: 'Do it later' }, { value: 'skip', label: 'Leave it out' }]} onChange={(missed) => put({ missed })} /></Row>}
        {!s.begins && s.when.kind !== 'once' && <Row title="Last day" text="Without one it goes on until you turn it off."><input className="field day" type="date" aria-label="Last day" value={s.when.until ?? ''} onChange={(e) => { const { until: _, ...rest } = s.when; put({ when: (e.target.value ? { ...rest, until: e.target.value } : rest) as ScheduleInput['when'] }) }} /></Row>}
      </>}</div>}
      <div className="plan-end"><Button look="main" type="submit" disabled={busy}>{busy ? 'One moment' : save}</Button><Button look="quiet" disabled={busy} onClick={onEnd}>Cancel</Button></div>
    </form>
  )
}
/** The first words of the task, for somebody who gives it no name. */
function nameFor(task: string): string { const t = task.trim().split(/[.:;,\n]/)[0]!.trim(), cut = t.length > 40 ? t.slice(0, 40).replace(/\s+\S*$/, '').replace(/(\s+(a|an|the|and|or|of|for|to|in|on|at|by|with|from|about|since|my|your|our|that|which|is|are))+$/i, '') : t; return first(cut) }

/** The AI wants to set one up. The user sees all of it, and can change it first. */
/** What a new bot does by itself, in one line. */
export const doesWords = ({ schedule: s }: ScheduleCard): string => `${s.begins ? beginsText(s.begins) : whenText(s.when, new Date())}: ${s.task}`
export function ScheduleAsk({ session, call }: { session: Session; call: ToolCall }): ReactNode {
  const card = call.input as ScheduleCard, s = card.schedule, models = useModels(), [edit, setEdit] = useState(false), [sent, setSent] = useState(false), now = new Date()
  const answer = async (decision: 'once' | 'no', schedule?: ScheduleInput): Promise<void> => { setSent(true); try { await client.ask('tools.answer', { sessionId: session.id, callId: call.id, decision, ...(schedule ? { schedule } : {}) }) } catch (e) { setSent(false); throw e } }
  return (
    <motion.section className="ask plan-ask" aria-label="Question" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.18 }}>
      <h2>{edit ? s.title : card.old ? `Change the bot ${s.title}?` : `Set up the bot ${s.title}?`}</h2>
      {edit ? <Form start={s} asked save="Set it up" onEnd={() => setEdit(false)} onSave={(x) => answer('once', x)} /> : <>
        <dl>
          <dt>When</dt><dd>{s.begins ? beginsText(s.begins) : <>{whenText(s.when, now)}. The next one is {momentText(new Date(card.next!), now)}</>}.{s.begins?.kind === 'page' && ` ${s.begins.url}`}{s.quietly && ' It tells you only what matters.'}{s.rest && ' The model leaves the memory of this computer after each run.'}</dd>
          {!!s.also?.length && <><dt>Also</dt><dd>{s.also.map((b) => (b.kind === 'page' ? `When ${b.url} changes` : beginsText(b))).join('. ')}.</dd></>}
          {commandsOf(s).length > 0 && <><dt>Command</dt><dd><Commands s={s} /></dd></>}
          <dt>Task</dt><dd className="plan-words">{s.task}</dd>
          <dt>Model</dt><dd>{models.find((m) => m.id === s.modelId)?.name ?? s.modelId}{s.pair && ` with ${models.find((m) => m.id === s.pair!.light)?.name ?? plainName(s.pair.light)}`}, {EFFORT[s.effort].name.toLowerCase()}. {card.why}{card.lighter ? ` ${card.lighter.name} from the store would do too: ${card.lighter.why}` : ''}</dd>
          <dt>Where</dt><dd>{s.kind === 'work' ? `${s.folder ? `In the folder ${folderName(s.folder)}` : 'With pages and programs on this computer'}. ${rightOf(s.permission, !!s.folder).text}` : `${s.research ? `A research that reads up to ${RESEARCH_SOURCES[s.research]} pages. ` : ''}${s.into === 'same' ? 'All in one chat.' : 'In a new chat each time.'}`}</dd>
        </dl>
        <div className="ask-row"><Button look="main" disabled={sent} onClick={() => void attempt(() => answer('once'))}>{card.old ? 'Change it' : 'Set it up'}</Button>{!commandsOf(s).length && <Button disabled={sent} onClick={() => setEdit(true)}>Edit</Button>}<Button look="quiet" disabled={sent} onClick={() => void attempt(() => answer('no'))}>No</Button></div>
      </>}
    </motion.section>
  )
}
