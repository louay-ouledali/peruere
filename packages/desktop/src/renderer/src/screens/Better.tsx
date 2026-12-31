import { useEffect, useState, type ReactNode } from 'react'
import { OPEN_LOOK, weekdayOf, dayOf, wholeWeb, type Better, type BetterState, type Difference, type Effort, type Measurement, type NumberKind, type Numbers, type Profile, type Profiles, type When } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes } from '../lib/format.ts'
import { useModels } from '../lib/models.ts'
import { attempt, into, notify, refreshEngines, up, useApp, useParts, ways, saveSettings } from '../lib/store.ts'
import { momentText, whenText } from '../lib/times.ts'
import { Button, Page, Row, Sure } from '../ui/basics.tsx'
import { Face } from '../ui/Face.tsx'
import { Ring } from '../ui/Ring.tsx'
import { DownloadRow } from '../ui/DownloadRow.tsx'
import { EFFORT } from '../ui/LockGrid.tsx'
import { OpenOnly } from '../ui/Web.tsx'
import { LearnedPage, learnedLine, useLearned } from './Learned.tsx'
import { Ways } from '../ui/Shown.tsx'
import { usualWhen, WhenFields, whenWords } from '../ui/When.tsx'
import { useClash } from '../ui/Clash.tsx'

/** The answer may be here before the news about it. */
const hold = async (ask: Promise<BetterState>): Promise<void> => useApp.setState({ better: await ask })
const holdProfiles = async (ask: Promise<Profiles>): Promise<void> => useApp.setState({ profiles: await ask })
const at = (iso: string): string => momentText(new Date(iso), new Date())
const first = (t: string): string => t.charAt(0).toUpperCase() + t.slice(1)

/** Setting profiles, measuring them, and looking for something better. */
export function BetterPage(): ReactNode {
  const cannot = useClash('better')
  const { deep, profiles, better, settings } = useParts('deep', 'profiles', 'better', 'settings'), [topic, id, page] = (deep ?? '').split('/')
  const profile = topic === 'profiles' && id ? profiles?.all.find((p) => p.id === id) : undefined, found = topic === 'found' && id ? better?.look.found.find((b) => b.id === id) : undefined, result = topic === 'measure' && id ? better?.measured.find((m) => m.id === id) : undefined
  const ready = !!profiles && !!better && !!settings, [learned] = useLearned()
  // It is gone, or was removed on the phone.
  useEffect(() => { if (ready && id && !profile && !found && !result) up() }, [ready, id, profile, found, result])
  useEffect(() => { void client.ask('profiles.list').then((p) => useApp.setState({ profiles: p }), () => {}); void client.ask('better.get').then((b) => useApp.setState({ better: b }), () => {}) }, [])
  if (!ready) return null
  if (profile) return page === 'compare' ? <Compare p={profile} all={profiles.all} /> : <One key={profile.id} p={profile} all={profiles.all} waiting={profiles.waiting} />
  if (found) return <Suggestion b={found} state={better} />
  if (result) return <Page title={sides(result)} lead={`${result.a.model}, ${at(result.at)}.`}><Result m={result} plain={settings.level === 'vibe'} /></Page>
  if (topic === 'profiles') return <List profiles={profiles} />
  if (topic === 'measure') return <Measure state={better} profiles={profiles.all} />
  if (topic === 'found') return <Found state={better} />
  if (topic === 'learned') return <LearnedPage />
  const used = profiles.all[0]!, last = better.measured[0], n = better.look.found.length, next = profiles.waiting && profiles.all.find((p) => p.id === profiles.waiting)
  return (
    <Page lead="Find the settings that suit your computer best. Nothing changes until you say yes.">
      <Now state={better} plain={settings.level === 'vibe'} />
      {cannot}
      {profiles.back && <Row title="Last change" text={`${profiles.back.what} Taken over ${at(profiles.back.at)}.`}><Button small onClick={() => void attempt(() => holdProfiles(client.ask('profiles.back')))}>Take it back</Button></Row>}
      <Ways all={[
        { sign: <Face of={used.picture} size={40} />, title: 'Profile', text: next ? `${used.name}. ${next.name} is used as soon as the answer is finished.` : `${used.name}. A profile holds all settings, and you can have several.`, go: () => into('profiles') },
        { icon: 'gauge', title: 'Measure', calls: !!better.problem && better.problemOf !== 'look', text: better.problem && better.problemOf !== 'look' ? better.problem : last ? last.summary : 'See how fast and how good a model is with your settings.', go: () => into('measure') },
        { icon: 'rise', title: 'Learning', text: learnedLine(learned, settings.learns), go: () => into('learned') },
        { icon: 'bulb', title: 'Something better', calls: n > 0 || (!!better.problem && better.problemOf === 'look'), text: better.problem && better.problemOf === 'look' ? better.problem : n ? `${n === 1 ? '1 suggestion' : `${n} suggestions`}${better.look.lastAt ? `, looked ${at(better.look.lastAt)}` : ''}.` : better.look.lastAt ? `Nothing new was found ${at(better.look.lastAt)}.` : 'Newer engines, models and settings. You decide about each one.', go: () => into('found') },
      ]} />
    </Page>
  )
}

