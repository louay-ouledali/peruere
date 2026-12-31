import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { dollars, PRICES_CHECKED, type Api, type AutoCloud, type ConnectedModel, type Connection, type OllamaAccount, type OllamaOffer, type Provider } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes, size, wrong } from '../lib/format.ts'
import { canGroup, freeName, gapsIn, listOf } from '../lib/groups.ts'
import { leftOf, money, priceNote } from '../lib/models.ts'
import { attempt, forgetGrids, go, into, notify, saveSettings, up, useApp, useParts } from '../lib/store.ts'
import { Button, Choice, Page, Row, Sure, Switch } from '../ui/basics.tsx'
import { useClock } from '../ui/Held.tsx'
import { Maker } from '../ui/Maker.tsx'
import { Ways } from '../ui/Shown.tsx'
import { AddMembers, GroupPage, groupWays, NewGroup } from './Groups.tsx'
import { useClash } from '../ui/Clash.tsx'

const day = (iso: string): string => new Date(iso).toLocaleDateString([], { day: 'numeric', month: 'long' })

/** Models that run outside the app: at a company, in Ollama, or on a server of your own. */
export function Cloud(): ReactNode {
  const { outside, providers, deep } = useParts('outside', 'providers', 'deep')
  const { connections, groups } = outside, now = useClock()
  useEffect(() => { for (const c of connections) if (c.where === 'here' || c.state === 'failed' || !c.balance) void client.ask('connections.refresh', { id: c.id }).catch(() => {}) }, [])
  // Another key makes another connection. What has neither key nor address of its own can only be there once.
  // A company's server is joined with a line, and that page isn't there yet.
  const there = (p: Provider): boolean => connections.some((c) => c.kind === p.kind), free = providers.filter((p) => p.kind !== 'company' && (p.key !== 'none' || !there(p))), added = (id: string): void => (id ? into(id) : up())
  if (deep === 'spent') return <Spent />
  if (deep === 'add') return <Page title="Connect another one" lead="The app contacts nobody before you connect them."><Providers all={free} onDone={added} /></Page>
  if (deep === 'new-group') return <NewGroup />
  const group = groups.find((g) => g.id === deep || `${g.id}/add` === deep)
  if (group) return group.id === deep ? <GroupPage key={group.id} g={group} /> : <AddMembers g={group} />
  const chosen = connections.find((c) => c.id === deep)
  if (chosen) return <One c={chosen} provider={providers.find((p) => p.kind === chosen.kind)} />
  // The two that people look for first. Everything else is one step further.
  const first = connections.length > 2 ? [] : free.filter((p) => !there(p) && (p.kind === 'ollama' || p.kind === 'anthropic')), others = free.filter((p) => !first.includes(p) && !there(p) && p.kind !== 'custom').map((p) => p.name)
  return (
    <Page lead="Stronger models at a company. Only the ones you choose get your words.">
      {connections.length > 0 && <Money />}
      {connections.length > 0 && <Hard />}
      <Ways all={connections.map((c) => ({ sign: <Maker name={c.name} maker={c.kind} size={30} />, title: c.name, text: how(c), calls: c.state === 'failed', go: () => into(c.id) }))} />
      <Providers all={first} onDone={added} />
      <Ways all={[
        { icon: 'plus', title: 'Another one', text: `${listOf([...others, 'a server of your own', ...(connections.some((c) => c.hasKey) ? ['another key for one you have'] : [])], 'or')}.`.replace(/^a/, 'A'), go: () => into('add') },
        ...groupWays(groups, now),
        canGroup(connections) && { icon: 'layers', title: 'A group of models', text: 'Several models or keys behind one name. When one is at its limit, the next one goes on.', go: () => into('new-group') },
      ]} />
    </Page>
  )
}
const how = (c: Connection): string => (c.state === 'checking' ? 'Looking' : c.state === 'failed' ? 'Not reachable' : [c.where === 'here' ? 'On this computer' : c.where === 'network' ? 'In your network' : 'In the cloud', `${c.shown} of ${c.models} models in your list`, leftOf(c.balance) && `${leftOf(c.balance)} left`, c.month.calls > 0 && c.month.unpriced < c.month.calls && `${dollars(c.month.usd)} this month`].filter(Boolean).join(', '))

