import { useEffect, useState, type ReactNode } from 'react'
import type { ProgramHere, WebService } from '@app/shared'
import { client } from '../lib/client.ts'
import { SERVICE_KINDS, serviceIcon } from '../lib/kinds.ts'
import { atDesk, hasSide } from '../lib/side.ts'
import { attempt, go, into, newChat, useApp, useParts } from '../lib/store.ts'
import { writeWords } from '../lib/words.ts'
import { DayView } from '../work/index.ts'
import { Button, Page, Row, Switch } from '../ui/basics.tsx'
import { Icon, type IconName } from '../ui/Icons.tsx'
import { Maker } from '../ui/Maker.tsx'
import { ByKind, Ways, type Way } from '../ui/Shown.tsx'
import { AccountsPage, useAccounts } from './Accounts.tsx'
import { AddServer, ServicePage, stateOf } from './Services.tsx'

/** What it always has, in the words of the user. The model hears the same from about_this_app. */
const OWN: { title: string; say?: string; all: [IconName, string][] }[] = [
  { title: 'In every chat', all: [['search', 'Looks things up'], ['clip', 'Reads what you send'], ['report', 'Makes PDF, Word, Excel and PowerPoint'], ['rise', 'Draws charts'], ['picture', 'Reads pictures, if the model can see'], ['talk', 'Talks with you']] },
  { title: 'When a chat becomes work', say: 'It asks before anything risky.', all: [['folder', 'Files in one folder'], ['terminal', 'Commands there'], ['globe', 'A browser of its own'], ['screen', 'Your programs, on Windows']] },
  { title: 'What it never touches', all: [['key', 'Your browser and its sign-ins'], ['terminal', 'Terminals you opened'], ['phone', 'Your phone'], ['clock', 'The icons beside the clock']] },
]
const named = (p: ProgramHere): string => `${p.about}.${p.signedIn ? ' Signed in.' : p.signedIn === false ? ' Not signed in.' : ''}`
const joined = (s: WebService): boolean => s.on && s.state !== 'needs'

/** What is new at each connected service, in a few words. Asked only while somebody looks at the list. */
function useNews(open: boolean): Record<string, string> {
  const [news, setNews] = useState<Record<string, string>>({})
  useEffect(() => { if (!open) return; let on = true; client.ask('services.glance').then((all) => { if (on) setNews(Object.fromEntries(all.map((x) => [x.id, x.text]))) }, () => {}); return () => { on = false } }, [open])
  return news
}
/** What the AI can reach for the user at other companies. What is connected comes first. */
export function ServicesPage(): ReactNode {
  const { services, deep } = useParts('services', 'deep'), [all] = useAccounts(), at = deep?.split('/').at(-1), github = all?.github, news = useNews(!deep)
  if (at === 'accounts') return <AccountsPage />
  if (at === 'add server') return <AddServer />
  if (at?.startsWith('service ')) return <ServicePage id={at.slice(8)} />
  if (at === 'day') return <Page title="Your day"><DayView {...(hasSide() ? { onAsk: (text: string) => { newChat(); writeWords('new', text) } } : {})} /></Page>
  const on = services.filter((s) => s.state !== 'off'), off = services.filter((s) => s.state === 'off'), signed = !!github && github.way !== 'none'
  const way = (s: (typeof services)[number]): Way => ({ icon: serviceIcon(s), title: s.name, text: s.state === 'on' && news[s.id] ? news[s.id] : s.state === 'off' || s.state === 'on' ? s.what : `${s.what} ${stateOf(s)}`, calls: s.state === 'ended', go: () => into(`service ${s.id}`) })
  const git: Way | null = github ? { sign: <Maker name="GitHub" size={23} plain />, title: 'GitHub', text: signed ? news['github'] ?? `Signed in${github.name ? ` as ${github.name}` : ''}.` : 'Your code and tasks. What is public it can read anyway.', go: () => into('accounts') } : null
  return (
    <Page lead="Your mail, your notes, your code. The AI reaches only what you connect here, and asks before it sends or changes something.">
      <ByKind all={[{ name: 'Connected', ways: [...on.map(way), signed && git] }, ...SERVICE_KINDS.map(([group, name]) => ({ name, ways: [...off.filter((s) => s.group === group).map(way), group === 'code' && !signed && git] })),
        { name: 'And more', ways: [...off.filter((s) => !s.group).map(way), { icon: 'sun', title: 'Your day', text: 'Your dates, the weather and headlines on one page. Without an account.', go: () => into('day') }, atDesk() && { icon: 'plus', title: 'Your own server', text: 'Everything else that offers an MCP server.', go: () => into('add server') }] }]} />
    </Page>
  )
}

/** The whole map: its tools, the programs and services, and what is missing. */
export function AbilitiesPage(): ReactNode {
  const [all, set] = useAccounts(), { web, services } = useParts('web', 'services'), [looks, setLooks] = useState(false), [more, setMore] = useState(false), connected = useApp((s) => s.connected)
  if (!all) return null
  const { programs, absent } = all, joinedTo = services.filter((s) => s.state !== 'off').map((s) => s.name), whole = web?.services.filter((s) => s.whole) ?? [], on = whole.filter(joined)
  const turn = (name: string, to: boolean): void => void attempt(async () => set(await client.ask('programs.turn', { name, on: to })))
  return (
    <Page title="What it can use" lead="Everything the AI has here, and what it could have.">
      <div className="owns">{OWN.map((o) => <section key={o.title}><h3>{o.title}</h3><ul>{o.all.map(([icon, text]) => <li key={text}><Icon name={icon} />{text}</li>)}</ul>{o.say && <p>{o.say}</p>}</section>)}</div>
      <Ways all={[
        { icon: 'globe', title: 'Searching the web', text: on.length ? `Through ${on.map((s) => s.name).join(', ')}.` : 'Open sources such as Wikipedia. A search service finds more.', go: () => go('web') },
        { icon: 'plug', title: 'Services', text: joinedTo.length ? `Connected: ${joinedTo.join(', ')}.` : 'Mail, notes, videos and more. None is connected.', go: () => go('services') },
      ]} />
      <h2 className="part">Programs on this computer</h2>
      <Row title={programs.length ? `${programs.length} found` : 'None found'} text="In work it can start these as commands. One you turn off is not started, except by a script of your project."><Button small disabled={looks || !connected} onClick={() => { setLooks(true); void attempt(async () => set(await client.ask('programs.look'))).finally(() => setLooks(false)) }}>{looks ? 'Looking' : 'Look again'}</Button></Row>
      <div className="tools">{programs.map((p) => <div key={p.name}><span><b>{p.name}</b><small>{named(p)}</small></span><Switch label={`The AI may use ${p.name}`} on={!p.off} onChange={(to) => turn(p.name, to)} /></div>)}</div>
      {absent.length > 0 && <><Row title={`${absent.length} more it can offer to install`} text="You then see the name, the maker and the size first."><Button small onClick={() => setMore(!more)}>{more ? 'Hide them' : 'Show them'}</Button></Row>{more && <ul className="absent">{absent.map((p) => <li key={p.name}><b>{p.name}</b><small>{p.about}</small></li>)}</ul>}</>}
    </Page>
  )
}