const DOES = { measure: 'Measuring', trial: 'Trying a change', look: 'Looking for something better' }
/** What runs right now, or the trial that waits for a yes or no. */
function Now({ state: { job, trial }, plain, only }: { state: BetterState; plain?: boolean; only?: 'look' | 'measure' }): ReactNode {
  const [busy, setBusy] = useState(false), act = (ask: () => Promise<BetterState>): void => { setBusy(true); void attempt(() => hold(ask())).finally(() => setBusy(false)) }
  if (job && (!only || only === job.kind)) return (
    <div className="download better-now">
      <Ring size={32} label={DOES[job.kind]} part={job.done / Math.max(1, job.of)} />
      <div><h3>{DOES[job.kind]}</h3><p role="status">{job.step}.</p>{job.kind === 'trial' && trial && <p>{trial.what}</p>}</div>
      <div className="row-side"><Button small disabled={busy} onClick={() => act(() => client.ask('better.stop'))}>Stop</Button></div>
    </div>
  )
  if (only || !trial || trial.state === 'running') return null
  if (trial.state === 'failed') return <div className="better-trial"><h3>The trial did not work</h3><p>{trial.what}</p><p className="failed">{trial.why}</p><div className="row-side"><Button small disabled={busy} onClick={() => act(() => client.ask('trial.drop'))}>All right</Button></div></div>
  return (
    <div className="better-trial">
      <h3>The trial is finished</h3><p>{trial.what}</p><p className="better-sum">{trial.measurement?.summary}</p>
      <div className="row-side"><Button small look="main" disabled={busy || !!job} onClick={() => act(() => client.ask('trial.keep'))}>Keep it</Button><Button small disabled={busy} onClick={() => act(() => client.ask('trial.drop'))}>Don’t keep it</Button>{!plain && trial.measurement && <Button small look="quiet" onClick={() => into(`measure/${trial.measurement!.id}`)}>See the numbers</Button>}</div>
    </div>
  )
}

const listed = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0] ?? '')
const about = (p: Profile, waiting: string | null): string => [p.inUse ? 'In use.' : waiting === p.id ? 'Used as soon as the answer is finished.' : '', p.missing.length ? `Not on your computer: ${listed(p.missing)}.` : ''].filter(Boolean).join(' ')

