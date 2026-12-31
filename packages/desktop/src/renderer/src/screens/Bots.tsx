import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useIsPresent } from 'motion/react'
import { BOT_LIMITS, BRAND, FACT_LENGTH, FIRST_BOT, SCHEDULE_LIMITS, type Bot, type BotInput, type BotTool, type Effort, type PermissionLevel, type Schedule, type VoicePack } from '@app/shared'
import { client } from '../lib/client.ts'
import { rightOf, rightsFor, serviceIcon } from '../lib/kinds.ts'
import { useModels } from '../lib/models.ts'
import { attempt, go, into, notify, up, useApp, useParts, ways } from '../lib/store.ts'
import { beginsText, momentText, whenText } from '../lib/times.ts'
import { Button, Choice, Page, Row, Sure, Switch } from '../ui/basics.tsx'
import { BotFace } from '../ui/BotFace.tsx'
import { PerchButton } from '../work/PerchButton.tsx'
import { Icon, IconButton, type IconName } from '../ui/Icons.tsx'
import { EFFORT } from '../ui/LockGrid.tsx'
import { Markdown } from '../ui/Markdown.tsx'
import { Ways } from '../ui/Shown.tsx'
import { Tiles } from '../ui/Tiles.tsx'
import { Week } from '../ui/Week.tsx'
import { Follows, LacksDay, OneFollowed, PromptList, ReadySchedules } from '../work/index.ts'
import { beginWith } from './Schedules.tsx'
import { StayOpen } from './Settings.tsx'
import { TimeField } from '../ui/TimeField.tsx'

export const TOOLS: Record<BotTool, { name: string; short: string; icon: IconName; text: string }> = {
  web: { name: 'Look things up on the web', short: 'Web', icon: 'globe', text: 'It searches and reads pages.' },
  day: { name: 'Look at your day', short: 'Your day', icon: 'sun', text: 'The dates, the weather and the headlines on your page Your day.' },
  work: { name: 'Work on this computer', short: 'Work', icon: 'screen', text: 'Files, commands, pages in its browser and programs, when it does work.' },
  schedules: { name: 'Do things by itself', short: 'By itself', icon: 'clock', text: 'It reminds you when you ask for it, and can offer to do something at set times. You say yes to each task.' },
  chats: { name: 'See your other chats', short: 'Chats', icon: 'chat', text: 'It can read old chats, begin new ones and change how its own chat is set.' },
  services: { name: 'Use your connected services', short: 'Services', icon: 'plug', text: 'Such as YouTube, in chats where you turned them on. You are asked before it changes or sends anything.' },
  notes: { name: 'Read your notes', short: 'Notes', icon: 'book', text: 'The pages you write under Notes. It can read them and change nothing.' },
}
const NEW: BotInput = { name: '', line: '', character: '', modelId: null, effort: null, speed: null, tools: ['web'], memory: 'shared', permission: 'ask-risky', quiet: null, reads: [] }
const words = (t: string): number => t.split(/\s+/).filter(Boolean).length
/** The answer may be here before the news about it. */
export const known = (b: Bot): void => useApp.setState((x) => ({ bots: x.bots.some((o) => o.id === b.id) ? x.bots.map((o) => (o.id === b.id ? b : o)) : [...x.bots, b] }))
const turn = async (b: Bot, on: boolean): Promise<void> => known(await client.ask('bots.turn', { id: b.id, on, mark: b.mark }))

