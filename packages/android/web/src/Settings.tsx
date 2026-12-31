import { useEffect, useState, type ReactNode } from 'react'
import { client } from '@desk/lib/client.ts'
import { attempt, useApp, useParts } from '@desk/lib/store.ts'
import { useCaptions } from '@desk/screens/Ring.tsx'
import { pagesWith, rowsOf, seek, useSeek, type Topic } from '@desk/lib/seek.ts'
import { Button, Row, Switch } from '@desk/ui/basics.tsx'
import { Icon } from '@desk/ui/Icons.tsx'
import { Waits } from '@desk/ui/Waits.tsx'
import { Rescan } from './Chats.tsx'
import { leave, usePocket } from './link.ts'
import { native } from './native.ts'
import { nav, type Page } from './nav.ts'
import { Head, Item, Sheet } from './ui.tsx'

export function Settings(): ReactNode {
  const connected = useApp((s) => s.connected), outside = useApp((s) => s.outside), hello = usePocket((s) => s.hello)!, captions = useCaptions(), words = useSeek((s) => s.words)
  const page = (at: Topic, title: string, text: ReactNode, kind: Exclude<Page['kind'], 'chat' | 'terminal' | 'store-offer'>): Place => ({ at, title, text, go: () => nav.go({ kind }) })
  const all: Place[] = [
    page('store', 'Store', 'More models for your computer', 'store'), page('bots', 'Bots', captions.bots!.text, 'bots'), page('services', 'Connectors', captions.services!.text, 'services'),
    page('phone', 'This phone', `Lock, notices, pairing. Belongs to ${hello.computer ?? 'your computer'}`, 'phone'), page('look', 'Look', 'Colours, backgrounds, size of the words', 'look'),
    page('settings', 'General', 'How much it shows, where files go', 'general'), page('voice', 'Voice', 'Speak instead of typing', 'voice'), page('permissions', 'Permissions', 'What the AI may do without asking', 'permissions'),
    page('connections', 'Cloud', outside.connections.length ? outside.connections.map((c) => c.name).join(', ') : 'Ollama, cloud models, your own server', 'connections'), page('web', 'Web', captions.web!.text, 'web'), page('better', 'Improve', captions.better!.text, 'better'),
    page('memory', 'Memory', captions.memory!.text, 'memory'), page('team', 'Team', 'Who works on what in your projects', 'team'),
  ]
  // Two places have their own name in the bar below. Whoever looks for something finds them here as well.
  const more: Place[] = [{ at: 'models', title: 'Models', text: captions.models!.text, go: () => nav.tab('models') }, page('computer', 'What it can run', 'Hardware, waiting times and optimizations', 'machine')]
  const found = words.trim() ? pagesWith(words, Object.fromEntries([...all, ...more].map((p) => [p.at, p.title]))) : null, shown = found ? [...all, ...more].filter((p) => found.has(p.at)) : all
  return (
    <div className="screen">
      <Head title="Settings" />
      <div className="look-for"><div className="seek"><Icon name="search" /><input type="text" maxLength={80} spellCheck={false} placeholder="Search the settings" aria-label="Search the settings" value={words} onChange={(e) => seek(e.target.value)} />{words && <button type="button" aria-label="Empty the search" onClick={() => seek('')}><Icon name="close" /></button>}</div></div>
      <div className="scroll list">
        {shown.map((p) => <Item key={p.at} leads title={p.title} text={found?.get(p.at) && p.at !== 'phone' ? rowsOf(words, p.at).join(', ') : p.text} disabled={!connected && p.at !== 'phone'} onClick={p.go} />)}
        {found && !shown.length && <p className="soft empty">Nothing is called that. Try another word for it.</p>}
        {!connected && <p className="soft empty">Everything but this phone needs your computer.</p>}
      </div>
    </div>
  )
}
interface Place { at: Topic; title: string; text: ReactNode; go: () => void }

const LOCKS = [[1, 'After 1 minute'], [5, 'After 5 minutes'], [15, 'After 15 minutes'], [60, 'After 1 hour'], [0, 'Never']] as const
export function ThisPhone(): ReactNode {
  const hello = usePocket((s) => s.hello)!, connected = useApp((s) => s.connected)
  const [locks, setLocks] = useState(false), [sure, setSure] = useState(false), [near, setNear] = useState(true)
  const tell = (h: Partial<typeof hello>): void => usePocket.setState((s) => ({ hello: { ...s.hello!, ...h } }))
  useEffect(() => { native.ask('near').then(setNear, () => {}) }, [])
  return (
    <div className="screen">
      <Head back title="This phone" />
      <div className="scroll">
        <Row title="Ring for questions and answers" text="The phone rings when a question comes, an answer is ready or something fails. For that it keeps the line to your computer open, and Android shows a lasting notice."><Switch label="Ring" on={hello.ring} onChange={(on) => void attempt(async () => tell({ ring: await native.ask('ring', { on }) }))} /></Row>
        {hello.ring && <Row title="Ringing late?" text="Some phones put apps to sleep to save the battery. Choose this app there and allow it to run."><Button small onClick={() => void native.ask('system', { page: 'battery' })}>Open</Button></Row>}
        <Item leads title="Ask for the finger when I come back" text={LOCKS.find(([m]) => m === hello.lock)?.[1]} onClick={() => setLocks(true)} />
        {!near && <Row title="Nearby devices" text="Android doesn’t let this app reach your computer. Allow “Nearby devices” in its settings."><Button small look="main" onClick={() => void native.ask('system', { page: 'app' })}>Open</Button></Row>}
        <Row title="Your computer" text={connected ? `Connected, at ${hello.computer}` : `Doesn’t answer at ${hello.computer}`}><Rescan quiet={!connected} /></Row>
        <Item title="Unpair this phone" bad onClick={() => setSure(true)} />
        <p className="soft fine">Version {hello.version}. This phone keeps copies of the last chats and what you wrote, encrypted. It talks to your computer and to nobody else.</p>
      </div>
      <Sheet open={locks} title="Ask for the finger" onClose={() => setLocks(false)}>{LOCKS.map(([m, name]) => <Item key={m} title={name} on={m === hello.lock} onClick={() => { setLocks(false); void attempt(async () => tell({ lock: await native.ask('lock', { minutes: m }) })) }} />)}</Sheet>
      <Sheet open={sure} title="Unpair this phone?" onClose={() => setSure(false)}>
        <p>{connected ? 'Its keys, the copies of chats and messages that still wait go from this phone. Your chats stay on the computer.' : 'Its keys, the copies of chats and messages that still wait go from this phone. Your chats stay on the computer. It doesn’t answer, so also remove the phone there.'}</p>
        <div className="stack"><Button look="danger" onClick={() => { setSure(false); void attempt(leave) }}>Unpair</Button><Button onClick={() => setSure(false)}>Keep it</Button></div>
      </Sheet>
    </div>
  )
}

/** A page of the desktop inside the phone's frame. */
export function Inside({ title, children }: { title: string; children: ReactNode }): ReactNode {
  const { connected, settings, deep } = useParts('connected', 'settings', 'deep')
  useEffect(() => { if (connected && title === 'Cloud') void client.ask('connections.look').catch(() => {}) }, [connected])
  return <div className={`screen inside ${deep ? 'deep' : ''}`}><Head back title={title} />{!connected ? <p className="soft empty">Your computer has to answer first.</p> : !settings?.level ? <p className="soft empty">Finish the introduction on your computer first.</p> : <Waits>{children}</Waits>}</div>
}