/** One connection: what is left, which of its models you want, and its key. */
function One({ c, provider }: { c: Connection; provider: Provider | undefined }): ReactNode {
  return (
    <Page title={c.name} lead={how(c)}>
      <div className="one">
        {c.error && <p className="failed">{c.error}</p>}
        <Left c={c} provider={provider} />
        {c.account && <Account a={c.account} />}
        {c.loaded && c.loaded.length > 0 && <p>Loaded now: {c.loaded.map((l) => `${l.name}${l.contextTokens ? ` with a ${size(l.contextTokens)} window` : ''}, ${bytes(l.bytes)}${l.onCard >= l.bytes * 0.99 ? ' on the graphics card' : l.onCard > 0 ? `, ${Math.round((l.onCard / l.bytes) * 100)}% of it on the graphics card` : ' on the processor'}`).join('. ')}.</p>}
        {(c.hasKey || c.where === 'cloud') && c.kind !== 'ollama' && <Free c={c} />}
        <Picker c={c} />
        {c.kind === 'ollama' && c.state === 'ok' && <More c={c} />}
        <Manage c={c} provider={provider} />
      </div>
    </Page>
  )
}

/** Only the user knows whether a key belongs to a free plan. */
function Free({ c }: { c: Connection }): ReactNode {
  const set = (free: boolean): void => void attempt(async () => { useApp.setState({ outside: await client.ask('connections.update', { id: c.id, free }) }); forgetGrids() })
  return <Row title="This key costs nothing" text="Then the app counts no money for it."><Switch on={c.free} label="This key costs nothing" onChange={set} /></Row>
}