function List({ profiles: { all, waiting } }: { profiles: Profiles }): ReactNode {
  const { engines } = useParts('engines'), [left, setLeft] = useState<{ id: string; name: string; left: string[] } | null>(null), [sure, setSure] = useState<string | null>(null)
  const read = (): void => void attempt(async () => {
    const path = await window.bridge.pick('profile')
    if (!path) return
    const r = await client.ask('profiles.read', { path })
    await holdProfiles(client.ask('profiles.list'))
    setLeft({ id: r.profile.id, name: r.profile.name, left: r.left })
  })
  return (
    <Page title="Profiles" lead="A profile keeps how the app is tuned: the engine, the models and their settings. It holds no keys, no chats and no permissions.">
      {all.length > 1 && <AtStart all={all} />}
      {all.map((p) => <Row key={p.id} sign={<Face of={p.picture} />} title={p.name} text={about(p, waiting) || `Changed ${at(p.changedAt)}.`} open={() => into(`profiles/${p.id}`)} />)}
      {ways.door && <Row title="From another computer" text="Read a profile that was saved as a file. It is added here and not used yet."><Button small onClick={read}>Read from a file</Button></Row>}
      {left && <div className="better-read" role="status"><p>{left.name} was added. {left.left.length ? 'This was left out:' : 'Everything in it was taken over.'}</p>{left.left.length > 0 && <ul>{left.left.map((t) => <li key={t}>{t}</li>)}</ul>}</div>}
      {engines.installed.length + engines.special.length > 1 && <>
        <h2 className="part">Engines on your computer</h2>
        {[...engines.installed, ...engines.special].map((e) => <Row key={e.id} title={`${e.engine} ${e.version}`} text={sure === e.id ? 'Its files are deleted, if the app downloaded it.' : undefined}>
          <Sure quiet label="Remove" onAsk={(o) => setSure(o ? e.id : null)} yes="Remove for good" onYes={() => { void attempt(async () => { await client.ask('engines.remove', { id: e.id }); await refreshEngines() }) }} />
        </Row>)}
      </>}
    </Page>
  )
}

/** Which one the program begins with. */
function AtStart({ all }: { all: Profile[] }): ReactNode {
  const now = useApp((s) => s.settings?.beginWith ?? 'ask')
  return <Row title="At the start" text="With two profiles or more, the program can ask you, or begin with one right away."><select className="field" aria-label="At the start" value={now === 'last' || all.some((p) => p.id === now) ? now : 'ask'} onChange={(e) => void saveSettings({ beginWith: e.target.value })}><option value="ask">Ask me</option><option value="last">The one I used last</option>{all.map((p) => <option key={p.id} value={p.id}>Always {p.name}</option>)}</select></Row>
}
/** A name for a profile, in one line. */
function Naming({ start, word, onSave, onEnd }: { start: string; word: string; onSave: (name: string) => Promise<void>; onEnd: () => void }): ReactNode {
  const [name, setName] = useState(start), [busy, setBusy] = useState(false)
  return (
    <form className="web-own better-name" onSubmit={(e) => { e.preventDefault(); if (name.trim() && !busy) { setBusy(true); void attempt(() => onSave(name.trim())).finally(() => setBusy(false)) } }}>
      <input className="field" aria-label="Name" autoFocus maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
      <Button small look="main" type="submit" disabled={busy || !name.trim()}>{word}</Button><Button small look="quiet" onClick={onEnd}>Cancel</Button>
    </form>
  )
}