/** What it does next or did last, in a few words: its next moment, what wakes it, or its line about itself. */
function nowOf(b: Bot, jobs: Schedule[]): { text: string; needs?: true } {
  const stuck = jobs.find((s) => s.on && s.problem), next = jobs.flatMap((s) => (s.on && s.next ? [s.next] : [])).sort()[0], wakes = jobs.find((s) => s.on && s.begins)
  return b.loaded ? { text: 'Read it before you turn it on', needs: true } : stuck ? { text: stuck.problem!, needs: true } : next ? { text: first(momentText(new Date(next), new Date())) } : wakes ? { text: beginsText(wakes.begins!) } : { text: b.line || 'Talks with you' }
}
const first = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)
const load = async (): Promise<void> => { const path = await window.bridge.pick('bot'); if (path) { const b = await client.ask('bots.load', { path }); known(b); into(b.id) } }
/** All bots: who they are and what they do next. The app's own voice stands last, because every chat is with it anyway. */
export function BotsPage(): ReactNode {
  // While the page slides away on the phone, it stays as it was.
  const here = useIsPresent(), stays = useRef<string | null>(null)
  const { deep: at, bots, schedules } = useParts('deep', 'bots', 'schedules')
  if (here) stays.current = at
  const deep = stays.current, [id, page, thing] = (deep ?? '').split('/'), one = bots.find((b) => b.id === id)
  useEffect(() => { if (here && deep && deep !== 'new' && deep !== 'add' && !one) up() }, [here, deep, one])
  if (deep === 'add') return <Add />
  if (deep === 'new') return <Page title="Make your own"><Form start={NEW} save="Make it" onEnd={up} onSave={async (b) => { const made = await client.ask('bots.add', b); known(made); into(made.id) }} /></Page>
  if (one && page === 'f' && thing) return <OneFollowed b={one} id={thing} />
  if (one) return page ? <Page title={`Change ${one.name}`}><Form start={one} first={one.id === FIRST_BOT} save="Save" onEnd={() => into(one.id)} onSave={async (b) => { known(await client.ask('bots.change', { id: one.id, ...(one.id === FIRST_BOT ? { character: b.character, speed: b.speed } : b) })); into(one.id) }} /></Page> : <One b={one} />
  const reminders = schedules.filter((s) => s.remind), timed = schedules.filter((s) => s.on && s.next)
  return (
    <Page>
      <div className="bots">
        {[...bots.slice(1), ...bots.slice(0, 1)].map((b) => { const now = nowOf(b, schedules.filter((s) => s.botId === b.id)); return (
          <section key={b.id} className={`bot-card ${b.on ? '' : 'off'}`} aria-label={b.name}>
            <button type="button" onClick={() => into(b.id)}><BotFace of={b} size={52} /><b>{b.name}</b><small className={now.needs ? 'failed' : ''}>{now.text}</small></button>
            <div className="bot-foot">{b.on ? <IconButton icon="chat" look="small" tip={`Write to ${b.name}`} onClick={() => ways.meet(b.id === FIRST_BOT ? null : b)} /> : <span />}{b.id !== FIRST_BOT && !b.loaded && <Switch label={`${b.name} is on`} on={b.on} onChange={(on) => void attempt(() => turn(b, on))} />}</div>
          </section>
        ) })}
        <section className="bot-card new" aria-label="New bot"><button type="button" onClick={() => into('add')}><span className="bot-face" style={{ width: 52, height: 52 }}><Icon name="plus" /></span><b>New bot</b></button></section>
      </div>
      {timed.length > 1 && <Week all={schedules} />}
      {reminders.length > 0 && <><h2 className="part">Reminders</h2>{reminders.map((s) => <Row key={s.id} title={s.title} text={s.next ? first(momentText(new Date(s.next), new Date())) : 'Off'}><IconButton icon="tune" look="small" tip="Change it" onClick={() => go('schedules', s.id)} /></Row>)}</>}
      {schedules.length > 0 && <StayOpen />}
      <h2 className="part">Prompts</h2>
      <p className="soft">Words you need again and again. Type / in an empty message box to use one.</p>
      <PromptList />
    </Page>
  )
}
/** Everything a new one can begin with: a wish in the user's own words, a ready one, or a form. */
function Add(): ReactNode {
  const [text, setText] = useState('')
  return (
    <Page title="New bot">
      <form className="shop-search plan-wish" onSubmit={(e) => { e.preventDefault(); beginWith({ task: text.trim() }) }}><input className="field" type="text" autoFocus maxLength={SCHEDULE_LIMITS.task} aria-label="What it should do for you" placeholder="What should it do for you? Such as: tell me when this page changes" value={text} onChange={(e) => setText(e.target.value)} /><Button look="main" type="submit">Go on</Button></form>
      <ReadySchedules onPick={beginWith} />
      <Ways small all={[
        { icon: 'chat', title: 'Make your own', text: 'Somebody to talk to, in their own way.', go: () => into('new') },
        { icon: 'clock', title: 'A reminder', text: 'A few words at a set time.', go: () => beginWith({ remind: true }) },
        { icon: 'moon', title: 'For the night', text: 'Jobs that run one after the other.', go: () => go('schedules', 'night') },
        !!ways.door && { icon: 'folder', title: 'From a file', text: 'It stays off until you have read it.', go: () => void attempt(load) },
      ]} />
    </Page>
  )
}

/** What one may be given, as switches with a sign. Below stands what the one under the pointer means. */
function Abilities({ on, onChange }: { on: BotTool[]; onChange: (all: BotTool[]) => void }): ReactNode {
  return <Tiles name="What it may do" kind="switch" wide={72} all={(Object.keys(TOOLS) as BotTool[]).map((t) => ({ id: t, name: TOOLS[t].short, full: `${TOOLS[t].name}.`, icon: TOOLS[t].icon, say: TOOLS[t].text, on: on.includes(t), act: () => onChange(on.includes(t) ? on.filter((x) => x !== t) : [...on, t]) }))} />
}