function useMonth(): Api['spending.month']['out'] | null {
  const { settings, outside } = useParts('settings', 'outside')
  const [month, setMonth] = useState<Api['spending.month']['out'] | null>(null)
  const calls = outside.connections.reduce((n, c) => n + c.month.calls, 0)
  useEffect(() => { void attempt(async () => setMonth(await client.ask('spending.month'))) }, [calls, settings?.monthlyBudgetUsd])
  return month
}
/** What was spent this month, and where it stops. */
function Money(): ReactNode {
  const settings = useApp((s) => s.settings), month = useMonth()
  const [text, setText] = useState<string | null>(null)
  if (!month || !settings) return null
  const { total } = month, budget = settings.monthlyBudgetUsd
  const save = (): void => {
    if (text === null) return
    const n = Number(text.replace(',', '.').replace('$', '').trim())
    setText(null)
    if (text.trim() && (!Number.isFinite(n) || n < 0)) return notify('Write the budget as a number, for example 10.')
    void saveSettings({ monthlyBudgetUsd: text.trim() ? n : null })
  }
  return (
    <div className="money">
      <Row title={`${dollars(total.usd)} spent this month`} text={budget === null ? 'Set a limit, and the app sends nothing more to paid models when it is reached.' : `At $${budget} the app sends nothing more to paid models until next month.`}>
        <Button small look="quiet" onClick={() => into('spent')}>By model, and all limits</Button>
        <label><span>Limit</span><input className="field short" inputMode="decimal" placeholder="None" value={text ?? (budget === null ? '' : `$${budget}`)} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
      </Row>
      {budget !== null && <div className="money-bar" role="img" aria-label={`${dollars(total.usd)} of $${budget}`}><motion.i initial={false} animate={{ width: `${budget ? Math.min(100, (total.usd / budget) * 100) : 100}%` }} /></div>}
    </div>
  )
}
/** Whether Auto may go to the cloud, to whom, and for how much. */
function Hard(): ReactNode {
  const nobody = useClash('autoCloud')
  const { settings, outside } = useParts('settings', 'outside'), [text, setText] = useState<string | null>(null)
  const all = outside.models.filter((m) => m.where === 'cloud' && !m.group && m.tools)
  if (!settings || !all.length) return null
  const { autoCloud, autoLimitUsd, autoModels } = settings, to = autoModels.find((id) => all.some((m) => m.id === id)) ?? '', one = all.find((m) => m.id === to)
  const save = (): void => {
    if (text === null) return
    const n = Number(text.replace(',', '.').replace('$', '').trim())
    setText(null)
    if (!Number.isFinite(n) || n < 0.01) return notify('Write the limit as a number, for example 1.')
    void saveSettings({ autoLimitUsd: n })
  }
  return (
    <>
      <Row below={nobody} title="When a task is too hard for this computer" text={autoCloud === 'never' ? 'Auto stays on this computer.' : autoCloud === 'ask' ? 'You can ask a model in the cloud for an answer. It then gets the chat, with what was read in your files. Nothing goes there before you say so.' : `Auto sends the chat there by itself, with what was read in your files. What looks like a key or a password is left out, and at $${autoLimitUsd} in one chat it stops.`}>
        <Choice name="auto-cloud" value={autoCloud} options={[{ value: 'never', label: 'Never' }, { value: 'ask', label: 'Ask me each time' }, { value: 'own', label: 'On its own' }]} onChange={(v) => void saveSettings({ autoCloud: v as AutoCloud })} />
      </Row>
      {autoCloud !== 'never' && <Row title="Who gets it" text={one && !one.price && autoCloud === 'own' ? `Nobody knows what ${one.label} costs, so the limit can’t be kept and Auto doesn’t use it. Enter its price first.` : 'Only for what no model here can do.'}>
        <select className="field" aria-label="Model for the hardest tasks" value={to} onChange={(e) => void saveSettings({ autoModels: e.target.value ? [e.target.value] : [] })}><option value="">The strongest Claude</option>{all.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
      </Row>}
      {autoCloud === 'own' && <Row title="Limit for each chat" text="In dollars. After that Auto stays on this computer.">
        <label><input className="field short" inputMode="decimal" value={text ?? `$${autoLimitUsd}`} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
      </Row>}
    </>
  )
}
/** The same by model, and how sure the numbers are. */
function Spent(): ReactNode {
  const month = useMonth(), { settings, schedules } = useParts('settings', 'schedules')
  if (!month || !settings) return null
  const { total } = month, budget = settings.monthlyBudgetUsd
  const sure = total.usd === 0 ? '' : total.reportedUsd >= total.usd * 0.999 ? 'The providers reported this themselves.' : total.reportedUsd > 0 ? `${dollars(total.reportedUsd)} of it was reported by the providers. The rest is worked out from their prices.` : 'Worked out from the prices of the providers, so the bill can differ a little.'
  return (
    <Page title={`${dollars(total.usd)} spent this month`} lead={`${sure} ${total.unpriced ? `${total.unpriced} ${total.unpriced === 1 ? 'request has' : 'requests have'} no known price and ${total.unpriced === 1 ? 'is' : 'are'} not in it.` : ''}`.trim()}>
      {!month.models.length ? <p className="soft">Nothing was asked of a cloud model this month. As soon as something is, you see here which model took how much.</p> : <table className="spent"><thead><tr><th>Model</th><th>Requests</th><th>Tokens read</th><th>Written</th><th>Cost</th></tr></thead><tbody>
        {month.models.map((m) => <tr key={m.connection + m.modelId}><td>{m.label}<span>{m.connection}</span></td><td>{m.calls.toLocaleString()}</td><td>{m.readTokens.toLocaleString()}</td><td>{m.writtenTokens.toLocaleString()}</td><td>{m.unpriced === m.calls ? 'Unknown' : `${m.reportedUsd >= m.usd * 0.999 ? '' : 'about '}${dollars(m.usd)}`}</td></tr>)}
      </tbody></table>}
      <h2 className="part">Where it stops</h2>
      <Ways all={[
        { icon: 'cloud', title: 'Everything together', text: budget === null ? 'No limit for a month' : `At $${budget} in a month`, go: up },
        settings.autoCloud === 'own' && { icon: 'chat', title: 'Auto, when it goes to the cloud by itself', text: `At $${settings.autoLimitUsd} in one chat`, go: up },
        ...schedules.filter((x) => x.most?.cost).map((x) => ({ icon: 'clock' as const, title: x.title, text: `At $${x.most!.cost} in a day`, go: () => go('schedules', `${x.id}/change`) })),
      ]} />
    </Page>
  )
}

/** What is left, in the provider's own terms. */
function Left({ c, provider }: { c: Connection; provider: Provider | undefined }): ReactNode {
  const b = c.balance
  if (!b) return c.where !== 'cloud' ? null : <p>{provider?.reports.balance ? `${c.name} did not say what is left.` : `${c.name} doesn't tell apps what is left on your account, so the app counts what goes through it.`}</p>
  const bars = [...(b.plan ? [{ name: 'Credits of your plan', share: b.plan.leftUsd / b.plan.ofUsd, text: `$${b.plan.leftUsd.toFixed(2)} of $${b.plan.ofUsd.toFixed(2)} left`, until: b.plan.until }] : []), ...b.limits.map((l) => ({ name: l.name, share: l.leftPercent / 100, text: `${Math.round(l.leftPercent)}% left`, until: l.until }))]
  const extra = b.plan && b.left ? b.left.amount - b.plan.leftUsd : 0
  return (
    <div className="left">
      {bars.map((x) => <div key={x.name}><span>{x.name}</span><b>{x.text}{x.until && `, full again on ${day(x.until)}`}</b><i><motion.em initial={false} className={x.share < 0.15 ? 'low' : ''} animate={{ width: `${Math.max(0, Math.min(1, x.share)) * 100}%` }} /></i></div>)}
      {(extra > 0.004 || (b.left && !b.plan)) && <p>{b.plan ? `Plus ${money(extra, 'USD')} that you bought.` : `${money(b.left!.amount, b.left!.currency)} left on your account.`}</p>}
      {b.used && <p>{c.name} counted {dollars(b.used.usd)} for {b.used.period}, other programs included.</p>}
    </div>
  )
}

/** Who is signed in to Ollama on this computer. Only its cloud models need that. */
function Account({ a }: { a: OllamaAccount }): ReactNode {
  return a.signedIn ? <p>Ollama is signed in{a.plan ? `, with the ${a.plan} plan` : ''}. <a href="https://ollama.com/settings" target="_blank" rel="noreferrer">Your account there</a></p>
    : <p>Ollama is not signed in. Models that run on this computer don’t need that, its cloud models do. {a.signIn && <a href={a.signIn} target="_blank" rel="noreferrer">Sign in to Ollama</a>}</p>
}
function Drop({ c, m }: { c: Connection; m: ConnectedModel }): ReactNode {
  return <Sure quiet label="Delete" yes={<>{m.bytes ? `Delete, frees ${bytes(m.bytes)}` : 'Take it out'}</>} onYes={() => void attempt(() => client.ask('ollama.drop', { id: c.id, name: m.name }))} />
}
/** Ollama gets models by name. What it suggests is one press away. */
function More({ c }: { c: Connection }): ReactNode {
  const [all, setAll] = useState<OllamaOffer[]>([]), [name, setName] = useState('')
  useEffect(() => { void client.ask('ollama.offers', { id: c.id }).then(setAll, () => {}) }, [c.id, c.models])
  const get = (n: string): void => void attempt(async () => { await client.ask('ollama.get', { id: c.id, name: n }); setName('') })
  const going = c.getting ?? [], open = all.filter((o) => !o.here && !going.some((g) => g.name === o.name))
  return (
    <div className="picker">
      <div className="picker-head"><h3>Get more models with Ollama</h3></div>
      {going.map((g) => <div key={g.name} className="picker-row"><div><b>{g.name}</b><p className={g.error ? 'failed' : ''}>{g.error ?? (g.total ? `${bytes(g.bytes)} of ${bytes(g.total)}, ${Math.floor((g.bytes / g.total) * 100)}%` : 'Asking for it')}</p></div><Button small onClick={() => void attempt(() => client.ask('ollama.stop', { id: c.id, name: g.name }))}>{g.error ? 'Close' : 'Stop'}</Button></div>)}
      {open.map((o) => <div key={o.name} className="picker-row"><div><b>{o.name}</b><p>{o.about.replace(/\.$/, '')}. {o.cloud ? `Runs at Ollama${c.account?.signedIn === false ? ', after you sign in' : ''}, and costs credits there.` : o.bytes ? `Wants about ${bytes(o.bytes)} of RAM.` : ''}</p></div><Button small onClick={() => get(o.name)}>{o.cloud ? 'Add' : 'Get'}</Button></div>)}
      <form className="picker-more" onSubmit={(e) => { e.preventDefault(); if (name.trim()) get(name.trim()) }}><input className="field" value={name} maxLength={200} spellCheck={false} placeholder="Any other, for example qwen3.5:4b" aria-label="Name of a model" onChange={(e) => setName(e.target.value)} /><Button small type="submit" disabled={!name.trim()}>Get</Button><a href="https://ollama.com/library" target="_blank" rel="noreferrer">All names</a></form>
    </div>
  )
}

const MOST = 40
/** Which models show up next to the message box. */
export function Picker({ c }: { c: Connection }): ReactNode {
  const level = useApp((s) => s.settings?.level)
  const [read, setAll] = useState<ConnectedModel[] | null>(null), all = read ?? []
  const [find, setFind] = useState('')
  const [edit, setEdit] = useState<string | null>(null)
  useEffect(() => { void attempt(async () => setAll(await client.ask('connections.models', { id: c.id }))) }, [c.id, c.models, c.shown, c.state])
  const words = find.toLowerCase().split(/\s+/).filter(Boolean)
  const found = all.filter((m) => words.every((w) => `${m.label} ${m.name}`.toLowerCase().includes(w))).sort((a, b) => Number(b.shown) - Number(a.shown))
  const choose = async (change: Omit<Api['connections.choose']['in'], 'modelId'>, m: ConnectedModel): Promise<void> => {
    const next = await attempt(() => client.ask('connections.choose', { modelId: m.id, ...change }))
    if (next) { setAll((l) => l && l.map((x) => (x.id === next.id ? next : x))); forgetGrids() }
  }
  const facts = (m: ConnectedModel): string => [
    m.contextMax ? `${size(m.contextMax)} window` : m.shown ? 'window unknown, the app uses 32K' : '', !m.tools && 'can\'t use tools, so only for chats', m.where === 'cloud' && c.kind === 'ollama' && 'runs at Ollama', priceNote(m).replace(/^[APF]/, (l) => l.toLowerCase()), m.needsCredits && 'your account has no credits for it',
    level !== 'vibe' && m.price && m.price.output > 0 && `$${m.price.input} in and $${m.price.output} out per million tokens`,
  ].filter(Boolean).join(', ').replace(/^./, (l) => l.toUpperCase())
  return (
    <div className="picker">
      <div className="picker-head"><h3>{all.length > 0 && c.shown === 0 ? 'Choose the models you want to use' : 'Models in your list'}</h3>{all.length > 8 && <input className="field" type="search" placeholder={`Search ${all.length} models`} aria-label={`Search the models of ${c.name}`} value={find} onChange={(e) => setFind(e.target.value)} />}</div>
      {found.slice(0, MOST).map((m) => (
        <div key={m.id} className="picker-row">
          <div><b>{m.label}</b><p>{facts(m)}.</p></div>
          {(m.where === 'cloud' ? !m.price || level === 'advanced' || m.priceFrom === 'user' : !m.contextMax) && m.shown && <Button small look="quiet" onClick={() => setEdit(edit === m.id ? null : m.id)}>{m.where === 'cloud' ? (m.price ? 'Price and window' : 'Set the price') : 'Set the window'}</Button>}
          {c.kind === 'ollama' && <Drop c={c} m={m} />}
          <Switch on={m.shown} label={`${m.label} in the list`} onChange={(shown) => void choose({ shown }, m)} />
          {edit === m.id && <Facts m={m} onSave={(change) => { setEdit(null); void choose(change, m) }} />}
        </div>
      ))}
      {found.length > MOST && <p>{found.length - MOST} more. Search to find them.</p>}
      {all.length > 0 && found.length === 0 && <p>No model of {c.name} has this name.</p>}
      {read?.length === 0 && c.state === 'ok' && <p>{c.kind === 'ollama' ? 'There is no model in Ollama yet. Get one below.' : `${c.name} offers no model that can chat.`}</p>}
      {all.some((m) => m.shown && m.priceFrom === 'list') && <p className="fine">Prices from the website of the provider, read on {day(PRICES_CHECKED)}. {c.kind === 'deepseek' ? 'At quiet hours DeepSeek takes half, so the real cost can be lower.' : 'They can change.'}</p>}
    </div>
  )
}

function Facts({ m, onSave }: { m: ConnectedModel; onSave: (c: Omit<Api['connections.choose']['in'], 'modelId'>) => void }): ReactNode {
  const paid = m.where === 'cloud'
  const save = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    const of = (name: string): number | null => { const t = String(new FormData(e.currentTarget).get(name) ?? '').replace(',', '.').trim(); return t && Number.isFinite(Number(t)) && Number(t) >= 0 ? Number(t) : null }
    const input = of('input'), output = of('output'), window = of('window')
    if (paid && (input === null) !== (output === null)) return notify('Enter both prices, or leave both empty.')
    if (window !== null && window < 4_000) return notify('Enter the window in tokens, for example 128000.')
    onSave({ ...(paid ? { price: input === null || output === null ? null : { input, output, cached: of('cached') ?? input } } : {}), contextMax: window === null ? null : Math.round(window) })
  }
  const own = m.priceFrom === 'user' ? m.price : null
  return (
    <form className="facts-form" onSubmit={save}>
      {paid && <><label><span>Dollars per million tokens read</span><input className="field short" name="input" inputMode="decimal" defaultValue={own?.input} placeholder={m.price ? String(m.price.input) : ''} /></label>
        <label><span>Read again</span><input className="field short" name="cached" inputMode="decimal" defaultValue={own?.cached} placeholder={m.price ? String(m.price.cached) : ''} /></label>
        <label><span>Written</span><input className="field short" name="output" inputMode="decimal" defaultValue={own?.output} placeholder={m.price ? String(m.price.output) : ''} /></label></>}
      <label><span>Window in tokens</span><input className="field short" name="window" inputMode="numeric" placeholder={m.contextMax ? String(m.contextMax) : '32768'} /></label>
      <Button small type="submit" look="main">Save</Button>
    </form>
  )
}

