import { lazy, Suspense, type ReactNode } from 'react'
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react'
import { BRAND } from '@app/shared'
import { useApp, useParts } from '@desk/lib/store.ts'
import { Talk } from '@desk/talk/Talk.tsx'
import { Logo } from '@desk/ui/Logo.tsx'
import { Whisper } from '@desk/ui/Tell.tsx'
import { broken, Safe } from '@desk/ui/Safe.tsx'
import { Chat } from './Chat.tsx'
import { Chats, SharedIn } from './Chats.tsx'
import { Computer } from './Computer.tsx'
import { Folders } from './Folders.tsx'
import { News } from './News.tsx'
import { usePocket } from './link.ts'
import { nav, useNav, type Page, type Tab } from './nav.ts'
import { Pair } from './Pair.tsx'
import { Inside, Settings, ThisPhone } from './Settings.tsx'
import { Head } from './ui.tsx'
import { ServicesPage } from '@desk/screens/Abilities.tsx'

// Loaded when they are first opened, so the chats are there at once.
const Terminals = lazy(() => import('./Terminal.tsx').then((m) => ({ default: m.Terminals })))
const Models = lazy(() => import('@desk/screens/Models.tsx').then((m) => ({ default: m.Models })))
const Store = lazy(() => import('@desk/screens/Store.tsx').then((m) => ({ default: m.Store })))
const Ready = lazy(() => import('@desk/screens/Ready.tsx').then((m) => ({ default: m.Ready })))
const Cloud = lazy(() => import('@desk/screens/Connections.tsx').then((m) => ({ default: m.Cloud })))
const General = lazy(() => import('@desk/screens/Settings.tsx').then((m) => ({ default: m.General })))
const LookPage = lazy(() => import('@desk/screens/Look.tsx').then((m) => ({ default: m.LookPage })))
const Voice = lazy(() => import('@desk/screens/Settings.tsx').then((m) => ({ default: m.Voice })))
const Permissions = lazy(() => import('@desk/screens/Settings.tsx').then((m) => ({ default: m.Permissions })))
const Team = lazy(() => import('@desk/screens/Team.tsx').then((m) => ({ default: m.TeamPage })))
const WebPage = lazy(() => import('@desk/screens/Web.tsx').then((m) => ({ default: m.WebPage })))
const BetterPage = lazy(() => import('@desk/screens/Better.tsx').then((m) => ({ default: m.BetterPage })))
const Schedules = lazy(() => import('@desk/screens/Schedules.tsx').then((m) => ({ default: m.Schedules })))
const MemoryPage = lazy(() => import('@desk/screens/Memory.tsx').then((m) => ({ default: m.MemoryPage })))
const BotsPage = lazy(() => import('@desk/screens/Bots.tsx').then((m) => ({ default: m.BotsPage })))
const Machine = lazy(() => import('@desk/screens/Computer.tsx').then((m) => ({ default: m.ComputerPage })))

const TABS: [Tab, string][] = [['chats', 'Chats'], ['models', 'Models'], ['computer', 'Computer'], ['settings', 'Settings']]
const DEEP = { x: '100%' }, UNDER = { x: '-24%', opacity: 0.4 }, HERE = { x: 0, opacity: 1 }

export function App(): ReactNode {
  const { begun, hello } = usePocket()
  return (
    <MotionConfig reducedMotion="user">
      {!begun ? <main className="middle begin"><Logo size={208} loading /><h1>{BRAND.name}</h1></main> : !hello?.paired ? <Pair /> : <Frame />}
      <Whisper />
    </MotionConfig>
  )
}

function Frame(): ReactNode {
  const { tab, pages, way } = useNav(), page = pages.at(-1), still = useReducedMotion(), needs = useApp((s) => s.sessions.filter((x) => x.state === 'needs-you').length)
  const move = still || !way ? { initial: false as const, exit: { opacity: 0, transition: { duration: 0 } } } : { initial: way > 0 ? DEEP : UNDER, exit: way > 0 ? UNDER : DEEP }
  return (
    <div className="frame">
      <Talk />
      <div className="stack-of-pages">
        <AnimatePresence initial={false}>
          <motion.div key={page ? `${pages.length} ${page.kind}` : tab} className="page-of-stack" style={{ zIndex: pages.length }} {...move} animate={HERE} transition={{ type: 'spring', stiffness: 560, damping: 52 }}>
            <Suspense fallback={<div className="middle begin"><Logo size={128} loading /></div>}><Safe instead={broken}>{page ? <Inner page={page} /> : tab === 'chats' ? <Chats /> : tab === 'computer' ? <Computer /> : tab === 'settings' ? <Settings /> : <ModelsTab />}</Safe></Suspense>
          </motion.div>
        </AnimatePresence>
      </div>
      {!page && <nav className="tabbar" aria-label="Places">{TABS.map(([t, name]) => <button key={t} type="button" aria-current={t === tab ? 'page' : undefined} onClick={() => nav.tab(t)}>{name}{t === 'chats' && needs > 0 && <b aria-label={`${needs} need your answer`}>{needs}</b>}</button>)}</nav>}
      <Folders /><SharedIn />
    </div>
  )
}
function ModelsTab(): ReactNode {
  const { connected, deep } = useParts('connected', 'deep')
  return <div className={`screen inside ${deep ? 'deep' : ''}`}><Head title="Models" />{connected ? <Models /> : <p className="soft empty">Your computer has to answer first.</p>}</div>
}
function Inner({ page }: { page: Page }): ReactNode {
  if (page.kind === 'chat') return <Chat />
  if (page.kind === 'terminal') return <Terminals folder={page.folder} />
  if (page.kind === 'phone') return <ThisPhone />
  if (page.kind === 'news') return <News />
  if (page.kind === 'machine') return <Inside title="What it can run"><Machine /></Inside>
  if (page.kind === 'store-offer') return <Inside title={page.card.name}>
    <p>{page.card.about}</p><p>{page.card.fits}</p><p>Download at your computer.</p>
  </Inside>
  if (page.kind === 'store') return <Inside title="Store"><Store /></Inside>
  if (page.kind === 'ready') return <Inside title="Ready bots"><Ready /></Inside>
  if (page.kind === 'schedules') return <Inside title="What bots do"><Schedules /></Inside>
  if (page.kind === 'bots') return <Inside title="Bots"><BotsPage /></Inside>
  if (page.kind === 'memory') return <Inside title="Memory"><MemoryPage /></Inside>
  if (page.kind === 'web') return <Inside title="Web"><WebPage /></Inside>
  if (page.kind === 'services') return <Inside title="Connectors"><ServicesPage /></Inside>
  if (page.kind === 'better') return <Inside title="Improve"><BetterPage /></Inside>
  if (page.kind === 'team') return <Inside title="Team"><Team /></Inside>
  if (page.kind === 'connections') return <Inside title="Cloud"><Cloud /></Inside>
  if (page.kind === 'look') return <Inside title="Look"><LookPage /></Inside>
  if (page.kind === 'voice') return <Inside title="Voice"><Voice /></Inside>
  if (page.kind === 'permissions') return <Inside title="Permissions"><Permissions /></Inside>
  return <Inside title="General"><General /></Inside>
}