/** Which connected services it may read when nobody is there. */
export function Reads({ b }: { b: Bot }): ReactNode {
  const all = useApp((s) => s.services), on = all.filter((s) => s.state === 'on')
  // The list names every service, connected or not: an empty one has not been read yet.
  if (!b.tools.includes('services') || !all.length) return null
  return (
    <div className="bot-reads"><h2 className="part">What it may read alone</h2>
      {on.length ? <Tiles name="What it may read by itself" kind="switch" wide={84} rest="It only reads. Sending or changing something always needs you." all={on.map((s) => ({ id: s.id, name: s.name, icon: serviceIcon(s), say: b.reads.includes(s.id) ? 'It may read this.' : 'It can’t read this by itself.', on: b.reads.includes(s.id), act: () => void attempt(async () => known(await client.ask('bots.change', { id: b.id, reads: b.reads.includes(s.id) ? b.reads.filter((x) => x !== s.id) : [...b.reads, s.id] }))) }))} />
        : <div className="soft said"><span>Nothing is connected yet. With your mail and your calendar it can follow what is asked of you.</span><button type="button" className="link" onClick={() => go('services')}>Connect something</button></div>}
    </div>
  )
}
/** What it was taught, and a line to teach it more. */
function Knows({ b }: { b: Bot }): ReactNode {
  const facts = (useApp((s) => s.facts) ?? []).filter((f) => f.bot === b.id && f.state === 'kept'), [text, setText] = useState('')
  const teach = (): void => { const t = text.trim(); if (t) void attempt(async () => { await client.ask('memory.add', { text: t, bot: b.id }); setText(''); if (b.memory !== 'own') notify('It knows that now, and so do all others who share its memory.') }) }
  return (
    <><h2 className="part">What it remembers</h2>
      {facts.map((f) => <div key={f.id} className="bot-fact"><p>{f.text}</p><IconButton icon="remove" look="small" tip="Forget it" tipAt="to-left" onClick={() => void attempt(() => client.ask('memory.forget', { ids: [f.id] }))} /></div>)}
      <form className="shop-search bot-teach" onSubmit={(e) => { e.preventDefault(); teach() }}><input className="field" type="text" maxLength={FACT_LENGTH} aria-label={`Teach ${b.name} something`} placeholder="Teach it something" value={text} onChange={(e) => setText(e.target.value)} /><Button type="submit" disabled={!text.trim()}>Teach it</Button></form>
      <p className="soft fine">It also knows, in a few words, what came up in its earlier chats.{b.memory !== 'own' && <> It shares what the AI knows about you, under <button type="button" className="link" onClick={() => go('memory')}>Memory</button>.</>}</p></>
  )
}
function One({ b }: { b: Bot }): ReactNode {
  const [sure, setSure] = useState(false), [says, setSays] = useState(false), schedules = useApp((s) => s.schedules).filter((s) => s.botId === b.id), models = useModels(), main = b.id === FIRST_BOT
  const model = b.modelId ? models.find((m) => m.id === b.modelId)?.name ?? 'A model that is gone' : 'Any model', change = (): void => into(`${b.id}/change`)
  const save = async (): Promise<void> => { const path = await window.bridge.saveAs(`${b.name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Bot'}.md`); if (path) { await client.ask('bots.save', { id: b.id, path }); notify('Saved.') } }
  const goes = [schedules.length ? 'what it does by itself' : '', b.memory === 'own' ? 'what only it knows' : ''].filter(Boolean).join(' and ')
  return (
    <Page title={b.name} lead={b.line} sign={<BotFace of={b} size={44} />}>
      <div className="bot-bar">
        {b.loaded ? <Button look="main" onClick={() => void attempt(() => turn(b, true))}>I have read it, turn it on</Button> : b.on && <Button look="main" onClick={() => ways.meet(main ? null : b)}>Write to it</Button>}
        {!b.loaded && b.on && <PerchButton botId={b.id} />}
        <IconButton icon="rename" look="small" tip="Change it" onClick={change} />
        <IconButton icon="copy" look="small" tip="Make a copy" onClick={() => void attempt(async () => { const made = await client.ask('bots.copy', { id: b.id }); known(made); into(made.id) })} />
        {ways.door && <IconButton icon="download" look="small" tip="Save it as a file" onClick={() => void attempt(save)} />}
        {!main && <Sure quiet label="Delete it" icon="remove" onAsk={setSure} yes="Delete for good" onYes={() => void attempt(() => client.ask('bots.remove', { id: b.id }))} />}
        <span className="gap" />{!main && !b.loaded && <Switch label={`${b.name} is on`} on={b.on} onChange={(on) => void attempt(() => turn(b, on))} />}
      </div>
      {sure && <p className="soft">Its chats stay and go on with {BRAND.name}.{goes ? ` Deleted with it: ${goes}.` : ''}</p>}
      {b.loaded && <p className="soft">From a file. It has no tools, may only look, and keeps a memory of its own until you change that.</p>}
      {!b.loaded && <Follows b={b} />}
      {!main && !b.loaded && <><h2 className="part">What it does by itself</h2>
        {schedules.map((s) => { const busy = s.runs.some((r) => ['waiting', 'running'].includes(r.state)); return <Row key={s.id} title={s.title} text={s.problem ? <span className="failed">{s.problem}</span> : `${s.begins ? beginsText(s.begins) : whenText(s.when, new Date())}${s.on ? '' : '. Off'}`}>{s.runs.length || s.problem ? <IconButton icon="play" look="small" tip="Do it now" disabled={busy || !!s.problem} onClick={() => void attempt(() => client.ask('schedules.run', { id: s.id }))} /> : <Button small onClick={() => void attempt(() => client.ask('schedules.run', { id: s.id }))}>Try it now</Button>}<IconButton icon="tune" look="small" tip="Change it" tipAt="to-left" onClick={() => go('schedules', s.id)} /></Row> })}
        {schedules[0] && <LacksDay s={schedules.find((x) => x.begins?.kind === 'event') ?? schedules[0]} />}
        <button type="button" className="bot-more" onClick={() => beginWith({ botId: b.id })}><Icon name="plus" />{schedules.length ? 'Something else' : 'Give it something to do'}</button></>}
      {!main && !b.loaded && <Knows b={b} />}
      {!main && !b.loaded && <><h2 className="part">What it may do</h2><div className="bot-may"><Abilities on={b.tools} onChange={(tools) => void attempt(async () => known(await client.ask('bots.change', { id: b.id, tools })))} /></div>
        <Reads b={b} />
        <p className="bot-facts">{[...(b.tools.includes('work') ? [['shield', rightOf(b.permission, true).name] as const] : []), ['chip', model] as const, ['moon', b.quiet ? `Quiet from ${b.quiet.from} to ${b.quiet.to}` : 'No quiet hours'] as const].map(([icon, text]) => <button key={icon} type="button" title="Change it" onClick={change}><Icon name={icon} />{text}</button>)}</p></>}
      {(b.character || b.loaded) && <><h2 className="part"><button type="button" aria-expanded={says || !!b.loaded} onClick={() => setSays(!says)}>How it speaks</button></h2>{(says || b.loaded) && <div className="bot-says"><Markdown text={b.character} /></div>}</>}
    </Page>
  )
}