function Manage({ c, provider }: { c: Connection; provider: Provider | undefined }): ReactNode {
  const [changing, setChanging] = useState(false)
  return (
    <>
      <div className="model-actions">
        <Button small disabled={c.state === 'checking'} onClick={() => void attempt(() => client.ask('connections.refresh', { id: c.id }))}>Look again</Button>
        {provider && (provider.key !== 'none' || provider.ownAddress) && <Button small onClick={() => setChanging(!changing)}>{provider.key === 'none' ? 'Change the address' : provider.ownAddress ? 'Change address or key' : 'Change the key'}</Button>}
        <Sure quiet label="Remove" yes="Remove" say={<>Remove it{c.hasKey ? ', and delete its key' : ''}?</>} onYes={() => void attempt(async () => { await client.ask('connections.remove', { id: c.id }); useApp.setState({ settings: await client.ask('settings.get') }); up() })} />
      </div>
      {changing && provider && <Form p={provider} address={c.address} send={async (v) => { await client.ask('connections.update', { id: c.id, ...(v.address === undefined ? {} : { address: v.address }), ...(v.key ? { key: v.key } : {}) }); forgetGrids(); setChanging(false) }} button="Save" />}
    </>
  )
}

type Typed = { name?: string; address?: string; key?: string; free?: boolean }
/** Address and key of a connection. The key goes to the service once, and never comes back into the window. */
function Form({ p, address, send, button, more }: { p: Provider; address?: string; send: (v: Typed) => Promise<void>; button: string; /** Beside the button. */ more?: ReactNode }): ReactNode {
  const taken = useApp((s) => s.outside.connections), fresh = address === undefined, again = taken.some((c) => c.kind === p.kind), own = p.kind === 'custom'
  const suggest = (n: string): string => freeName(n, taken.map((c) => c.name))
  const [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [free, setFree] = useState(false), [known, setKnown] = useState('')
  const [name, setName] = useState(() => (own ? '' : suggest(p.name))), [place, setPlace] = useState(address ?? p.address)
  const gaps = p.ownAddress ? gapsIn(place) : [], page = p.known?.find((k) => k.name === known)?.keyPage ?? p.keyPage
  const pick = (n: string): void => { const k = p.known?.find((x) => x.name === n); setKnown(n); setProblem(''); setName(k ? suggest(k.name) : ''); setPlace(k?.address ?? p.address) }
  const submit = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault()
    if (gaps.length) return setProblem(`Put your own value in place of ${listOf(gaps)} in the address first.`)
    const key = new FormData(e.currentTarget).get('key'), text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
    setBusy(true)
    setProblem('')
    send({ name: fresh && (own || again) ? text(name) : undefined, address: p.ownAddress ? text(place) : undefined, key: text(key), ...(fresh && free ? { free } : {}) }).catch((x: unknown) => setProblem(wrong(x))).finally(() => setBusy(false))
  }
  return (
    <form className="connect" onSubmit={submit}>
      {fresh && !!p.known?.length && <label><span>Which one</span><select className="field" value={known} onChange={(e) => pick(e.target.value)}><option value="">Another address</option>{p.known.map((k) => <option key={k.name} value={k.name}>{k.name}</option>)}</select></label>}
      {fresh && (own || again) && <label><span>Name</span><input className="field" maxLength={60} placeholder="My server" value={name} onChange={(e) => setName(e.target.value)} /></label>}
      {p.ownAddress && <label className={gaps.length || place.length > 34 ? 'wide' : ''}><span>Address</span><input className="field" spellCheck={false} value={place} placeholder="http://localhost:1234/v1" onChange={(e) => setPlace(e.target.value)} /></label>}
      {gaps.length > 0 && !problem && <p className="gap-note">Put your own value in place of {listOf(gaps)}.</p>}
      {p.key !== 'none' && <label><span>{p.key === 'maybe' ? 'Key, if it needs one' : fresh ? 'Key' : 'New key'}</span><input className="field" name="key" type="password" autoComplete="off" spellCheck={false} autoFocus={!p.ownAddress} /></label>}
      <Button type="submit" look="main" disabled={busy}>{busy ? 'Trying it' : button}</Button>
      {page && <a className="link alone" href={page} target="_blank" rel="noreferrer">Where to get a key</a>}
      {more}
      {fresh && p.key !== 'none' && <div className="free-key"><span>This key costs nothing</span><Switch on={free} label="This key costs nothing" onChange={setFree} /></div>}
      {p.key !== 'none' && !problem && <p>The key is saved encrypted on this computer, and goes only to this provider.</p>}
      {problem && <p className="failed" role="alert">{problem}</p>}
    </form>
  )
}

