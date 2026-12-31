import { useEffect, useRef, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { MOST_SERVICES, OUTLOOK_STEPS, mailProvider, type AccountService, type Session, type ToolCall } from '@app/shared'
import { client } from '../lib/client.ts'
import { wrong as wordsOf } from '../lib/format.ts'
import { useModels } from '../lib/models.ts'
import { serviceIcon } from '../lib/kinds.ts'
import { atDesk } from '../lib/side.ts'
import { attempt, go, into, up, useApp } from '../lib/store.ts'
import { Button, Choice, Page, Row } from '../ui/basics.tsx'
import { Signs } from '../ui/Shown.tsx'
import { Picks } from '../ui/Picks.tsx'

export const stateOf = (s: AccountService): string => ({ off: 'Not connected.', on: 'Connected.', ended: 'Your sign-in has ended.', away: 'It could not be reached the last time.' })[s.state]
/** Search videos, read a page. Only the first word begins with a large letter. */
const sentence = (all: string[]): string => `${all.map((x, i) => (i ? `${x[0]!.toLowerCase()}${x.slice(1)}` : x)).join(', ')}.`
const joined = (s: AccountService): boolean => s.state === 'on' || s.state === 'away'
const take = (services: AccountService[]): void => useApp.setState({ services })
const GOOGLE = 'https://console.cloud.google.com/'
/** Google's own page for programs that only one person uses. It makes the project and the client, and turns on what is needed. */
const PERSONAL = `${GOOGLE}auth/overview/personal?apis=ws,wsmcp,tasksmcp&clientType=desktop&isAgent=true`
const STEPS: Record<string, { title: string; text: string; page?: string }[]> = {
  key: [{ title: 'Turn it on at Google', text: 'Sign in, make a project if you have none, and turn on “YouTube Data API v3”.', page: `${GOOGLE}apis/library/youtube.googleapis.com` }, { title: 'Make a key', text: 'Under “Credentials” create an API key, and allow it only for this API.', page: `${GOOGLE}apis/credentials` }],
  own: [{ title: 'Let Google set it up', text: 'Sign in, leave what is chosen there, and go on to the end. It works only for your own account, and once for mail, calendar and files.', page: PERSONAL }, { title: 'Paste what it shows', text: 'Copy the client ID and the client secret into the fields below.' }],
}

/** How the fields of a service are called, one short example for each, and the maker's page about the key. `seen`: not a secret to hide. */
const HOW: Record<string, { key: string; example: string; seen?: true; place?: string; address?: string; name?: string; who?: string; page?: string }> = {
  zotero: { key: 'Key', example: 'P9NiFoyLeZu2bZNvvuQPDWsd', page: 'https://www.zotero.org/support/dev/web_api/v3/basics' },
  forgejo: { key: 'Token', example: '4f1c9a0b7e2d…', address: 'https://codeberg.org', page: 'https://forgejo.org/docs/latest/user/api-usage/' },
  miniflux: { key: 'API key', example: 'Paste it here', address: 'https://reader.example.com', page: 'https://miniflux.app/docs/api.html' },
  ntfy: { key: 'Topic', example: 'sam-notes-7f3k9q', seen: true, address: 'https://ntfy.example.com', page: 'https://docs.ntfy.sh/publish/' },
  joplin: { key: 'Token', example: 'From Options, Web Clipper', page: 'https://joplinapp.org/help/api/references/rest_api/' },
  'calendar-link': { key: 'Address of the calendar', example: 'webcal://example.com/private/basic.ics' },
  'home-assistant': { key: 'Long-lived access token', example: 'eyJhbGciOiJIUzI1NiJ9…', address: 'http://homeassistant.local:8123', page: 'https://developers.home-assistant.io/docs/api/rest/' },
  gitlab: { key: 'Token', example: 'glpat-…', address: 'https://gitlab.example.com', page: 'https://docs.gitlab.com/api/rest/' },
  nextcloud: { key: 'App password', example: 'abcde-fghij-klmno-pqrst', address: 'https://cloud.example.com', page: 'https://docs.nextcloud.com/server/latest/developer_manual/client_apis/WebDAV/basic.html' },
  linear: { key: 'Personal API key', example: 'lin_api_…', page: 'https://linear.app/developers/graphql' },
  mail: { key: 'App password', example: 'abcd efgh ijkl mnop', place: 'Mail server', address: 'imap.example.com', name: 'Mail address', who: 'sam@example.com' },
  vikunja: { key: 'API token', example: 'tk_…', address: 'https://tasks.example.com', page: 'https://vikunja.io/docs/api-documentation/' },
  paperless: { key: 'API token', example: '9944b09199c62bcf…', address: 'https://papers.example.com', page: 'https://docs.paperless-ngx.com/api/' },
  matrix: { key: 'Access token', example: 'syt_…', place: 'Address of your homeserver', address: 'https://matrix.org', page: 'https://spec.matrix.org/latest/client-server-api/' },
  caldav: { key: 'App password', example: 'abcde-fghij-klmno-pqrst', address: 'https://cloud.example.com/dav' },
  wallabag: { key: 'Password of your account', example: 'Used once, never kept', address: 'https://wallabag.example.com', page: 'https://doc.wallabag.org/developer/api/' },
}
type Field = 'address' | 'user' | 'client' | 'secret' | 'key'
/** Under which field an error of the service belongs. */
const fieldOf = (said: string, address: boolean): Field =>
  /doesn.t accept/.test(said) ? 'key' : /client ID/.test(said) ? 'client' : /name at|mail address as the name/.test(said) ? 'user' : address && /address|certificate|could not be reached|mail server|that sends mail/i.test(said) ? 'address' : 'key'

const Desk = ({ what = 'connect' }: { what?: 'connect' | 'change' | 'disconnect' }): ReactNode => <p className="soft">{what === 'connect' ? 'You can connect it only at the computer.' : what === 'change' ? 'You can change it only at the computer.' : 'You can disconnect it only at the computer.'}</p>
/** The way in: a key, or the page of the service in the user's own browser. A password is never asked for here. */
function Join({ s }: { s: AccountService }): ReactNode {
  const [key, setKey] = useState(''), [client_, setClient] = useState(''), [secret, setSecret] = useState(''), [address, setAddress] = useState(''), [name, setName] = useState(''),[busy, setBusy] = useState(false), [wrong, setWrong] = useState<string | null>(null), [anew, setAnew] = useState(false), asks = s.way === 'own' && (!s.client || anew)
  if (!atDesk()) return <Desk />
  const run = (ask: () => Promise<AccountService[]>, after?: (all: AccountService[]) => void): void => { setBusy(true); setWrong(null); ask().then((all) => { take(all); setKey(''); setSecret(''); after?.(all) }, (e: unknown) => setWrong(wordsOf(e))).finally(() => setBusy(false)) }
  const enter = (): void => run(() => client.ask('services.signIn', { service: s.id, ...(asks && client_.trim() ? { client: client_.trim(), secret: secret.trim() } : {}) }), (all) => { const at = all.find((x) => x.id === s.id)?.signing; if (at) window.open(at.address, '_blank', 'noreferrer') })
  if (s.signing) return <Row title="Waiting for you in the browser" text="Sign in there and say yes. The rest happens by itself."><a className="button small" href={s.signing.address} target="_blank" rel="noreferrer">Open the page</a><Button small look="quiet" onClick={() => void attempt(async () => take(await client.ask('services.stop')))}>Stop</Button></Row>
  const trouble = wrong ?? s.trouble, how = HOW[s.id] ?? { key: 'Key', example: 'Paste the key here' }, outlook = s.id.startsWith('outlook-'), steps = s.way === 'own' ? (asks ? (outlook ? OUTLOOK_STEPS : STEPS['own']) : undefined) : s.id === 'youtube' ? STEPS['key'] : undefined
  const needs = s.own ? undefined : s.asks, at = trouble ? fieldOf(trouble, !!needs?.address && !(s.id === 'mail' && mailProvider(name))) : null
  // A known mail provider needs no server typed. Which password it wants, or that it can't be connected, is said before one is typed.
  const mail = s.id === 'mail' ? mailProvider(name) : undefined
  const field = (name: Field, label: string, value: string, set: (v: string) => void, example: string, secretly?: boolean): ReactNode => (
    <label>{label}<input className="field" type={secretly ? 'password' : 'text'} autoComplete="off" spellCheck={false} placeholder={example} value={value} disabled={busy} aria-invalid={at === name} onChange={(e) => set(e.target.value)} />{at === name && <span className="web-said failed" role="status">{trouble}</span>}</label>
  )
  const connect = (): void => run(() => client.ask('services.key', { service: s.id, key, ...(needs?.address && !mail && address.trim() ? { address } : {}), ...(needs?.user ? { user: name } : {}), ...(needs?.client ? { client: client_.trim(), secret: secret.trim() } : {}) }))
  return (
    <>
      {steps && <ol className="web-steps">{steps.map((x) => <li key={x.title}><div><h3>{x.title}</h3><p>{x.text}</p></div>{x.page && <a className="button small" href={x.page} target="_blank" rel="noreferrer">{outlook ? 'Open Microsoft' : 'Open Google'}</a>}</li>)}</ol>}
      {s.way === 'key'
        ? <form className="add-server" onSubmit={(e) => { e.preventDefault(); if (key.trim() && !busy) connect() }}>
            {needs?.user && field('user', how.name ?? 'Your name there', name, setName, how.who ?? 'sam')}
            {mail && (mail.no || mail.note) && <p className={mail.no ? 'web-said failed' : 'soft web-fine'} role="status">{mail.no ?? mail.note}</p>}
            {needs?.address && !mail && field('address', needs.address === 'optional' ? 'Address, only for a server of your own' : how.place ?? 'Address', address, setAddress, how.address ?? 'https://')}
            {needs?.client && <>{field('client', 'Client ID', client_, setClient, '1_3o53gl30vhgk0c8ks4k')}{field('secret', 'Client secret', secret, setSecret, '636ocbqo978ckw0gsw4g', true)}</>}
            {!mail?.no && field('key', mail ? (mail.app ? 'App password' : 'Password') : how.key, key, setKey, how.example, !how.seen)}
            {!at && trouble && <p className="web-said failed" role="status">{trouble}</p>}
            {(mail?.page ?? how.page) && <p className="soft web-fine"><a className="link alone" href={mail?.page ?? how.page} target="_blank" rel="noreferrer">{mail && !mail.app ? 'How the provider says it' : 'Where do I get this'}</a></p>}
            <Button look="main" type="submit" disabled={busy || !key.trim() || !!mail?.no}>{busy ? 'Asks a test question' : 'Connect'}</Button>
          </form>
        : <form className="web-own" onSubmit={(e) => { e.preventDefault(); if (!busy) enter() }}>
            {asks && <><input className="field" autoComplete="off" spellCheck={false} aria-label="Client ID" placeholder="Client ID" value={client_} disabled={busy} onChange={(e) => setClient(e.target.value)} />{!outlook && <input className="field" type="password" autoComplete="off" spellCheck={false} aria-label="Client secret" placeholder="Client secret" value={secret} disabled={busy} onChange={(e) => setSecret(e.target.value)} />}</>}
            <Button small look="main" type="submit" disabled={busy}>{busy ? 'One moment' : `Sign in to ${s.name}`}</Button>
            {s.way === 'own' && !asks && <Button small look="quiet" onClick={() => setAnew(true)}>Use another client</Button>}
          </form>}
      {s.way !== 'key' && trouble && <p className="web-said failed" role="status">{trouble}</p>}
      {s.way === 'own' && !outlook && s.state === 'ended' && <p className="soft web-fine">Does it end every week? Then Google takes your client for a test. Under “<a href={`${GOOGLE}auth/audience`} target="_blank" rel="noreferrer">Audience</a>” publish it, and it lasts.</p>}
      <p className="soft web-fine">{s.way === 'key' ? 'The key stays' : 'What you allow there stays'} on your computer, locked by the system. No AI ever sees it.</p>
    </>
  )
}

export function ServicePage({ id }: { id: string }): ReactNode {
  const s = useApp((x) => x.services.find((y) => y.id === id)), [busy, setBusy] = useState(false), [said, setSaid] = useState<string | null>(null)
  if (!s) return null
  const test = (): void => { setBusy(true); setSaid(null); client.ask('services.test', { service: s.id }).then((all) => { take(all); setSaid('It works.') }, (e: unknown) => setSaid(wordsOf(e))).finally(() => setBusy(false)) }
  if (s.own) return <OwnPage s={s} own={s.own} said={said} busy={busy} test={test} />
  return (
    <Page title={s.name} lead={`${s.what} ${stateOf(s)}`}>
      <Signs all={[['eye', 'What it can read', sentence(s.reads)], ['write', 'What it can change', s.writes.length ? sentence(s.writes) : 'Nothing.'], ['tune', 'In your chats', 'You turn it on in the menu Modes, or the AI asks you to.']]} />
      {atDesk() && s.state !== 'off' && s.writes.length > 0 && <Row title="Without a question" text="Which models may change something here by themselves." open={() => go('permissions', 'accounts')} />}
      {joined(s) ? <>
        {atDesk() && <Row title="Is it still working?" text={said ?? 'Asks one harmless question.'}><Button small disabled={busy} onClick={test}>{busy ? 'One moment' : 'Test it'}</Button></Row>}
        {!atDesk() ? <Desk what="disconnect" /> : <Row title="Disconnect" text="The app forgets the key."><Button small look="quiet" onClick={() => void attempt(async () => take(await client.ask('services.leave', { service: s.id })))}>Disconnect</Button></Row>}
      </> : <Join s={s} />}
    </Page>
  )
}

type Use = NonNullable<AccountService['own']>['actions'][number]['use']
const USE: Record<Use, string> = { off: 'Off', asks: 'Asks first', reads: 'Only looks' }
/** The same as in the service. */
const MOST = 8
/** A server the user added: what of it the AI may use, and what of that without a question. */
function OwnPage({ s, own, said, busy, test }: { s: AccountService; own: NonNullable<AccountService['own']>; said: string | null; busy: boolean; test: () => void }): ReactNode {
  const on = own.actions.filter((a) => a.use !== 'off'), [full, setFull] = useState(false)
  const use = (name: string, to: Use): void => {
    const next = own.actions.map((a) => (a.name === name ? { ...a, use: to } : a)).filter((a) => a.use !== 'off')
    if (next.length > MOST) { setFull(true); return }
    setFull(false); void attempt(async () => take(await client.ask('services.pick', { service: s.id, actions: next.map((a) => ({ name: a.name, reads: a.use === 'reads' })) })))
  }
  return (
    <Page title={s.name} lead={`${s.what} ${stateOf(s)}`}>
      {joined(s) ? <>
        <Signs all={[['tune', 'In your chats', 'You turn it on in the menu Modes below the message box, or the AI asks you to.']]} />
        {atDesk() && <Row title="Is it still working?" text={said ?? 'Asks it once more what it can do.'}><Button small disabled={busy} onClick={test}>{busy ? 'One moment' : 'Test it'}</Button></Row>}
      </> : s.way !== 'none' ? <Join s={s} /> : s.trouble && <p className="web-said failed" role="status">{s.trouble}</p>}
      {own.actions.length > 0 && <>
        <h2 className="part">What the AI may use of it</h2>
        <p className="soft">{own.actions.length > MOST ? `It offers ${own.actions.length} actions. Choose up to ${MOST}, because more of them confuse the AI. ` : ''}Only the maker of the server knows what an action really does. So you see what is sent and are asked each time, unless you say that it only looks something up.{joined(s) && !on.length && ' Nothing is turned on yet, so the AI can\'t use it.'}</p>
        {full && <p className="web-said failed" role="status">That would be more than {MOST}. Turn another one off first.</p>}
        {own.actions.map((a) => <Row key={a.name} title={a.name} text={a.about.length > 220 ? `${a.about.slice(0, 220)}…` : a.about}>{!atDesk() ? USE[a.use] : <Choice name={`${s.id} ${a.name}`} value={a.use} options={(Object.keys(USE) as Use[]).map((value) => ({ value, label: USE[value] }))} onChange={(to) => use(a.name, to)} />}</Row>)}
      </>}
      {joined(s) && own.actions.length === 0 && <p className="soft">It offers nothing the AI could use.</p>}
      {!atDesk() ? <Desk what="change" /> : <Row title="Remove it" text="The app forgets its address and its key."><Button small look="quiet" onClick={() => { up(); void attempt(async () => take(await client.ask('services.leave', { service: s.id }))) }}>Remove</Button></Row>}
    </Page>
  )
}

/** One more server, by its address. */
export function AddServer(): ReactNode {
  const [name, setName] = useState(''), [address, setAddress] = useState(''), [key, setKey] = useState(''), [busy, setBusy] = useState(false), [wrong, setWrong] = useState<string | null>(null)
  const add = (): void => {
    const before = new Set(useApp.getState().services.map((s) => s.id)); setBusy(true); setWrong(null)
    client.ask('services.add', { name, address, ...(key.trim() ? { key } : {}) }).then((all) => { take(all); const it = all.find((s) => s.own && !before.has(s.id)); if (it?.signing) window.open(it.signing.address, '_blank', 'noreferrer'); if (it) into(`service ${it.id}`) }, (e: unknown) => setWrong(wordsOf(e))).finally(() => setBusy(false))
  }
  return (
    <Page title="Add a server" lead="Many programs and services offer a server that an AI can use, called an MCP server. Its address stands in their documents.">
      <form className="add-server" onSubmit={(e) => { e.preventDefault(); if (address.trim() && !busy) add() }}>
        <label>Name<input className="field" autoComplete="off" spellCheck={false} maxLength={40} placeholder="Such as My tasks" value={name} disabled={busy} onChange={(e) => setName(e.target.value)} /></label>
        <label>Address<input className="field" autoComplete="off" spellCheck={false} placeholder="https://" value={address} disabled={busy} onChange={(e) => setAddress(e.target.value)} /></label>
        <label>Key, if it wants one<input className="field" type="password" autoComplete="off" spellCheck={false} value={key} disabled={busy} onChange={(e) => setKey(e.target.value)} /></label>
        <Button look="main" type="submit" disabled={busy || !address.trim()}>{busy ? 'Asks what it can do' : 'Add it'}</Button>
      </form>
      {wrong && <p className="web-said failed" role="status">{wrong}</p>}
      <p className="soft web-fine">Add only servers you trust. Whatever the AI writes to one goes to whoever runs it. The address and the key stay on your computer, locked by the system.</p>
    </Page>
  )
}

/** Which services this chat may use. Nothing is shown while none is connected. */
export function ChooseServices({ chosen, away, onChange }: { chosen: string[]; away: boolean; onChange: (ids: string[]) => void }): ReactNode {
  const all = useApp((s) => s.services).filter(joined), on = all.filter((s) => chosen.includes(s.id)).map((s) => s.id)
  if (!all.length) return null
  return (
    <>
      <Picks name="Your services in this chat" kind="switch" all={all.map((s) => ({ id: s.id, name: s.name, icon: serviceIcon(s), say: on.includes(s.id) || on.length < MOST_SERVICES ? `${s.what.replace(/\.$/, '')}.` : `${MOST_SERVICES} at once are the most.`, on: on.includes(s.id), off: !on.includes(s.id) && on.length >= MOST_SERVICES, act: () => onChange(on.includes(s.id) ? on.filter((x) => x !== s.id) : [...on, s.id]) }))} />
      {away && on.length > 0 && <p className="soft">This model runs elsewhere, so what it reads there goes to it too.</p>}
    </>
  )
}

/** The AI needs a service. Once it is connected the answer goes on by itself. */
export function ServiceAsk({ session, call, far }: { session: Session; call: ToolCall; far?: boolean }): ReactNode {
  const id = (call.input as { service?: string }).service, s = useApp((x) => x.services.find((y) => y.id === id)), [sent, setSent] = useState(false), before = useRef<boolean | null>(null), on = !!s && joined(s), models = useModels(), away = models.find((m) => m.id === session.modelId)?.where !== 'here'
  const answer = (decision: 'once' | 'no'): void => { setSent(true); void attempt(() => client.ask('tools.answer', { sessionId: session.id, callId: call.id, decision }).catch((e: unknown) => { setSent(false); throw e })) }
  // It was connected here, on this card, so that was the yes. One that was connected before still needs the button.
  useEffect(() => { if (!s) return; if (before.current === null) before.current = on; else if (on && !before.current && !sent && !far) answer('once') }, [on, !!s])
  if (!s) return null
  return (
    <motion.section className="ask" aria-label="Question" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.18 }}>
      <h2>{on ? `Use ${s.name} in this chat?` : `Connect ${s.name}?`}</h2>
      <p>{s.what} {s.own ? 'You are asked before each use, except for what you marked as only looking' : `It can read there${s.writes.length ? ', and asks you before it sends or changes something' : ', and change nothing'}`}.{away && ' This model runs elsewhere, so what it reads there goes to it too.'}</p>
      {!on && (far ? <Desk /> : <Join s={s} />)}
      {(on || !far) && <p className="soft">The next answer takes a little longer once, because the AI reads its instructions anew.</p>}
      <div className="ask-row">
        {on && <Button look="main" disabled={sent} onClick={() => answer('once')}>Use it</Button>}
        <Button disabled={sent} onClick={() => answer('no')}>Go on without it</Button>
      </div>
    </motion.section>
  )
}
