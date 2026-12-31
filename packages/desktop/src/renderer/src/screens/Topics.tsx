import { Waits } from '../ui/Waits.tsx'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as KeyPress, type PointerEvent, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { pagesWith, seek, useSeek, type Topic } from '../lib/seek.ts'
import { strip, type Strip as Maths } from '../lib/strip.ts'
import { go, up, useApp } from '../lib/store.ts'
import { Icon } from '../ui/Icons.tsx'
import { MemoryPage } from './Memory.tsx'
import { General, Permissions, Voice } from './Settings.tsx'
import { useKept } from '../work/index.ts'
import { later } from '../ui/onview.tsx'
const BetterPage = later(() => import('./Better.tsx').then((m) => m.BetterPage))
const ComputerPage = later(() => import('./Computer.tsx').then((m) => m.ComputerPage))
const LookPage = later(() => import('./Look.tsx').then((m) => m.LookPage))
const Phones = later(() => import('./Phones.tsx').then((m) => m.Phones))
const ProgramsPage = later(() => import('./Programs.tsx').then((m) => m.ProgramsPage))
const TeamPage = later(() => import('./Team.tsx').then((m) => m.TeamPage))

interface Entry { id: Topic; name: string; page: () => ReactNode }
const TOPICS: Entry[] = [
  { id: 'look', name: 'Look', page: LookPage }, { id: 'settings', name: 'General', page: General }, { id: 'voice', name: 'Voice', page: Voice }, { id: 'permissions', name: 'Permissions', page: Permissions },
  { id: 'better', name: 'Improve', page: BetterPage }, { id: 'computer', name: 'Computer', page: ComputerPage },
  { id: 'memory', name: 'Memory', page: MemoryPage }, { id: 'programs', name: 'Programs', page: ProgramsPage }, { id: 'phone', name: 'Phone', page: Phones }, { id: 'team', name: 'Team', page: TeamPage },
]
/** The main places have pages of their own, in Places.tsx. The search of the settings finds them too. */
const MAIN: [Topic, string][] = [['store', 'Store'], ['services', 'Connectors'], ['ready', 'Ready bots'], ['loras', 'Pictures'], ['voices', 'Voices'], ['models', 'Models'], ['connections', 'Cloud models'], ['web', 'Web'], ['schedules', 'What bots do'], ['bots', 'Bots']]
export const NAMES: Record<string, string> = Object.fromEntries([...TOPICS.map((t) => [t.id, t.name]), ...MAIN])
const GAP = 40
/** A topic with nothing in it yet isn't offered. It is still there for whoever comes to it from somewhere else. */
function useTopics(topic: Topic): Entry[] {
  const kept = !!useKept()?.length, team = useApp((s) => Object.values(s.teams).some((v) => v.team))
  return useMemo(() => TOPICS.filter((t) => t.id === topic || (t.id === 'programs' ? kept : t.id !== 'team' || team)), [topic, kept, team])
}

/** The settings: the search, a strip of topics, and the chosen one below it. Nothing stands at the side. */
export function Topics({ topic }: { topic: Topic }): ReactNode {
  const deep = useApp((s) => s.deep), words = useSeek((s) => s.words), topics = useTopics(topic), N = topics.length, at = topics.findIndex((t) => t.id === topic), Shown = topics[at]!.page, body = useRef<HTMLDivElement>(null)
  // Which side the page comes from: the one its word was on.
  const last = useRef({ at, deep, way: 0 })
  if (last.current.at !== at || last.current.deep !== deep) { const d = ((at - last.current.at) % N + N) % N; last.current = { at, deep, way: d ? (d > N / 2 ? -1 : 1) : deep ? 1 : -1 } }
  const has = !!words && (deep !== null || pagesWith(words, NAMES).has(topic))
  useLayoutEffect(() => { if (has) body.current?.querySelector('.row.hit')?.scrollIntoView({ block: 'nearest' }) }, [has, words, topic])
  return (
    <section className="topics" aria-label={NAMES[topic]}>
      <Seek topic={topic} />
      <Strip key={N} topics={topics} at={at} onTurn={(i) => go(topics[i]!.id)} />
      <Elsewhere shown={topics.map((t) => t.id)} />
      <div ref={body} className={`topics-body ${has ? 'seeking' : ''}`} key={`${topic} ${deep}`}>
        <motion.div initial={last.current.way ? { x: last.current.way * 60, opacity: 0 } : { opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ duration: 0.3, ease: [0.2, 0.8, 0.2, 1] }}><Waits><Shown /></Waits></motion.div>
      </div>
    </section>
  )
}

