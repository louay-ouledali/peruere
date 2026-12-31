import { useEffect, useState, type ReactNode } from 'react'
import type { WebService, WebStatus, WebTry } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes } from '../lib/format.ts'
import { atDesk } from '../lib/side.ts'
import { attempt, into, saveSettings, useApp, useParts } from '../lib/store.ts'
import { Button, Page, Row, Sure, Switch } from '../ui/basics.tsx'
import { Ways } from '../ui/Shown.tsx'

/** What connecting a service takes, in the order they are offered: the ones that cost nothing and ask for no card come first. */
interface Help { /** What it costs, for the list. */ cost: string; /** Who that is, and what becomes of the words. It stands there before anything is sent. */ about: string; /** The way to a key, step by step. */ steps?: { title: string; text: string; page?: string; word?: string }[] }
const HELP: Record<string, Help> = {
  exa: { cost: 'Free account, no card. 10 dollars of use are free each month.', about: 'A search made for AI, by a company in the United States. It gets the words of a search and trains its own models with them.', steps: [
    { title: 'Make a free account', text: 'An email address is enough.', page: 'https://dashboard.exa.ai', word: 'Open Exa' }, { title: 'Copy your key', text: 'You find it there under API Keys.' }] },
  tavily: { cost: 'Free account, no card. 1,000 questions are free each month.', about: 'A search made for AI. It gets the words of a search and brings the fitting parts of each page.', steps: [
    { title: 'Make a free account', text: 'An email address is enough.', page: 'https://app.tavily.com', word: 'Open Tavily' }, { title: 'Copy your key', text: 'It is on the first page there and begins with tvly.' }] },
  parallel: { cost: 'With an account of yours. What is free stands on its page.', about: 'A search made for AI. It gets the words of a search and may use them to make its service better.', steps: [
    { title: 'Make an account and a key', text: 'You find it there under API Keys.', page: 'https://platform.parallel.ai', word: 'Open Parallel' }] },
  firecrawl: { cost: 'Free account. 1,000 credits are free, and each search uses some.', about: 'A company that searches and reads pages for AI. It gets the words of a search.', steps: [
    { title: 'Make a free account and a key', text: 'You find it there under API Keys.', page: 'https://www.firecrawl.dev/app/api-keys', word: 'Open Firecrawl' }] },
  anysearch: { cost: 'Free account. 1,000 questions are free each day.', about: 'A search made for AI. It gets the words of a search and says that it doesn’t keep them.', steps: [
    { title: 'Make a free account and a key', text: 'You find it in the console there.', page: 'https://www.anysearch.com/console', word: 'Open AnySearch' }] },
  brave: { cost: '5 dollars free each month, about 1,000 questions, but they ask for a card.', about: 'A search with its own index of the whole web. Beyond the free part it takes only money you paid in before.', steps: [
    { title: 'Make an account and choose Search', text: 'They ask for a card to keep robots out.', page: 'https://api-dashboard.search.brave.com/app/keys', word: 'Open Brave' }, { title: 'Copy your key', text: 'You find it there under API Keys.' }] },
  searxng: { cost: 'A free program of your own. For people who like to set things up.', about: 'It runs on your computer or on a server of yours and asks many searches at once.', steps: [
    { title: 'Set it up', text: 'In its settings, add “json” under search, formats.', page: 'https://docs.searxng.org/admin/installation-docker.html', word: 'How to set it up' }] },
  keenable: { cost: 'With or without an account. The company stores what is searched for.', about: 'A search engine by a small company. It stores the words of a search and the address of your internet line, and doesn’t say for how long. A free account gives you 100,000 questions a month of your own.' },
  you: { cost: 'With or without an account. 100 questions a day are free without one.', about: 'A search by an American company, with its own terms. It gets the words of a search and sees the address of your internet line.' },
  ollama: { cost: 'Only with credits or a paid plan at Ollama.', about: 'For people who already pay at Ollama. A free account is not enough.', steps: [
    { title: 'Copy a key', text: 'You make one in your account there.', page: 'https://ollama.com/settings/keys', word: 'Open Ollama' }] },
}
const ORDER = Object.keys(HELP), rank = (s: WebService): number => { const i = ORDER.indexOf(s.id); return i < 0 ? ORDER.length : i }
const names = (all: WebService[]): string => (all.length > 1 ? `${all.slice(0, -1).map((s) => s.name).join(', ')} and ${all.at(-1)!.name}` : all[0]?.name ?? '')
/** Connected: turned on, with what it needs. */
const joined = (s: WebService): boolean => s.state === 'ready' || s.state === 'resting'
const time = (at: string): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
/** How a service is right now, in one sentence. */
function serviceText(s: WebService): string {
  if (s.state === 'unread') return 'Not used yet, its terms have not been read'
  if (s.state === 'off') return 'Off, nothing is sent there'
  if (s.state === 'needs') return s.needs === 'key' ? 'Needs a key' : 'Needs its address'
  if (s.state === 'resting') return `Rests until ${s.until ? time(s.until) : 'later'}${s.why ? `, because ${s.why}` : ''}`
  if (s.signed) return 'Ready, you are signed in'
  if ((s.takes || s.needs === 'key') && !s.hasKey) return s.takes || s.bareOn ? 'Ready, without a key' : 'Ready, through Ollama on your computer'
  return s.hasKey ? 'Ready, with your key' : s.address ? `Ready, at ${s.address}` : 'Ready'
}
const set = (input: { service: string; on?: boolean; key?: string; address?: string }): Promise<WebStatus | undefined> => attempt(async () => { const web = await client.ask('web.set', input); useApp.setState({ web }); return web })