function One({ p, all, waiting }: { p: Profile; all: Profile[]; waiting: string | null }): ReactNode {
  const [form, setForm] = useState<'name' | 'copy' | null>(null), [sure, setSure] = useState(false)
  const list = (): Promise<void> => holdProfiles(client.ask('profiles.list')), end = (): void => setForm(null)
  const save = (): void => void attempt(async () => { const path = await window.bridge.saveAs(`${p.name.replace(/[\\/:*?"<>|]/g, ' ').trim() || 'Profile'}.json`); if (path) { await client.ask('profiles.save', { id: p.id, path }); notify('Saved.') } })
  const waits = waiting === p.id
  return (
    <Page title={p.name} lead={p.missing.length ? `Not on your computer: ${listed(p.missing)}. The app does without ${p.missing.length === 1 ? 'it' : 'them'} until ${p.missing.length === 1 ? 'it is' : 'they are'} here.` : undefined}>
      <Row title={p.inUse ? 'In use' : waits ? 'Used in a moment' : 'Not in use'} text={p.inUse ? 'What you change in the settings goes into this profile.' : waits ? 'It waits until the answer is finished.' : 'Your settings change to the ones of this profile. The one you use now stays as it is.'}>
        {!p.inUse && (waits ? <Button small onClick={() => void attempt(() => holdProfiles(client.ask('profiles.use', { id: all[0]!.id })))}>Don’t change</Button> : <Button small look="main" onClick={() => void attempt(() => holdProfiles(client.ask('profiles.use', { id: p.id })))}>Use it</Button>)}
      </Row>
      {all.length > 1 && <Row title="Compare" text="See what is different in another profile." open={() => into(`profiles/${p.id}/compare`)} />}
      <Row title="Copy" text="To try something without losing how it is now."><Button small onClick={() => setForm('copy')}>Copy it</Button></Row>
      {form === 'copy' && <Naming start={`Copy of ${p.name}`.slice(0, 60)} word="Copy it" onEnd={end} onSave={async (name) => { const made = await client.ask('profiles.copy', { id: p.id, name }); await list(); into(`profiles/${made.id}`) }} />}
      <Row sign={<Face of={p.picture} />} title="Picture" text="Drawn by chance, in the colours of your theme."><Button small onClick={() => void attempt(async () => { await client.ask('profiles.picture', { id: p.id }); await list() })}>Draw another one</Button></Row>
      <Row title="Name" text={p.name}><Button small onClick={() => setForm('name')}>Rename</Button></Row>
      {form === 'name' && <Naming start={p.name} word="Save" onEnd={end} onSave={async (name) => { await client.ask('profiles.rename', { id: p.id, name }); await list(); end() }} />}
      {ways.door && <Row title="Save as a file" text="For another computer. Models are in it only by name."><Button small onClick={save}>Save</Button></Row>}
      {!p.inUse && <Row title="Remove" text={sure ? 'It can’t be brought back.' : 'Your models and engines stay.'}><Sure label="Remove" onAsk={setSure} yes="Remove for good" onYes={() => void attempt(async () => { await holdProfiles(client.ask('profiles.remove', { id: p.id })) })} /></Row>}
    </Page>
  )
}

function Compare({ p, all }: { p: Profile; all: Profile[] }): ReactNode {
  const others = all.filter((o) => o.id !== p.id), [id, setId] = useState(others[0]?.id ?? ''), other = others.find((o) => o.id === id) ?? others[0], [lines, setLines] = useState<Difference[] | null>(null)
  useEffect(() => { let here = true; setLines(null); if (other) void attempt(async () => { const d = await client.ask('profiles.compare', { a: p.id, b: other.id }); if (here) setLines(d) }); return () => { here = false } }, [p.id, p.changedAt, other?.id, other?.changedAt])
  if (!other) return <Page title="Compare"><p className="soft">There is no other profile.</p></Page>
  return (
    <Page title={`Compare ${p.name}`}>
      <Row title="With"><select className="field" aria-label="Other profile" value={other.id} onChange={(e) => setId(e.target.value)}>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Row>
      {lines && (lines.length ? <Table head={['', p.name, other.name]} rows={lines.map((l) => [l.what, l.a, l.b])} /> : <p className="soft better-same">Both are the same.</p>)}
    </Page>
  )
}
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }): ReactNode {
  return <table className="better-table"><thead><tr>{head.map((h, i) => (h ? <th key={i} scope="col">{h}</th> : <td key={i} />))}</tr></thead><tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, k) => (k ? <td key={k}>{c}</td> : <th key={k} scope="row">{c}</th>))}</tr>)}</tbody></table>
}