/** Looks through all pages at once. The words of those that have it light up in the strip, and Enter goes from one to the next. */
export function Seek({ topic }: { topic: Topic }): ReactNode {
  const words = useSeek((s) => s.words), found = pagesWith(words, NAMES), field = useRef<HTMLInputElement>(null)
  // Going from a found page to the next may lead from the settings to a main place and back. The words stay, until somebody goes to the chats.
  useEffect(() => () => { setTimeout(() => { if (useApp.getState().screen === 'chat') seek('') }) }, [])
  // Whoever begins to type means the search, on every page.
  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      const on = document.activeElement, { menu } = useApp.getState()
      if (e.defaultPrevented || menu || e.altKey || e.metaKey || on?.matches('input, textarea, select, [contenteditable=true]') || document.querySelector('dialog[open]')) return
      if ((e.ctrlKey && e.key.toLowerCase() === 'f') || (!e.ctrlKey && /^\p{L}$/u.test(e.key))) { if (e.ctrlKey) e.preventDefault(); field.current?.focus() }
    }
    addEventListener('keydown', key)
    return () => removeEventListener('keydown', key)
  }, [])
  const step = (by: number): void => { const all = [...TOPICS.map((t) => t.id), ...MAIN.map(([id]) => id)].filter((id) => found.has(id)), i = all.indexOf(topic); if (all.length) go(all[i < 0 ? 0 : (i + by + all.length) % all.length]!) }
  const key = (e: KeyPress): void => { if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); step(e.key === 'ArrowUp' || e.shiftKey ? -1 : 1) } else if (e.key === 'Escape' && words) { e.preventDefault(); seek('') } }
  return (
    <div className="seek" onKeyDown={key}>
      <Icon name="search" /><input ref={field} type="text" maxLength={80} spellCheck={false} placeholder="Search the settings" aria-label="Search the settings" value={words} onChange={(e) => seek(e.target.value)} />
      {words.trim() && <span role="status">{found.size ? `${found.size} ${found.size === 1 ? 'page' : 'pages'}` : 'Nothing found'}</span>}
      {words && <button type="button" onClick={() => { seek(''); field.current?.focus() }}>Clear</button>}
    </div>
  )
}

/** The pages that have what is looked for and that nobody sees from here. The page of single jobs opens from their bot. */
export function Elsewhere({ shown }: { shown: Topic[] }): ReactNode {
  const words = useSeek((s) => s.words), found = pagesWith(words, NAMES), all = [...found.keys()].filter((id) => id !== 'schedules' && !shown.includes(id))
  return all.length ? <p className="seek-also"><span>{shown.some((id) => found.has(id)) ? 'Also on' : 'Found on'}</span>{all.map((id) => <button key={id} type="button" className="button plain small" onClick={() => go(id)}>{NAMES[id]}</button>)}</p> : null
}

/**
 * The topics in a row without an end. The chosen one stands in the middle, and the room between two words is always the same.
 * It turns with a click on a word, with the arrow keys, by dragging, or with the mouse wheel.
 */