/** What the AI may look up, and who is asked. */
export function WebPage(): ReactNode {
  const { deep, web, settings } = useParts('deep', 'web', 'settings')
  useEffect(() => { void client.ask('web.status').then((x) => useApp.setState({ web: x }), () => {}) }, [])
  if (!settings || !web) return null
  const wide = web.services.filter((s) => s.whole).sort((a, b) => rank(a) - rank(b)), open = web.services.filter((s) => !s.whole), using = wide.filter(joined), one = wide.find((s) => `whole/${s.id}` === deep), { pages, bytes: size, mostBytes } = web.kept
  if (one) return <Connect key={one.id} s={one} />
  if (deep === 'whole') return (
    <Page title="Search the whole web" lead={using.length ? 'The AI asks one of them at a time, and the next one helps out when it says no. Yours with an account or a server come first.' : 'One of them is enough. The AI then finds pages from everywhere, and a research has much more to read.'}>
      <Ways all={[...using, ...wide.filter((s) => !joined(s))].map((s) => ({ ...(joined(s) ? { icon: 'done' as const } : {}), title: s.name, text: joined(s) ? `${serviceText(s)}.` : HELP[s.id]?.cost ?? '', go: () => into(`whole/${s.id}`) }))} />
      <p className="soft web-fine">As of December 2026. With an account you accept the terms of that service.</p>
    </Page>
  )
  if (deep === 'open') return (
    <Page title="Open sources" lead="They are free and need no account. Each gets only the words to look for, never your chat or your name. Like any website, they see the address of your internet line.">
      <div className="tools">{open.map((s) => <div key={s.id}><span><b>{s.name}</b><small>{s.what}.{s.state !== 'ready' && <><br />{serviceText(s)}</>}</small></span>{s.state !== 'unread' && <Switch label={s.name} on={s.on} onChange={(on) => void set({ service: s.id, on })} />}</div>)}</div>
    </Page>
  )
  return (
    <Page lead="The AI looks things up and shows you pictures, recipes, places and its sources.">
      <Row title="Search the web" text="Only when an answer needs it. You can also turn it off for a single chat."><Switch label="Search the web" on={settings.web} onChange={(on) => void saveSettings({ web: on })} /></Row>
      {settings.web && <Ways all={[
        { icon: 'globe', title: 'The whole web', calls: !using.length, text: using.length ? `${names(using)} ${using.length === 1 ? 'is' : 'are'} connected.` : 'Not connected yet. One free search service, and it finds pages from everywhere.', go: () => into('whole') },
        { icon: 'book', title: 'Open sources', text: `Wikipedia, OpenStreetMap, news sites and more. Always free, without an account.${open.some((s) => s.state === 'resting') ? ` ${names(open.filter((s) => s.state === 'resting'))} rests for a moment.` : ''}`, go: () => into('open') },
      ]} />}
      <Row title="Pages kept on your computer" text={pages ? `${bytes(size)} of at most ${bytes(mostBytes)}. The same question is answered at once, and old chats keep their pictures.` : 'Nothing is kept right now.'}>
        {pages > 0 && <Sure label="Empty" yes="Empty it" onYes={() => void attempt(async () => useApp.setState({ web: await client.ask('web.empty') }))} />}
      </Row>
    </Page>
  )
}

