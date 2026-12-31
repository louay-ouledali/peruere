import { useEffect, useState, type ReactNode } from 'react'
import { AbilitiesPage } from './Abilities.tsx'
import { AddServer, ServicePage } from './Services.tsx'
import { AccountsPage } from './Accounts.tsx'
import { known } from './Bots.tsx'
import { BRAND } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, go, into, notify, saveSettings, useApp, useParts } from '../lib/store.ts'
import { Button, Page, Row, Switch } from '../ui/basics.tsx'
import { TalkSettings } from '../talk/TalkSettings.tsx'
import { VoiceSettings } from '../voice/VoiceSettings.tsx'
import { BrowserSettings, meaning } from './Using.tsx'
import { ChatsIn, ChatsOut, EverythingIn, EverythingOut, GlanceKey, QuickKey, WordsKey } from '../work/index.ts'
import { hasSide } from '../lib/side.ts'
import { Ladder } from '../ui/Ladder.tsx'
import { Icon } from '../ui/Icons.tsx'
import { Hour, Shows } from '../ui/Scenes.tsx'
import { Drawn, Ways } from '../ui/Shown.tsx'
import { useClash } from '../ui/Clash.tsx'

/** A switch that belongs to schedules and the phone as much as to the app. The phone has no window to close. */
export function StayOpen(): ReactNode {
  const on = useApp((s) => s.settings?.stayOpen)
  return <Row title="Go on when the window is closed" text={`${BRAND.name} then waits next to the clock. Bots and your phone keep working, and a click brings the window back.`}><Switch label="Go on when the window is closed" on={on === true} onChange={(stayOpen) => void saveSettings({ stayOpen })} /></Row>
}

