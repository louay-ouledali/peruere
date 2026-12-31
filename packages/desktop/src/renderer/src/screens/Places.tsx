import { Waits } from '../ui/Waits.tsx'
import { useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { hits, pagesWith, useSeek, type Topic } from '../lib/seek.ts'
import { go, up, useApp } from '../lib/store.ts'
import { ServicesPage } from './Abilities.tsx'
import { BotsPage } from './Bots.tsx'
import { Schedules } from './Schedules.tsx'
import { Elsewhere, NAMES, Seek } from './Topics.tsx'
import { later } from '../ui/onview.tsx'
import { WebPage } from './Web.tsx'

const Cloud = later(() => import('./Connections.tsx').then((m) => m.Cloud))
const PictureShop = later(() => import('./PictureShop.tsx').then((m) => m.PictureShop))
const Models = later(() => import('./Models.tsx').then((m) => m.Models))
const Ready = later(() => import('./Ready.tsx').then((m) => m.Ready))
const Store = later(() => import('./Store.tsx').then((m) => m.Store))
const VoiceShop = later(() => import('./VoiceShop.tsx').then((m) => m.VoiceShop))

interface Part { id: Topic; name: string; page: () => ReactNode; /** Reached from inside another part, so it isn't offered beside it. */ under?: true }
/** The main places. Each has a name of its own and a few parts, and none of them is a setting. */
export const PLACES: { name: string; /** Its parts are the headings themselves, and its name doesn't stand above them. */ big?: true; parts: Part[] }[] = [
  { name: 'Store', big: true, parts: [{ id: 'store', name: 'Models', page: Store }, { id: 'ready', name: 'Bots', page: Ready }, { id: 'loras', name: 'Pictures', page: PictureShop }, { id: 'voices', name: 'Voices', page: VoiceShop }] },
  { name: 'Models', parts: [{ id: 'models', name: 'Models', page: Models }] },
  // Whatever is outside of this computer is connected in one place: services, models of a company, and searches.
  { name: 'Connectors', parts: [{ id: 'services', name: 'Services', page: ServicesPage }, { id: 'connections', name: 'Cloud models', page: Cloud }, { id: 'web', name: 'Web', page: WebPage }] },
  // The page of one job is reached from its bot, so it has no name of its own up there.
  { name: 'Bots', parts: [{ id: 'bots', name: 'Bots', page: BotsPage }, { id: 'schedules', name: 'Jobs', page: Schedules, under: true }] },
]
export const placeOf = (screen: string): (typeof PLACES)[number] | undefined => PLACES.find((p) => p.parts.some((x) => x.id === screen))

/** A main place: its name, its parts in the same line, and the chosen one below. */
export function Place({ topic }: { topic: Topic }): ReactNode {
  const place = placeOf(topic)!, deep = useApp((s) => s.deep), words = useSeek((s) => s.words), at = place.parts.findIndex((p) => p.id === topic), Shown = place.parts[at]!.page, body = useRef<HTMLDivElement>(null)
  const last = useRef({ topic, at, deep, way: 0 })
  if (last.current.topic !== topic || last.current.deep !== deep) { const same = place.parts.some((p) => p.id === last.current.topic); last.current = { topic, at, deep, way: !same ? 0 : last.current.topic !== topic ? Math.sign(at - last.current.at) : deep ? 1 : -1 } }
  // Whoever came here from the search of the settings still sees it, and what it found.
  const has = !!words && (deep !== null || pagesWith(words, NAMES).has(topic))
  useLayoutEffect(() => { if (has) body.current?.querySelector('.row.hit')?.scrollIntoView({ block: 'nearest' }) }, [has, words, topic])
  const key = (e: KeyboardEvent): void => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!by) return
    e.preventDefault()
    const next = place.parts[(at + by + place.parts.length) % place.parts.length]!
    go(next.id); (e.currentTarget.children[place.parts.indexOf(next)] as HTMLElement | undefined)?.focus()
  }
  return (
    <section className={`topics main-place ${words ? 'searched' : ''}`} aria-label={place.name}>
      {words && <><Seek topic={topic} /><Elsewhere shown={place.parts.map((p) => p.id)} /></>}
      <header className={`place-head ${place.big ? 'big' : ''}`}>
        <h1 className={place.big ? 'unseen' : ''}>{place.name}</h1>
        {place.parts.filter((p) => !p.under).length > 1 && <div role="tablist" aria-label={place.name} onKeyDown={key}>{place.parts.map((p, i) => <button key={p.id} type="button" role="tab" aria-selected={i === at} tabIndex={i === at ? 0 : -1} className={words && hits(words, NAMES[p.id]!) ? 'hit' : ''} onClick={() => (i === at ? up() : go(p.id))}>{p.name}</button>)}</div>}
      </header>
      <div ref={body} className={`topics-body ${has ? 'seeking' : ''}`} key={`${topic} ${deep}`}>
        <motion.div initial={last.current.way ? { x: last.current.way * 40, opacity: 0 } : { opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.26, ease: [0.2, 0.8, 0.2, 1] }}><Waits><Shown /></Waits></motion.div>
      </div>
    </section>
  )
}