/** One service: the way to connect it, or what can be done with it once it is. Nothing is saved before a test question worked. */
function Connect({ s }: { s: WebService }): ReactNode {
  const help = HELP[s.id], on = joined(s), key = s.needs !== 'address', [text, setText] = useState(''), [busy, setBusy] = useState(false), [said, setSaid] = useState<WebTry | null>(null), [change, setChange] = useState(false), [by, setBy] = useState<'key' | 'button'>('button')
  const ask = (input: { key?: string; address?: string; bare?: true } = {}): void => {
    setBusy(true); setSaid(null); setBy(input.key || input.address ? 'key' : 'button')
    void attempt(async () => { const t = await client.ask('web.try', { service: s.id, ...input }); useApp.setState({ web: t.status }); setSaid(t); if (t.works) { setText(''); setChange(false) } }).finally(() => setBusy(false))
  }
  // The page opens by itself, and the link stays for whoever closed it.
  const enter = (): void => { setBusy(true); setSaid(null); setBy('button'); void attempt(async () => { const web = await client.ask('web.signIn', { service: s.id }); useApp.setState({ web }); const at = web.services.find((x) => x.id === s.id)?.signing; if (at) window.open(at.address, '_blank', 'noreferrer') }).finally(() => setBusy(false)) }
  const stop = (): void => { void attempt(async () => useApp.setState({ web: await client.ask('web.signIn.stop') })) }
  const door = s.signIn && atDesk() && (s.signing
    ? <Row title={s.signing.code ? `Your code is ${s.signing.code}` : 'Waiting for you in the browser'} text={s.signing.code ? 'Compare it with the one on the page, then say yes there. The rest happens by itself.' : 'Sign in there and say yes. The rest happens by itself.'}><a className="button small" href={s.signing.address} target="_blank" rel="noreferrer">Open the page</a><Button small look="quiet" onClick={stop}>Stop</Button></Row>
    : <Row title={s.signed ? 'Sign in again' : `Sign in to ${s.name}`} text={s.trouble ?? 'Its page opens in your browser. After your yes there the key comes here by itself and stays on this computer.'}><Button small look={s.signed || joined(s) ? undefined : 'main'} disabled={busy} onClick={enter}>Sign in</Button></Row>)
  const alone = s.bare && !s.bareOn && !joined(s) && <Row title="Try it without an account" text={`It then answers ${s.bare}.`}><Button small disabled={busy} onClick={() => ask({ bare: true })}>{busy && by === 'button' ? 'One moment' : 'Try it'}</Button></Row>
  const result = said && <p className={said.works ? 'web-said' : 'web-said failed'} role="status">{said.works ? `It works. ${said.found} ${said.found === 1 ? 'page was' : 'pages were'} found for a test question.` : said.problem}{said.signIn && <> <a href={said.signIn} target="_blank" rel="noreferrer">Sign in to Ollama</a></>}</p>
  const form = (word: string): ReactNode => (
    <form className="web-own" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) ask(key ? { key: text.trim() } : { address: text.trim() }) }}>
      <input className="field" aria-label={key ? 'Key' : 'Address'} type={key ? 'password' : 'url'} autoComplete="off" spellCheck={false} placeholder={key ? '' : 'http://localhost:8080'} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
      <Button small look="main" type="submit" disabled={busy || !text.trim()}>{busy && by === 'key' ? 'Asks a test question' : word}</Button>
    </form>
  )
  const steps = help?.steps, safe = key && <p className="soft web-fine">The key stays on your computer, locked to it, and goes only to {s.name.replace(/ web search$/, '')}. What is sent there is what the AI looks for, never your chat.</p>
  const list = steps && (
    <ol className="web-steps">
      {steps.map((x) => <li key={x.title}><div><h3>{x.title}</h3><p>{x.text}</p></div>{x.page && <a className="button small" href={x.page} target="_blank" rel="noreferrer">{x.word}</a>}</li>)}
      <li><div><h3>{key ? 'Paste it here' : 'Write its address here'}</h3>{form('Connect')}{by === 'key' && result}</div></li>
    </ol>
  )
  if (on) return (
    <Page title={s.name} lead={help?.about}>
      {result}
      <Row title="Connected" text={`${serviceText(s)}.`}><Switch label={s.name} on onChange={(x) => { setSaid(null); void set({ service: s.id, on: x }) }} /></Row>
      <Row title="Is it still working?" text="Asks one test question."><Button small disabled={busy} onClick={() => ask()}>{busy && !change ? 'One moment' : 'Test it'}</Button></Row>
      {!s.signed && door}
      {s.signed && <Row title="Your account" text="You are signed in there."><Button small look="quiet" onClick={() => { setSaid(null); void set({ service: s.id, on: !s.takes, key: '' }) }}>Sign out</Button></Row>}
      {!s.signed && (s.needs || s.takes) && <Row title={key ? (s.hasKey ? 'Your key' : 'A key of your own') : 'Address'} text={key ? (s.hasKey ? 'It is saved on your computer.' : !s.local ? 'Not needed. With an account of your own you can ask more.' : 'Not needed while Ollama on your computer is signed in.') : s.address}>
        <Button small onClick={() => setChange(!change)}>{change ? 'Leave it' : s.hasKey || !key ? 'Change it' : 'Enter one'}</Button>
        {(s.hasKey || !key) && !change && <Button small look="quiet" onClick={() => { setSaid(null); void set({ service: s.id, on: !s.local && !s.takes, ...(key ? { key: '' } : { address: '' }) }) }}>Take it out</Button>}
      </Row>}
      {change && form('Save')}
      {key && s.hasKey && safe}
    </Page>
  )
  // Turned off with its key still here: one switch is enough.
  if (s.state === 'off' && (s.hasKey || s.signed || s.address)) return <Page title={s.name} lead={help?.about}>{result}<Row title="Turned off" text={s.signed ? 'You are still signed in there.' : key ? 'Your key is still here.' : s.address}><Switch label={s.name} on={false} onChange={() => void set({ service: s.id, on: true })} /></Row></Page>
  return (
    <Page title={s.name} lead={<>{help?.about} {help?.steps && s.id !== 'ollama' && s.id !== 'searxng' && help.cost}</>}>
      {door}
      {s.local && <Row title="Use Ollama on your computer" text="Without a key, when you are signed in there."><Button small look="main" disabled={busy} onClick={() => ask()}>{busy && by === 'button' ? 'One moment' : 'Use it'}</Button></Row>}
      {by === 'button' && result}
      {alone}
      {door && steps && <h3>Or with a key</h3>}
      {list}
      {steps && safe}
      {!steps && s.takes && <Row title="A key of your own" text="If you already have one."><Button small onClick={() => setChange(!change)}>{change ? 'Leave it' : 'Enter one'}</Button></Row>}
      {!steps && change && form('Save')}
    </Page>
  )
}