const PACES = [{ value: '', label: 'As set for all' }, { value: '0.85', label: 'Calm' }, { value: '1', label: 'Normal' }, { value: '1.15', label: 'Quick' }]
function Form({ start, first = false, save, onSave, onEnd }: { start: BotInput; first?: boolean; save: string; onSave: (b: BotInput) => Promise<void>; onEnd: () => void }): ReactNode {
  const models = useModels(), [b, set] = useState<BotInput>(() => ({ name: start.name, line: start.line, character: start.character, modelId: start.modelId, effort: start.effort, speed: start.speed, voiceId: start.voiceId ?? null, tools: start.tools, reads: start.reads, memory: start.memory, permission: start.permission, quiet: start.quiet })), [busy, setBusy] = useState(false)
  const [voices, setVoices] = useState<VoicePack[]>([])
  useEffect(() => { void attempt(async () => setVoices((await client.ask('talk.voices.list'))?.installed ?? [])) }, [])
  const put = (c: Partial<BotInput>): void => set((x) => ({ ...x, ...c })), used = words(b.character), works = b.tools.includes('work'), right = rightOf(b.permission, true), gone = !!b.modelId && !models.some((m) => m.id === b.modelId)
  const missing = !b.name.trim() ? 'Give it a name.' : used > BOT_LIMITS.words ? `Make its character shorter. ${BOT_LIMITS.words} words are the most.` : null
  return (
    <form className="plan-form" onSubmit={(e) => { e.preventDefault(); if (missing) return notify(missing); setBusy(true); void attempt(() => onSave({ ...b, name: b.name.trim(), line: b.line.trim(), character: b.character.trim() })).finally(() => setBusy(false)) }}>
      {!first && <Row title="Name" text="How you call it, also in a talk."><input className="field" maxLength={BOT_LIMITS.name} value={b.name} placeholder="Flint" aria-label="Name" onChange={(e) => put({ name: e.target.value })} /></Row>}
      {!first && <label className="plan-field"><h3>One line about it</h3><input className="field" maxLength={BOT_LIMITS.line} value={b.line} placeholder="Asks hard questions about an idea" onChange={(e) => put({ line: e.target.value })} /></label>}
      <label className="plan-field"><h3>How it speaks</h3><textarea className="field" rows={9} maxLength={BOT_LIMITS.letters} value={b.character} placeholder="You are curious and brief. You ask one question at a time." onChange={(e) => put({ character: e.target.value })} /><p className={used > BOT_LIMITS.words ? 'failed' : 'soft'}>{used} of {BOT_LIMITS.words} words. This is only a way of speaking. It gives no rights, whatever it says.</p></label>
      {!first && <>
        <Row title="Model" text={gone ? 'This model is no longer there.' : b.modelId ? 'Your choice.' : 'The app picks one for each task.'}><select className="field" aria-label="Model" value={gone ? '' : b.modelId ?? ''} onChange={(e) => put({ modelId: e.target.value || null })}><option value="">Auto</option>{[...new Set(models.map((m) => m.group))].map((g) => <optgroup key={g} label={g}>{models.filter((m) => m.group === g).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>)}</select></Row>
        <Row title="Effort" text={b.effort ? EFFORT[b.effort].hint : 'As much as the task needs.'}><select className="field" aria-label="Effort" value={b.effort ?? ''} onChange={(e) => put({ effort: (e.target.value || null) as Effort | null })}><option value="">Auto</option>{(Object.keys(EFFORT) as Effort[]).map((e) => <option key={e} value={e}>{EFFORT[e].name}</option>)}</select></Row>
      </>}
      {voices.length > 0 && <Row title="Voice" text={b.voiceId ? 'Its own, in talks and when it reads aloud.' : 'The one chosen for all.'}><select className="field" aria-label="Voice" value={voices.some((v) => v.id === b.voiceId) ? b.voiceId! : ''} onChange={(e) => put({ voiceId: e.target.value || null })}><option value="">As set for all</option>{voices.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select></Row>}
      <Row title="How fast it speaks" text="In a talk."><select className="field" aria-label="How fast it speaks" value={PACES.some((p) => p.value === String(b.speed ?? '')) ? String(b.speed ?? '') : ''} onChange={(e) => put({ speed: e.target.value ? Number(e.target.value) : null })}>{PACES.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Row>
      {!first && <>
        <h2 className="part">What it may do</h2>
        <div className="bot-may"><Abilities on={b.tools} onChange={(tools) => put({ tools })} /></div>
        {works && <Row title="What it may do alone" text={`${right.text} This is the most, also when a chat allows more.`}><select className="field" aria-label="What it may do alone" value={right.level} onChange={(e) => put({ permission: e.target.value as PermissionLevel })}>{rightsFor(true).map((r) => <option key={r.level} value={r.level}>{r.name}</option>)}</select></Row>}
        <Row title="Memory" text={b.memory === 'own' ? 'It knows only what you told it, and keeps that to itself.' : 'It shares what the AI knows about you.'}><Choice name="bot-memory" value={b.memory} options={[{ value: 'shared', label: 'Shared' }, { value: 'own', label: 'Its own' }]} onChange={(memory) => put({ memory })} /></Row>
        <Row title="Quiet hours" text={b.quiet ? 'What is due in that time waits until it is over.' : 'It may begin something by itself at any time.'}>{b.quiet && <><TimeField label="Quiet from" value={b.quiet.from} onChange={(from) => put({ quiet: { ...b.quiet!, from } })} /><TimeField label="Quiet to" value={b.quiet.to} onChange={(to) => put({ quiet: { ...b.quiet!, to } })} /></>}<Switch label="Quiet hours" on={!!b.quiet} onChange={(on) => put({ quiet: on ? { from: '22:00', to: '07:00' } : null })} /></Row>
      </>}
      <div className="row plan-acts"><Button look="main" type="submit" disabled={busy}>{save}</Button><Button look="quiet" onClick={onEnd}>Cancel</Button>{first && <Button look="quiet" onClick={() => put({ character: '' })}>As it came</Button>}</div>
    </form>
  )
}