/** Who can be connected, as cards. One opens where it lies, and only one at a time. */
function Providers({ all, onDone }: { all: Provider[]; onDone: (id: string) => void }): ReactNode {
  const [open, setOpen] = useState<string | null>(null)
  return all.length ? <div className="ways adds">{all.map((p) => <Add key={p.kind} p={p} open={open === p.kind} onOpen={(o) => setOpen(o ? p.kind : null)} onDone={onDone} />)}</div> : null
}
/** The first sentence, and the next one too when that says hardly anything. */
const short = (text: string): string => { const [a = '', b] = text.split(/(?<=\.)\s+/); return a.length < 24 && b ? `${a} ${b}` : a }
function Add({ p, open, onOpen, onDone }: { p: Provider; open: boolean; onOpen: (open: boolean) => void; onDone: (id: string) => void }): ReactNode {
  const [ollama, setOllama] = useState<Api['connections.look']['out'] | null>(null)
  useEffect(() => { if (p.kind === 'ollama') void client.ask('connections.look').then(setOllama, () => {}) }, [p.kind])
  const connect = async (v: Typed): Promise<void> => {
    const before = new Set(useApp.getState().outside.connections.map((c) => c.id))
    const { connections } = await client.ask('connections.add', { kind: p.kind, ...v })
    onOpen(false)
    onDone(connections.find((c) => !before.has(c.id))?.id ?? '')
  }
  const now = p.kind !== 'ollama' || !ollama ? '' : ollama.running ? ` It is running now${ollama.version ? `, version ${ollama.version}` : ''}.` : ' It is not running at the moment.'
  return (
    <div className={`add ${open ? 'open' : ''}`}>
      <button type="button" className="way" aria-expanded={open} onClick={() => onOpen(!open)}><Maker name={p.name} maker={p.kind} size={28} /><span><b>{p.name}</b><small>{open ? p.text + now : short(p.text)}</small></span></button>
      <AnimatePresence initial={false}>{open && <motion.div className="fold-body" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18 }}>
        {p.kind === 'ollama' && ollama?.running ? <div className="connect"><Button look="main" onClick={() => void attempt(() => connect({}))}>Connect</Button></div> : <Form p={p} send={connect} button="Connect" more={p.kind === 'ollama' && ollama && <a className="link alone" href="https://ollama.com/download" target="_blank" rel="noreferrer">Get Ollama</a>} />}
      </motion.div>}</AnimatePresence>
    </div>
  )
}