const sides = (m: Measurement): string => (!m.b ? m.a.profile : m.a.profile !== m.b.profile ? `${m.a.profile} and ${m.b.profile}` : `${m.a.model} and ${m.b.model}`)
const KINDS: Record<NumberKind, string> = { firstWordMs: 'Wait for the first word', read: 'Reads, tokens per second', write: 'Writes, tokens per second', lowestRam: 'Least free RAM', hottest: 'Hottest the card got', right: 'Small tasks solved' }
const VERDICT = { better: 'Better', worse: 'Worse', same: 'The same', unknown: 'Not known' }
const shown = (kind: NumberKind, n: number | null, tasks: number): string => (n === null ? 'Not known' : kind === 'firstWordMs' ? `${(n / 1_000).toFixed(1)} seconds` : kind === 'lowestRam' ? bytes(n) : kind === 'hottest' ? `${Math.round(n)} °C` : kind === 'right' ? `${Math.round(n * 10) / 10} of ${tasks}` : n >= 100 ? Math.round(n).toLocaleString('en-US') : n.toFixed(1))
/** The sentence first, and the numbers below it for those who want them. */
function Result({ m, plain }: { m: Measurement; plain: boolean }): ReactNode {
  const one = m.runs[0]!, kinds = Object.keys(KINDS) as NumberKind[], wrong = (n: Numbers | undefined): string => (n?.wrong.length ? listed(n.wrong.map((w, i) => (i ? w.charAt(0).toLowerCase() + w.slice(1) : w))) : 'none')
  const names = m.b && (m.a.profile !== m.b.profile ? [m.a.profile, m.b.profile] : [m.a.model, m.b.model])
  return (
    <>
      <p className="better-sum">{m.summary}</p>
      {!plain && <>
        {m.compared ? <Table head={['', ...names!, 'Result']} rows={m.compared.map((c) => [KINDS[c.kind], shown(c.kind, c.before, one.tasks), shown(c.kind, c.after, one.tasks), VERDICT[c.verdict]])} /> : <Table head={[]} rows={kinds.map((k) => [KINDS[k], shown(k, one[k], one.tasks)])} />}
        <p className="soft better-fine">{m.runs.length > 1 ? `Tasks it got wrong: ${wrong(one)} at first, ${wrong(m.runs[1])} with the other. The first one ran twice, and a difference smaller than the one between those two runs counts as the same.` : one.wrong.length ? `Tasks it got wrong: ${wrong(one)}.` : 'It solved all the small tasks.'} Engine {m.a.engine}{m.b && m.b.engine !== m.a.engine ? ` and ${m.b.engine}` : ''}.</p>
      </>}
    </>
  )
}