function Strip({ topics, at, onTurn }: { topics: Entry[]; at: number; onTurn: (i: number) => void }): ReactNode {
  const N = topics.length, words = useSeek((s) => s.words), found = pagesWith(words, NAMES), still = useReducedMotion(), box = useRef<HTMLDivElement>(null), line = useRef<HTMLElement>(null)
  const [, redraw] = useState(0)
  /** `place` is where the strip stands, `want` where it goes. Both count on over the ends. */
  const now = useRef<{ maths: Maths | null; wide: number[]; place: number; want: number; frame: number; held: { x: number; place: number; far: number; on: number | null } | null; rolled: number }>({ maths: null, wide: [], place: at, want: at, frame: 0, held: null, rolled: 0 })
  const buttons = (): HTMLButtonElement[] => [...box.current!.querySelectorAll('button')]
  const draw = (): void => {
    const { maths, place, wide } = now.current
    if (!maths) return
    buttons().forEach((w, i) => { w.style.transform = `translate(-50%) translateX(${maths.from(i, place).toFixed(2)}px)` })
    if (line.current) line.current.style.width = `${wide[((Math.round(now.current.want) % N) + N) % N]}px`
  }
  const run = (): void => {
    const s = now.current
    cancelAnimationFrame(s.frame)
    if (still) { s.place = s.want; return draw() }
    let before = performance.now()
    const step = (t: number): void => {
      const seconds = Math.min(0.05, Math.max(0, (t - before) / 1_000))
      before = t
      s.place += (s.want - s.place) * (1 - Math.exp(-11 * seconds))
      if (Math.abs(s.want - s.place) < 0.002) { s.place = s.want; return draw() }
      draw()
      s.frame = requestAnimationFrame(step)
    }
    s.frame = requestAnimationFrame(step)
  }
  const turn = (by: number): void => {
    const s = now.current
    if (!by) return run()
    s.want = Math.round(s.want) + by
    onTurn(((s.want % N) + N) % N)
    run()
  }
  const act = useRef(turn)
  act.current = turn

  useLayoutEffect(() => {
    const measure = (): void => { const s = now.current; s.wide = buttons().map((w) => w.offsetWidth); s.maths = strip(s.wide, GAP); draw() }
    measure()
    // The letters have their real width only when the typeface is there.
    void document.fonts.ready.then(() => { if (box.current) { measure(); redraw((n) => n + 1) } })
    return () => cancelAnimationFrame(now.current.frame)
  }, [])
  // Somebody else chose the topic, such as the menu.
  useEffect(() => { const s = now.current, d = s.maths?.near(at - Math.round(s.want)) ?? 0; if (d) { s.want = Math.round(s.want) + d; run() } }, [at])
  useEffect(() => {
    const b = box.current!
    const wheel = (e: WheelEvent): void => { e.preventDefault(); const s = now.current; if (e.timeStamp - s.rolled < 190) return; const by = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; if (!by) return; s.rolled = e.timeStamp; act.current(by > 0 ? 1 : -1) }
    const key = (e: KeyboardEvent): void => { const on = document.activeElement; if (e.defaultPrevented || e.ctrlKey || e.altKey || e.metaKey || useApp.getState().menu || useApp.getState().deep || on?.matches('input, textarea, select, [role=radio]')) return; if (e.key === 'ArrowRight') act.current(1); else if (e.key === 'ArrowLeft') act.current(-1) }
    b.addEventListener('wheel', wheel, { passive: false }); addEventListener('keydown', key)
    return () => { b.removeEventListener('wheel', wheel); removeEventListener('keydown', key) }
  }, [])
  const down = (e: PointerEvent): void => { if (e.button !== 0) return; const s = now.current; cancelAnimationFrame(s.frame); const word = (e.target as HTMLElement).closest('button'); s.held = { x: e.clientX, place: s.place, far: 0, on: word ? buttons().indexOf(word) : null }; e.currentTarget.setPointerCapture(e.pointerId) }
  const move = (e: PointerEvent): void => { const s = now.current, h = s.held; if (!h || !s.maths) return; h.far = Math.max(h.far, Math.abs(e.clientX - h.x)); if (h.far > 6) { s.place = s.maths.back(s.maths.where(h.place) - (e.clientX - h.x)); draw() } }
  const drop = (): void => {
    const s = now.current, h = s.held
    if (!h || !s.maths) return
    s.held = null
    if (h.far > 6) return turn(Math.round(s.place) - Math.round(s.want))
    // The chosen word once more: back from a page below it.
    if (h.on === at) up()
    turn(h.on === null ? 0 : s.maths.near(h.on - Math.round(s.want)))
  }
  // A press with the mouse is handled above, also when it turns into dragging. What comes as a click without a pointer is the keyboard or a screen reader.
  return (
    <div className={`strip ${words.trim() ? 'seeking' : ''}`} ref={box} role="tablist" aria-label="Topics" onPointerDown={down} onPointerMove={move} onPointerUp={drop} onPointerCancel={() => { now.current.held = null; run() }}>
      <i ref={line} />
      {topics.map((t, i) => <button key={t.id} type="button" role="tab" aria-selected={i === at} className={found.has(t.id) ? 'hit' : ''} tabIndex={i === at ? 0 : -1} onClick={(e) => { if (e.detail) return; if (i === at) up(); else turn(now.current.maths?.near(i - Math.round(now.current.want)) ?? 0) }}>{t.name}</button>)}
    </div>
  )
}