/** How the assistant of the app speaks, in one place: one of two ways, or in words of the user's own, which stand on its page under Bots. */
function Sounds(): ReactNode {
  const { settings, bots } = useParts('settings', 'bots'), own = bots[0]?.own ? bots[0].character : ''
  const pick = (v: 'adviser' | 'plain' | 'own'): void => {
    const first = bots[0]
    if (v === 'own') { if (first) go('bots', `${first.id}/change`); return }
    if (!first || !own) return void saveSettings({ character: v })
    // The words go first. If that is refused, for example on the phone, nothing changes.
    void attempt(async () => {
      known(await client.ask('bots.change', { id: first.id, character: '' })); await saveSettings({ character: v })
      notify('Your own words are not used any more.', { name: 'Take it back', run: () => void attempt(async () => known(await client.ask('bots.change', { id: first.id, character: own }))) })
    })
  }
  return <Row title="How it sounds" text="In chats. Work in a folder is always short and factual." below={<Drawn name="How it sounds" value={own ? 'own' : settings!.character} onChange={pick} all={[{ value: 'adviser', label: 'Adviser', say: 'Says what it thinks, calmly and without flattery.', draw: <span className="said-so">“This has a weak spot. I would begin with the second step.”</span> }, { value: 'plain', label: 'Plain', say: 'Gives the facts and no opinion.', draw: <span className="said-so">“The plan has three steps. Here they are.”</span> }, { value: 'own', label: 'Your own words', say: 'You write how it speaks.', draw: own ? <span className="said-so">{own.replace(/[#*_`>]+/g, '').replace(/\s+/g, ' ').trim().split(' ').slice(0, 11).join(' ')}</span> : <Icon name="write" /> }]} />} />
}
/** How the app behaves on this computer. */
export function General(): ReactNode {
  const soonGone = useClash('unloadAfterMinutes')
  const { settings, deep } = useParts('settings', 'deep')
  const [info, setInfo] = useState<{ version: string; dataFolder: string } | null>(null)
  useEffect(() => { void attempt(async () => setInfo(await client.ask('app.info'))) }, [])
  if (!settings?.level) return null
  if (deep === 'about') return <About info={info} />
  if (deep === 'chats' && hasSide()) return <Page title="Save and bring in"><h2 className="part">Save</h2><EverythingOut /><ChatsOut /><h2 className="part">Bring in</h2><EverythingIn /><ChatsIn /></Page>
  return (
    <Page lead={`How ${BRAND.name} behaves on this computer.`}>
      <Row title="How much to show" text="In every answer, and in these settings." below={<Drawn name="How much to show" value={settings.level} onChange={(level) => void saveSettings({ level })} all={[{ value: 'vibe', label: 'Results', say: 'Only the answer.', draw: <Shows level="vibe" /> }, { value: 'between', label: 'In between', say: 'What it did, and the main choices.', draw: <Shows level="between" /> }, { value: 'advanced', label: 'Everything', say: 'Every step, switch and number.', draw: <Shows level="advanced" /> }]} />} />
      <Sounds />
      <Row title="Free the RAM" text="The model leaves the RAM when nobody uses it for this long. The next answer then starts a little later." below={<><Drawn low name="Free the RAM" value={String(settings.unloadAfterMinutes)} onChange={(v) => void saveSettings({ unloadAfterMinutes: Number(v) })} all={[['5', '5 minutes'], ['10', '10 minutes'], ['60', '1 hour'], ['0', 'Never']].map(([value, label]) => ({ value: value!, label: label!, draw: <Hour minutes={Number(value)} /> }))} />{soonGone}</>} />
      <StayOpen />
      <Row title="Tips under a new chat" text="Now and then, one thing the app can do for you."><Switch label="Tips under a new chat" on={settings.tips !== false} onChange={(tips) => void saveSettings({ tips })} /></Row>
      {window.bridge.quick && <Row title="Quick question" text="This key opens a small window above every program, for one question." more="Escape closes it. The key is off until you choose one, and it only works while the app is open."><QuickKey /></Row>}
      {window.bridge.quick && !window.bridge.glance && <p className="soft">Asking about the screen and better words anywhere work on Windows only for now.</p>}
      {!window.bridge.quick && window.bridge.name && !window.bridge.glance && <p className="soft">Keys that work in every program aren’t possible on this desktop yet. Choose Xorg instead of Wayland when you sign in to Linux, and there is a key for a quick question and one for dictating.</p>}
      {window.bridge.glance && <Row title="Ask about the screen" text="Press this key in any program, and ask about the window in front or a piece of it." more="Off until you choose a key. The picture is taken only when you press it, and it is gone when the small window closes. What you ask about becomes a chat."><GlanceKey /></Row>}
      {window.bridge.rewrite && <Row title="Better words anywhere" text="Mark words in any program and press this key. The AI makes them better, shorter or friendlier, translates or explains them, and puts them back." more="Off until you choose a key. It reads only what you marked, and only when you press it. Nothing of it is kept."><WordsKey /></Row>}
      <Ways all={[
        { icon: 'folder', title: 'Where files from the web go', text: settings.downloadsFolder, go: () => void attempt(async () => { const f = await window.bridge.pick('folder'); if (f) await saveSettings({ downloadsFolder: f }) }) },
        hasSide() && { icon: 'download', title: 'Save and bring in', text: 'All that is yours in one file, or chats from ChatGPT or Claude.', go: () => into('chats') },
        { icon: 'play', title: 'Introduction', text: 'See the first steps once more. Your chats and models stay.', go: () => void saveSettings({ level: null }) },
        { icon: 'book', title: `About ${BRAND.name}`, text: info ? `Version ${info.version}. It sends nothing about you or your use.` : undefined, go: () => into('about') },
      ]} />
    </Page>
  )
}

/** What is planned, said as plans. */
const PLANS = [
  ['Phone from anywhere', 'At home your phone already works. Later it reaches your computer from outside too, through a relay that can’t read anything.'],
  ['Public release', 'Signed installers, updates, a guide and a security review. Open source under Apache 2.0.'],
] as const
function About({ info }: { info: { version: string; dataFolder: string } | null }): ReactNode {
  return (
    <Page title={`About ${BRAND.name}`}>
      {info && <Row title={`Version ${info.version}`} text="Open source. The app sends nothing about you or your use." />}
      {info && <Row title="Your chats and settings" text={`They are only on this computer, in ${info.dataFolder}`} />}
      <h2 className="part">What comes later</h2>
      <p className="soft">None of this works yet.</p>
      {PLANS.map(([name, text]) => <Row key={name} title={name} text={text} />)}
    </Page>
  )
}

export function Voice(): ReactNode {
  const level = useApp((s) => s.settings?.level)
  return level ? <Page lead="Everything is heard on this computer, and no recording is kept."><h2 className="part">Speak instead of typing</h2><VoiceSettings level={level} /><h2 className="part">Talk with it</h2><p className="soft">It answers with a voice, and you can cut in.</p><TalkSettings level={level} /></Page> : null
}

type Allowed = { folder: string; key: string }
/** What the AI may do without asking. */
export function Permissions(): ReactNode {
  const unchecked = useClash('checks')
  const { settings, deep } = useParts('settings', 'deep')
  const [allowed, setAllowed] = useState<Allowed[] | null>(null)
  useEffect(() => { void attempt(async () => setAllowed(await client.ask('permissions.list'))) }, [])
  if (!settings) return null
  const commands = (allowed ?? []).filter((a) => a.folder !== '@computer'), places = (allowed ?? []).filter((a) => a.folder === '@computer')
  // Pages that lie under another one have both names, so Back leads to the one before.
  const at = deep?.split('/').at(-1)
  if (at === 'accounts') return <AccountsPage />
  if (at === 'add server') return <AddServer />
  if (at?.startsWith('service ')) return <ServicePage id={at.slice(8)} />
  if (at === 'abilities') return <AbilitiesPage />
  if (deep === 'allowed') return <AlwaysAllowed read={!!allowed} commands={commands} places={places} onForget={(a) => void attempt(async () => { await client.ask('permissions.forget', a); setAllowed(await client.ask('permissions.list')) })} />
  const usual = settings.level === 'vibe' ? 'ask-always' : 'ask-risky'
  const now = settings.asks.work ?? usual
  return (
    <Page lead="What the AI may do without asking you.">
      <Row title="New work" text="How it begins. You can change it in each chat." below={<Ladder now={now} onPick={(work) => void saveSettings({ asks: { work } })} />} />
      <Row below={unchecked} title="Check finished work" text="Asked for several things at once? Then it looks whether each is there." more="Right after the answer, with a model on this computer, and only while it is plugged in. You always come first."><Switch on={settings.checks} label="Check finished work" onChange={(checks) => void saveSettings({ checks })} /></Row>
      <Ways all={[
        { icon: 'done', title: 'Always allowed', text: !allowed ? '' : allowed.length ? [commands.length && `${commands.length} ${commands.length === 1 ? 'command' : 'commands'}`, places.length && `${places.length} ${places.length === 1 ? 'site or program' : 'sites and programs'}`].filter(Boolean).join(', ') : 'Nothing yet. When a question comes, you can say yes for good.', go: () => into('allowed') },
        { icon: 'person', title: 'Your accounts', text: 'Which models may send, publish or change something there by themselves.', go: () => into('accounts') },
        { icon: 'wrench', title: 'What it can use', text: 'Its tools, the programs on this computer, and services.', go: () => into('abilities') },
      ]} />
      <h2 className="part">Its browser</h2>
      <BrowserSettings />
    </Page>
  )
}

function AlwaysAllowed({ read, commands, places, onForget }: { read: boolean; commands: Allowed[]; places: Allowed[]; onForget: (a: Allowed) => void }): ReactNode {
  return (
    <Page title="Always allowed" lead="These go on without a question. Pages where it would pay, send, delete or agree to something are still asked every time.">
      {places.length > 0 && <h2 className="part">Pages and programs</h2>}
      {places.map((a) => <Row key={a.key} title={meaning(a.key)}><Button small onClick={() => onForget(a)}>Ask again</Button></Row>)}
      {commands.length > 0 && <h2 className="part">Commands</h2>}
      {commands.map((a) => <Row key={a.folder + a.key} title={a.key} text={a.folder}><Button small onClick={() => onForget(a)}>Ask again</Button></Row>)}
      {read && !commands.length && !places.length && <p className="soft">Nothing yet. When a question comes, you can say yes for good.</p>}
    </Page>
  )
}