function Measure({ state, profiles }: { state: BetterState; profiles: Profile[] }): ReactNode {
  const { models, settings } = useParts('models', 'settings'), [model, setModel] = useState<string | null>(null), [one, setOne] = useState<string | null>(null), [two, setTwo] = useState(''), [busy, setBusy] = useState(false), [all, setAll] = useState(false)
  const modelId = models.find((m) => m.id === (model ?? settings?.mainModelId))?.id ?? models[0]?.id, profileId = profiles.find((p) => p.id === one)?.id ?? profiles[0]!.id, against = two !== profileId && profiles.some((p) => p.id === two) ? two : ''
  const plain = settings?.level === 'vibe', last = state.measured[0], rest = state.measured.slice(1, all ? undefined : 6)
  const start = (): void => { setBusy(true); void attempt(() => hold(client.ask('measure.start', { modelId: modelId!, profileId, ...(against ? { against } : {}) }))).finally(() => setBusy(false)) }
  return (
    <Page title="Measure" lead="The model reads a long text and solves small tasks. It takes some minutes and uses the model fully, so other programs may be slower. A message from you ends it.">
      {!models.length ? <p className="soft">There is no model on your computer yet. One that runs elsewhere can’t be measured here.</p> : <>
        <Row title="Model"><select className="field" aria-label="Model" value={modelId} onChange={(e) => setModel(e.target.value)}>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Row>
        <Row title="Profile"><select className="field" aria-label="Profile" value={profileId} onChange={(e) => setOne(e.target.value)}>{profiles.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Row>
        {profiles.length > 1 && <Row title="Compare with" text="Then it runs three times, so chance doesn’t decide."><select className="field" aria-label="Compare with" value={against} onChange={(e) => setTwo(e.target.value)}><option value="">Nothing</option>{profiles.filter((p) => p.id !== profileId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Row>}
        {state.job?.kind === 'measure' ? <Now state={state} only="measure" /> : <div className="row plan-acts"><Button look="main" disabled={busy || !!state.job} onClick={start}>Start</Button>{state.job && <span className="soft">Something else is running.</span>}</div>}
      </>}
      {state.problem && state.problemOf !== 'look' && <p className="failed better-problem" role="status">{state.problem}</p>}
      {last && state.job?.kind !== 'measure' && <><h2 className="part">Last result</h2><p className="soft better-of">{sides(last)}{sides(last).includes(last.a.model) ? '' : `, ${last.a.model}`}, {at(last.at)}</p><Result m={last} plain={plain} /></>}
      {rest.length > 0 && <><h2 className="part">Earlier</h2>{rest.map((m) => <Row key={m.id} title={`${sides(m)}, ${at(m.at)}`} text={m.summary}>{!plain && <Button small onClick={() => into(`measure/${m.id}`)}>Open</Button>}</Row>)}{state.measured.length > rest.length + 1 && <p><button type="button" className="link alone" onClick={() => setAll(true)}>Show all {state.measured.length}</button></p>}</>}
    </Page>
  )
}

const weekly = (): When => { const w = usualWhen(); return w.kind === 'days' ? { kind: 'weeks', every: 1, start: w.start, times: w.times, weekdays: [weekdayOf(dayOf(new Date()))] } : w }
function Found({ state }: { state: BetterState }): ReactNode {
  const { settings } = useParts('settings'), models = useModels(), { look, job } = state, [model, setModel] = useState<string | null>(look.plan?.modelId ?? null), [effort, setEffort] = useState<Effort>(look.plan?.effort ?? 'low'), [when, setWhen] = useState<When | null>(null), [busy, setBusy] = useState(false)
  const modelId = models.find((m) => m.id === (model ?? settings?.mainModelId))?.id ?? models[0]?.id
  const act = (ask: () => Promise<BetterState>): void => { setBusy(true); void attempt(async () => { await hold(ask()); setWhen(null) }).finally(() => setBusy(false)) }
  const wide = useApp((s) => !s.web || !!wholeWeb(s.web))
  // While no search is connected the line above says it already.
  const notes = look.notes.filter((n) => wide || n !== OPEN_LOOK)
  const planned = look.plan && models.find((m) => m.id === look.plan!.modelId)
  return (
    <Page title="Something better" lead="These are suggestions. Nothing is downloaded or changed until you press a button.">
      {look.found.map((b) => <Row key={b.id} title={b.title} text={b.taken ? 'You took this over.' : b.what} open={() => into(`found/${b.id}`)} />)}
      {!look.found.length && <p className="soft better-same">{look.lastAt ? `Nothing new was found ${at(look.lastAt)}.` : 'The app has not looked yet.'}</p>}
      <h2 className="part">How it looks for them</h2>
      <OpenOnly look />
      {notes.length > 0 && <div className="better-read"><p>From the last time:</p><ul>{notes.map((t) => <li key={t}>{t}</li>)}</ul></div>}
      {!models.length ? <p className="soft">A model is needed to look. Download or connect one first.</p> : <>
        <Row title="Who looks" text="This model reads the news about engines, models and settings.">
          <select className="field" aria-label="Model" value={modelId} onChange={(e) => setModel(e.target.value)}>{models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
        </Row>
        {settings?.level !== 'vibe' && <Row title="How much it thinks"><select className="field" aria-label="How much it thinks" value={effort} onChange={(e) => setEffort(e.target.value as Effort)}>{(Object.keys(EFFORT) as Effort[]).map((e) => <option key={e} value={e}>{EFFORT[e].name}</option>)}</select></Row>}
        {job?.kind === 'look' ? <Now state={state} only="look" /> : <Row title="Is there something new?" text={look.lastAt ? `Last looked ${at(look.lastAt)}.` : undefined}><Button small look="main" disabled={busy || !!job} onClick={() => act(() => client.ask('look.start', { modelId: modelId!, effort }))}>Look now</Button></Row>}
        {state.problem && state.problemOf === 'look' && <p className="failed better-problem" role="status">{state.problem}</p>}
        <Row title="Look by itself" text={look.plan ? `${first(whenText(look.plan.when, new Date()))}, with ${planned?.name ?? 'a model that is gone'}.${look.next ? ` Next ${at(look.next)}.` : ''}` : 'Off. It only looks when you ask.'}>
          {!when && <><Button small onClick={() => setWhen(look.plan?.when ?? weekly())}>{look.plan ? 'Change' : 'Set it up'}</Button>{look.plan && <Button small look="quiet" disabled={busy} onClick={() => act(() => client.ask('look.plan', { plan: null }))}>Turn it off</Button>}</>}
        </Row>
        {when && <div className="better-plan"><WhenFields when={when} onChange={setWhen} /><p className="soft">It uses the model you chose above, while the app is open.</p><div className="row-side"><Button small look="main" disabled={busy || whenWords(when).wrong} onClick={() => act(() => client.ask('look.plan', { plan: { when, modelId: modelId!, effort } }))}>Save</Button><Button small look="quiet" onClick={() => setWhen(null)}>Cancel</Button></div></div>}
      </>}
    </Page>
  )
}

/** Where its download is listed. */
const loadId = (b: Better): string | undefined => (!b.get ? undefined : 'engineId' in b.get ? b.get.engineId : 'modelId' in b.get ? b.get.modelId : b.change?.kind === 'model' ? b.change.modelId : undefined)
const day = (d: string): string => new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
function Suggestion({ b, state }: { b: Better; state: BetterState }): ReactNode {
  const id = loadId(b), download = useApp((s) => (id ? s.downloads[id] : undefined)), [busy, setBusy] = useState(false), act = (run: () => Promise<unknown>): void => { setBusy(true); void attempt(run).finally(() => setBusy(false)) }
  const beside = b.change?.kind === 'model' && b.change.as === 'strong'
  const moving = download && download.state !== 'done', part = (name: string, text: ReactNode): ReactNode => <div className="better-part"><h3>{name}</h3><div>{text}</div></div>
  const waits = state.job ? 'Something else is running. Try it when that is finished.' : state.trial?.state === 'ready' ? 'Another trial waits for your yes or no first.' : ''
  return (
    <Page title={b.title}>
      {part('What changes', <p>{b.what}</p>)}
      {part('Why', <p>{b.why}</p>)}
      {part('What it may bring', <><p>{b.brings}</p>{b.kind !== 'idea' && <p className="better-note">This is an expectation, not a measurement.</p>}</>)}
      {part('What can go wrong', <p>{b.risk}</p>)}
      {(b.licence || b.kind !== 'setting') && part('Licence', <p>{b.licence ?? 'None is named.'}</p>)}
      {part('Where it is from', b.sources.length ? <ul className="better-sources">{b.sources.map((s) => <li key={s.url}><a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> <span>{URL.canParse(s.url) ? `${new URL(s.url).hostname}, ` : ''}{s.date ? day(s.date) : 'no date is named'}</span>{s.quote && <q>{s.quote}</q>}</li>)}</ul> : <p>From the numbers of your computer.</p>)}
      {moving && <DownloadRow d={download} />}
      <div className="better-acts">
        {b.kind !== 'idea' && b.get && !moving && <Button look="main" disabled={busy} onClick={() => act(() => client.ask('downloads.start', b.get!))}>Download{b.bytes ? ` ${bytes(b.bytes)}` : ''}</Button>}
        {b.change && !beside && !b.get && !b.taken && <Button look="main" disabled={busy || !!waits} onClick={() => act(async () => { await hold(client.ask('trial.start', { change: b.change! })); useApp.setState({ deep: null }) })}>Try it</Button>}
        <Button look={b.kind === 'idea' || b.taken ? 'plain' : 'quiet'} disabled={busy} onClick={() => act(() => hold(client.ask('look.drop', { id: b.id })))}>Put away</Button>
      </div>
      <p className="soft better-fine">{b.taken ? 'You took this over.' : b.kind === 'idea' ? 'The app can’t try this. You can read about it at the link.' : beside ? (b.get ? 'After the download it is there for hard tasks. Your main model stays the same.' : 'It is on your computer now, for hard tasks. Your main model stays the same.') : b.get ? 'After the download you can try it. Your settings stay as they are.' : waits || 'It is measured against your settings, which takes some minutes. You decide afterwards.'}</p>
    </Page>
  )
}
