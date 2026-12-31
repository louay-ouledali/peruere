import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { dollars } from '@app/shared'
import { openFind } from '../lib/find.ts'
import { bytes, when } from '../lib/format.ts'
import { memoryCaption } from '../lib/memory.ts'
import { plainName, useModels } from '../lib/models.ts'
import { go, useApp, useParts, type Screen } from '../lib/store.ts'
import { momentText } from '../lib/times.ts'
import { Drawn } from '../ui/Logo.tsx'

/** The words stand on a circle around the logo, four on each side, from the top down. Degrees, from the right and then downwards. More than eight would crowd it: everything else has its place in the settings. */
const WORDS: { screen: Screen; name: string; at: number }[] = [
  { screen: 'store', name: 'Store', at: -42 }, { screen: 'models', name: 'Models', at: -14 }, { screen: 'bots', name: 'Bots', at: 14 }, { screen: 'services', name: 'Connectors', at: 42 },
  { screen: 'memory', name: 'Memory', at: 222 }, { screen: 'team', name: 'Team', at: 194 }, { screen: 'phone', name: 'Phone', at: 166 }, { screen: 'settings', name: 'Settings', at: 138 },
]
const SIDE = WORDS.length / 2
/** Pages without a word of their own here, and where they belong. */
const INSIDE: Partial<Record<Screen, Screen>> = { look: 'settings', voice: 'settings', permissions: 'settings', better: 'settings', computer: 'settings', web: 'services', programs: 'settings', ready: 'store', connections: 'services', loras: 'store', schedules: 'bots' }
const FAR = 312

interface Caption { text: string; /** Somebody has to look at this. */ now?: boolean; /** Where that is, when it isn't behind the word itself. */ to?: Screen }
/** One short line below each word: how it is right now. */
export function useCaptions(): Record<string, Caption> {
  const { outside, downloads, settings, engine, phones, teams, hardware, schedules, web, better, facts, bots, services } = useParts('outside', 'downloads', 'settings', 'engine', 'phones', 'teams', 'hardware', 'schedules', 'web', 'better', 'facts', 'bots', 'services'), models = useModels()
  const free = useApp((s) => (s.meter ? bytes(s.meter.ramFree) : null))
  const spent = outside.connections.reduce((n, c) => n + c.month.usd, 0), running = Object.values(downloads).filter((d) => d.state === 'running' || d.state === 'checking'), total = running.reduce((n, d) => n + d.totalBytes, 0)
  const name = engine.modelId ? models.find((m) => m.id === engine.modelId)?.name ?? plainName(engine.modelId) : '', here = models.filter((m) => m.where === 'here').length
  const people = Object.values(teams).flatMap((v) => (v.team ? [v.team.name] : [])), stops = Object.values(teams).some((v) => v.team?.clashes.some((c) => c.kind === 'part' && !c.settled))
  const phone = phones?.phones.find((p) => p.here) ?? phones?.phones[0]
  const asks = schedules.find((s) => s.runs[0]?.state === 'needs-you' || (s.on && s.problem)), soon = schedules.flatMap((s) => (s.next ? [s] : [])).sort((a, b) => a.next!.localeCompare(b.next!))[0]
  const trial = better?.trial?.state === 'ready'
  const joined = services.filter((s) => s.state !== 'off').map((s) => s.name)
  const on = bots.filter((b) => b.on).slice(1), unread = bots.find((b) => b.loaded)
  return {
    bots: unread ? { text: `Read ${unread.name} first`, now: true } : { text: on.length ? (on.length < 3 ? on.map((b) => b.name).join(' and ') : `${on.length} besides ${bots[0]!.name}`) : bots.length > 1 ? 'Turn one on' : bots[0]?.name ?? '' },
    schedules: asks ? { text: `${asks.title} ${asks.problem ? 'can’t run' : 'needs you'}`, now: true } : { text: soon ? `${soon.title}, ${momentText(new Date(soon.next!), new Date())}` : unread ? `Read ${unread.name} first` : schedules.some((s) => s.on) ? `${schedules.filter((s) => s.on).length} asleep until something happens` : schedules.length ? 'All are off' : 'They wake when something happens', ...(!soon && unread ? { now: true, to: 'bots' as const } : {}) },
    store: { text: 'Models, bots, pictures, voices' },
    services: { text: joined.length ? joined.slice(0, 2).join(' and ') + (joined.length > 2 ? ` and ${joined.length - 2} more` : '') : 'Mail, notes, calendar and more' },
    models: { text: total > 0 ? `Downloading, ${Math.floor((running.reduce((n, d) => n + d.bytes, 0) / total) * 100)}%` : engine.state === 'failed' ? 'The model stopped' : engine.state === 'starting' ? `Loading ${name}` : engine.state !== 'stopped' && name ? `${name} is ready` : here ? `${here === 1 ? '1 model' : `${here} models`} on this computer` : 'Choose your first one' },
    connections: { text: !outside.connections.length ? 'Stronger models, if you want' : spent > 0 ? `${dollars(spent)} this month` : outside.connections.map((c) => c.name).slice(0, 2).join(', '), now: settings?.monthlyBudgetUsd != null && spent >= settings.monthlyBudgetUsd * 0.8 && spent > 0 },
    web: { text: settings?.web === false ? 'Turned off' : web?.services.some((s) => s.hasKey || s.address) ? 'With a search of your own' : 'Search, pictures and maps' },
    better: trial ? { text: 'A trial waits for your yes or no', now: true } : { text: better?.job ? 'Working on it' : better?.look.found.length ? `${better.look.found.length === 1 ? '1 suggestion' : `${better.look.found.length} suggestions`}` : 'Profiles, measuring, newer things' },
    computer: { text: free ? `${free} of RAM are free` : hardware ? 'What it can do' : 'Reading your hardware' },
    memory: { text: memoryCaption(facts, settings?.remembers) },
    settings: trial ? { text: 'A trial waits for your yes or no', now: true, to: 'better' } : { text: 'Look, voice, permissions' },
    team: stops ? { text: 'Work stopped, have a look', now: true } : { text: people.length ? people.slice(0, 2).join(', ') : 'Work on one project with others' },
    phone: phones?.asking ? { text: 'A phone wants in', now: true } : { text: phone ? (phone.here ? 'Connected now' : `Last here ${when(phone.seen).toLowerCase()}`) : 'Your chats on your phone' },
  }
}

