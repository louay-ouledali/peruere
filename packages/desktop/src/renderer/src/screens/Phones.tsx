import { useMemo, useState, type ReactNode } from 'react'
import { BRAND, type PhoneStatus } from '@app/shared'
import { client } from '../lib/client.ts'
import { when } from '../lib/format.ts'
import { path, qr } from '../lib/qr.ts'
import { attempt, into, useApp } from '../lib/store.ts'
import { Button, Choice, Page, Row, Sure, Switch } from '../ui/basics.tsx'
import { Reach } from '../ui/Scenes.tsx'
import { Ways } from '../ui/Shown.tsx'

/** Access for phones in the home network: on and off, who may come in, and what is protected. */
export function Phones(): ReactNode {
  const p = useApp((s) => s.phones), deep = useApp((s) => s.deep)
  const [address, setAddress] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  if (!p) return null
  if (deep === 'safe') return <Safe />
  const chosen = p.addresses.find((a) => a.address === address) ?? p.addresses[0]
  const run = (ask: () => Promise<PhoneStatus>): void => { setBusy(true); void attempt(async () => useApp.setState({ phones: await ask() })).finally(() => setBusy(false)) }
  return (
    <Page lead="Your chats on your Android phone, in your own network at home.">
      {!p.asking && !p.pairing && <div className={`reach ${p.open ? 'on' : ''}`}><Reach here={p.phones.some((x) => x.here)} open={p.open} /></div>}
      <Row title="Let phones in" text={p.open ? `On. Phones reach this computer at ${new URL(p.link!).host}` : p.on ? p.why : 'Off. Nothing outside this computer can reach the app.'}>
        <Switch label="Let phones in" on={p.on} onChange={(on) => { if (!busy && (!on || chosen)) run(() => (on ? client.ask('phones.open', { address: chosen!.address }) : client.ask('phones.close'))) }} />
      </Row>
      {!p.on && !p.addresses.length && <p className="soft">This computer is not in a home network right now. Connect it to your Wi-Fi first.</p>}
      {!p.on && p.addresses.length > 1 && <Row title="Network" text={`Choose the one your phone uses. ${chosen!.address}`}><Choice name="network" value={chosen!.address} onChange={setAddress} options={p.addresses.slice(0, 4).map((a) => ({ value: a.address, label: a.name }))} /></Row>}
      {p.asking && (
        <section className="ask phone-ask" aria-label="Question">
          <h2>Let {p.asking.name} in?</h2>
          <p>The app on your phone must show the number <b>{p.asking.number}</b>. If you don’t hold a phone that shows it, say no.</p>
          <div className="ask-row"><Button look="main" disabled={busy} onClick={() => run(() => client.ask('phones.admit', { id: p.asking!.id, yes: true }))}>Let it in</Button><Button disabled={busy} onClick={() => run(() => client.ask('phones.admit', { id: p.asking!.id, yes: false }))}>No</Button></div>
        </section>
      )}
      {p.pairing && p.link && <Code link={p.link} pairing={p.pairing} pin={p.pin ?? ''} onCancel={() => run(() => client.ask('phones.pair.cancel'))} />}
      {p.phones.map((x) => <Row key={x.id} title={x.name} text={x.here ? 'Connected now' : `Last here ${when(x.seen).toLowerCase()}`}><Sure label="Remove" yes="Remove for sure" onYes={() => run(() => client.ask('phones.remove', { id: x.id }))} /></Row>)}
      {p.open && !p.pairing && !p.asking && <Row title={p.phones.length ? 'Another phone' : 'Your phone'} text="Shows a code that you scan with the app."><Button small look={p.phones.length ? 'plain' : 'main'} disabled={busy} onClick={() => run(() => client.ask('phones.pair'))}>Add a phone</Button></Row>}
      <Ways all={[{ icon: 'lock', title: 'What is protected', text: 'Everything on the way is encrypted, and anything with a risk asks for your finger.', go: () => into('safe') }]} />
    </Page>
  )
}

/** What the way between phone and computer protects, and what it can't do. */
function Safe(): ReactNode {
  return (
    <Page title="What is protected">
      <Row title="Nobody in between can read along" text="The code you scan tells the phone the key of this computer. It talks to that key and no other." />
      <Row title="Anything with a risk needs your finger" text="Commands, permissions, settings, other folders, a terminal, downloads and deleting ask each time. Reading, writing and stopping don’t. For a terminal or the list of folders, one yes counts until the connection ends." />
      <Row title="A lost phone is cut off at once" text="Remove it here. Whoever holds it unlocked can read your chats until then." />
      <h2 className="part">What it can’t do</h2>
      <Row title="Reach this computer from outside" text="Only in this network. While the computer is off, the phone shows its copies of the last chats and keeps what you write until it is back." />
      <Row title="Ring by itself" text="It rings for a question only when you turn that on in the app, under Settings, This phone." />
    </Page>
  )
}

function Code({ link, pairing, pin, onCancel }: { link: string; pin: string; pairing: { code: string; until: string }; onCancel: () => void }): ReactNode {
  const code = useMemo(() => qr(`${link}#${pairing.code}.${pin}`), [link, pairing.code, pin])
  return (
    <section className="block phone-code">
      <svg viewBox={`-4 -4 ${code.length + 8} ${code.length + 8}`} role="img" aria-label="Code to scan with your phone" shapeRendering="crispEdges"><rect x="-4" y="-4" width="100%" height="100%" fill="#fff" /><path d={path(code)} fill="#000" /></svg>
      <div>
        <h2>Pair a phone</h2>
        <ol>
          <li>Install {BRAND.name} on your Android phone and connect it to the same Wi-Fi. If your computer asks whether the app may be reached, allow private networks only.</li>
          <li>Open it there, touch “Scan the code”, and hold the phone in front of this screen.</li>
          <li>Compare the number on both screens and say yes here.</li>
        </ol>
        <p className="soft">It works once, until {new Date(pairing.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.</p>
        <Button small onClick={onCancel}>Cancel</Button>
      </div>
    </section>
  )
}