/** The menu. It covers everything, and the ring turns to the word somebody points at. Each of its two stars points only to the words of its own side. When one has reached the last word of its side, the other already stands at the first of the next, so the ring swings back and never spins. */
export function Ring(): ReactNode {
  const captions = useCaptions(), screen = useApp((s) => s.screen)
  const [at, setAt] = useState(() => Math.max(0, WORDS.findIndex((w) => w.screen === (INSIDE[screen] ?? screen))))
  const words = useRef<(HTMLButtonElement | null)[]>([]), before = useRef(document.activeElement as HTMLElement | null)
  const right = at < SIDE, angle = WORDS[at]!.at + (right ? 90 : -90)
  const close = (): void => useApp.setState({ menu: false })
  useEffect(() => { words.current[at]?.focus({ preventScroll: true }); const was = before.current; return () => { if (useApp.getState().screen === screen && was?.isConnected) was.focus({ preventScroll: true }) } }, [])
  const key = (e: KeyboardEvent): void => {
    const by = e.key === 'Tab' ? (e.shiftKey ? -1 : 1) : e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : (e.key === 'ArrowLeft' && right) || (e.key === 'ArrowRight' && !right) ? SIDE : 0
    if (e.key === 'Escape') { e.preventDefault(); close() }
    // Whoever begins to type is looking for something.
    else if (/^[\p{L}\p{N}]$/u.test(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); openFind(e.key) }
    if (by) { e.preventDefault(); words.current[(at + by + WORDS.length) % WORDS.length]?.focus() }
  }
  return (
    <motion.div className="ring" role="dialog" aria-modal="true" aria-label="Menu" initial={false} exit={{ opacity: 0, transition: { duration: 0 } }} onKeyDown={key} onClick={close}>
      <motion.div className="ring-big" data-side={right ? 'right' : 'left'} style={{ x: '-50%', y: '-50%' }}><Drawn of="ring" style={{ rotate: `${angle}deg` }} /></motion.div>
      <Drawn of="mark" className="ring-mark" />
      {WORDS.map((w, i) => {
        const x = Math.cos((w.at * Math.PI) / 180) * FAR, y = Math.sin((w.at * Math.PI) / 180) * FAR, c = captions[w.screen]!
        return (
          <button key={w.screen} ref={(el) => { words.current[i] = el }} type="button" className={`ring-word ${x < 0 ? 'to-left' : ''} ${i === at ? 'on' : ''}`} style={{ top: `calc(50% + ${Math.round(y - 38)}px)`, [x < 0 ? 'right' : 'left']: `calc(50% + ${Math.round(Math.abs(x))}px)` }}
            onMouseEnter={() => setAt(i)} onFocus={() => setAt(i)} onClick={(e) => { e.stopPropagation(); go(c.to ?? w.screen) }}>
            <b>{w.name}</b><span className={c.now ? 'now' : ''}>{c.text}</span>
          </button>
        )
      })}
      <p className="ring-type">Type to find anything</p>
    </motion.div>
  )
}
