import { createContext, memo, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { wholeWeb, type Message, type Session, type WebFound, type WebPicture, type WebPlace, type WebSource } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, go, useApp } from '../lib/store.ts'
import { citedIn, minutesText, shownOf, pagesOf, useFound, webPicture, type Shown } from '../lib/web.ts'
import { CiteOwn } from '../work/Finds.tsx'
import { Button } from './basics.tsx'
import { Items, Money, Videos, Weather } from './Cards.tsx'
import { WorldMap } from './WorldMap.tsx'

/** The pages of this chat by their numbers, for the numbers in the text. */
export const Pages = createContext<ReadonlyMap<number, WebSource>>(new Map())
/** Stays the same thing as long as nothing in it changes, or every number would be drawn again with every word. */
export function usePages(list: readonly Message[]): ReadonlyMap<number, WebSource> {
  const now = pagesOf(list), old = useRef({ seen: now, shown: now })
  if (now !== old.current.seen) {
    const { shown } = old.current
    old.current = { seen: now, shown: now.size !== shown.size || [...now].some(([n, s]) => shown.get(n) !== s) ? now : shown }
  }
  return old.current.shown
}
export function Cite({ n }: { n: number }): ReactNode {
  const s = useContext(Pages).get(n)
  return s ? <a className="cite" href={s.address} target="_blank" rel="noreferrer" title={`${s.title}\n${s.site}`} aria-label={`Source ${n}, ${s.title}`}>{n}</a> : <CiteOwn n={n} />
}

function useShown(m: Message): Shown | null {
  const early = useFound(useShallow((f) => Object.fromEntries((m.steps ?? []).flatMap((s) => s.calls).filter((c) => !c.web && f[c.id]).map((c) => [c.id, f[c.id]!])) as Record<string, WebFound>))
  return shownOf(m, early)
}

export function Photo({ p, className }: { p: WebPicture; className?: string }): ReactNode {
  const [src, setSrc] = useState<string | null>()
  useEffect(() => { let on = true; webPicture(p.id).then((s) => { if (on) setSrc(s) }, () => { if (on) setSrc(null) }); return () => { on = false } }, [p.id])
  return <span className={`photo ${className ?? ''}`} style={p.width && p.height ? { aspectRatio: `${p.width} / ${p.height}` } : undefined}>{src ? <img src={src} alt={p.title ?? ''} draggable={false} /> : src === null && <em>Not kept any more</em>}</span>
}
/** Who made it, under which licence, and where it is from. */
function Credit({ p }: { p: WebPicture }): ReactNode {
  return <p className="credit">{p.title && <b>{p.title}</b>}{p.by && <span>By {p.by}</span>}{p.licence && (p.licence.address ? <a href={p.licence.address} target="_blank" rel="noreferrer">{p.licence.name}</a> : <span>{p.licence.name}</span>)}<a href={p.page} target="_blank" rel="noreferrer">{p.site}</a></p>
}
/** Pictures in full size, one after the other. */
function Large({ all, at, onAt }: { all: WebPicture[]; at: number | null; onAt: (at: number | null) => void }): ReactNode {
  const box = useRef<HTMLDialogElement>(null), p = at === null ? undefined : all[at]
  useEffect(() => { if (p && !box.current?.open) box.current?.showModal(); else if (!p) box.current?.close() }, [p])
  const turn = (by: number): void => { if (at !== null) onAt((at + by + all.length) % all.length) }
  return (
    <dialog ref={box} className="web-large" aria-label={p?.title ?? 'Picture'} onClose={() => onAt(null)} onClick={(e) => { if (e.target === e.currentTarget) onAt(null) }} onKeyDown={(e) => { if (e.key === 'ArrowRight') turn(1); else if (e.key === 'ArrowLeft') turn(-1) }}>
      {p && <><button type="button" className="web-large-picture" aria-label={all.length > 1 ? 'Next picture' : 'Close'} onClick={() => (all.length > 1 ? turn(1) : onAt(null))}><Photo key={p.id} p={p} /></button><div className="web-large-foot"><Credit p={p} />{all.length > 1 && <span className="soft">{at! + 1} of {all.length}</span>}<Button small onClick={() => onAt(null)}>Close</Button></div></>}
    </dialog>
  )
}

function Gallery({ all }: { all: WebPicture[] }): ReactNode {
  const [at, setAt] = useState<number | null>(null), sites = [...new Set(all.map((p) => p.site))]
  return (
    <section className="web-block" aria-label="Pictures">
      <div className="gallery">{all.map((p, i) => { const wide = Math.max(0.6, Math.min(2.2, (p.width ?? 4) / (p.height ?? 3))); return <button key={p.id} type="button" style={{ '--w': wide } as CSSProperties} aria-label={`Show ${p.title ?? `picture ${i + 1}`} large`} onClick={() => setAt(i)}><Photo p={p} /></button> })}</div>
      <p className="web-fine">From {sites.length > 3 ? `${sites.length} sites` : sites.join(' and ')}. Press one to see who made it.</p>
      <Large all={all} at={at} onAt={setAt} />
    </section>
  )
}

type Recipe = Shown['recipes'][number]
const recipeFacts = (r: Recipe): string => [r.minutes && minutesText(r.minutes), r.serves && (/^\d+$/.test(r.serves) ? `for ${r.serves}` : r.serves), r.stars && `${r.stars.value} of ${r.stars.of} stars`].filter(Boolean).join(', ')
function Recipes({ all, session }: { all: Recipe[]; session: Session }): ReactNode {
  const [n, setN] = useState<number | null>(null), box = useRef<HTMLDialogElement>(null), r = all.find((x) => x.n === n)
  useEffect(() => { if (r && !box.current?.open) box.current?.showModal(); else if (!r) box.current?.close() }, [r])
  const cook = (x: Recipe): void => { setN(null); void attempt(() => client.ask('chat.send', { sessionId: session.id, text: `Show me how to make “${x.name}” [${x.n}], with amounts and steps.` })) }
  return (
    <section className="web-block" aria-label="Recipes">
      <div className="recipes">{all.map((x) => (
        <button key={x.n} type="button" className="recipe" onClick={() => setN(x.n)}>
          {x.picture ? <Photo p={x.picture} /> : <span className="photo words">{(x.ingredients ?? []).slice(0, 7).join(', ') || x.name}</span>}
          <b>{x.name}</b><span>{recipeFacts(x)}</span><span className="site">{x.source?.site}</span>
        </button>
      ))}</div>
      <dialog ref={box} className="recipe-large" aria-label={r?.name ?? 'Recipe'} onClose={() => setN(null)} onClick={(e) => { if (e.target === e.currentTarget) setN(null) }}>
        {r && <div className={r.picture ? 'with-picture' : ''}>
          {r.picture && <Photo p={r.picture} />}
          <div>
            <h2>{r.name}</h2><p className="soft">{[recipeFacts(r), r.by && `by ${r.by}`].filter(Boolean).join(', ')}</p>
            {r.ingredients && <><h3>What you need</h3><ul>{r.ingredients.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
            <div className="web-acts"><Button small look="main" disabled={session.state !== 'idle'} onClick={() => cook(r)}>Show me the steps</Button>{r.source && <a className="button small" href={r.source.address} target="_blank" rel="noreferrer">Open {r.source.site}</a>}<Button small look="quiet" onClick={() => setN(null)}>Close</Button></div>
          </div>
        </div>}
      </dialog>
    </section>
  )
}

const HOUR = 3_600_000
function Places({ all, at, far }: { all: WebPlace[]; at: string; far?: boolean }): ReactNode {
  const [active, setActive] = useState(0), [large, setLarge] = useState(false), [shown, setShown] = useState<number | null>(null), box = useRef<HTMLDialogElement>(null)
  const p = all[active] ?? all[0]!, fresh = Date.now() - Date.parse(at) < HOUR, pictures = p.pictures.slice(0, 4)
  useEffect(() => { if (large) box.current?.showModal(); else box.current?.close() }, [large])
  return (
    <section className="web-block" aria-label={all.length === 1 ? p.name : 'Places'}>
      <div className={`place ${pictures.length ? 'with-pictures' : ''} ${all.length > 1 ? 'several' : ''}`}>
        <WorldMap places={all} active={active} onPick={setActive} fresh={fresh} still={far} onOpen={() => setLarge(true)} />
        {all.length > 1 ? <div className="place-list" role="listbox" aria-label="Places">{all.map((x, i) => <button key={i} type="button" role="option" aria-selected={i === active} onClick={() => setActive(i)}><i>{i + 1}</i><span><b>{x.name}</b>{(x.address ?? x.what) && <span>{x.address ?? x.what}</span>}</span></button>)}</div>
          : pictures.length > 0 && <div className="place-pictures" data-n={pictures.length}>{pictures.map((x, i) => <button key={x.id} type="button" aria-label={`Show ${x.title ?? p.name} large`} onClick={() => setShown(i)}><Photo p={x} /></button>)}</div>}
      </div>
      <div className="place-about">
        <div><h3>{p.name}</h3><p className="soft">{[p.what && p.what[0]!.toUpperCase() + p.what.slice(1), p.address].filter(Boolean).join(', ')}</p></div>
        {(p.hours || p.phone || p.website) && <dl>{p.hours && <div><dt>Open</dt><dd>{p.hours.map((h, i) => <span key={i}>{h}</span>)}</dd></div>}{p.phone && <div><dt>Phone</dt><dd>{p.phone}</dd></div>}{p.website && <div><dt>Website</dt><dd><a href={p.website} target="_blank" rel="noreferrer">{siteName(p.website)}</a></dd></div>}</dl>}
        <div className="web-acts"><a className="button small" href={p.links.google} target="_blank" rel="noreferrer">Google Maps</a><a className="button small" href={p.links.osm} target="_blank" rel="noreferrer">OpenStreetMap</a>{!far && <Button small look="quiet" onClick={() => setLarge(true)}>Larger map</Button>}</div>
        {p.hours && <p className="web-fine">The opening hours come from volunteers of OpenStreetMap. Check them before you go.</p>}
      </div>
      <Large all={pictures} at={shown} onAt={setShown} />
      <dialog ref={box} className="map-large" aria-label="Map" onClose={() => setLarge(false)} onClick={(e) => { if (e.target === e.currentTarget) setLarge(false) }}>{large && <><WorldMap places={all} active={active} onPick={setActive} fresh /><Button small onClick={() => setLarge(false)}>Close</Button></>}</dialog>
    </section>
  )
}
const siteName = (address: string): string => { try { return new URL(address).hostname.replace(/^www\./, '') } catch { return address } }

/** What was found, above the words: it is there first, and the words are about it. */
export const Found = memo(function Found({ m, session, far }: { m: Message; session: Session; far?: boolean }): ReactNode {
  const f = useShown(m)
  if (!f) return null
  return <>{f.recipes.length > 0 && <Recipes all={f.recipes} session={session} />}{f.places.length > 0 && <Places all={f.places} at={m.at} far={far} />}{f.videos.length > 0 && <Videos all={f.videos} far={far} />}{f.weather.map((x) => <Weather key={x.place} w={x} />)}{f.money.map((x, i) => <Money key={i} m={x} />)}{f.items.length > 0 && <Items all={f.items} />}{f.pictures.length > 0 && <Gallery all={f.pictures} />}</>
}, (a, b) => a.m.steps === b.m.steps && a.m.web === b.m.web && a.session.state === b.session.state && a.far === b.far)

/** One page of the web in a list. */
export function SourceRow({ s, piece }: { s: WebSource; piece?: boolean }): ReactNode {
  return (
    <a className="source" href={s.address} target="_blank" rel="noreferrer">
      <i>{s.n}</i><span><b>{s.title}</b><span>{[s.site, s.date && new Date(s.date).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })].filter(Boolean).join(', ')}</span>{piece && s.piece && <em>{s.piece}</em>}</span>{s.picture && !piece && <Photo p={s.picture} />}
    </a>
  )
}
/** Said wherever the standard search is too little, with the way to a better one. Gone as soon as a search of the whole web is connected. */
export function OpenOnly({ research, look }: { research?: boolean; look?: boolean }): ReactNode {
  const web = useApp((s) => s.web)
  if (!web || wholeWeb(web)) return null
  return <p className="open-only">{research ? 'Not reliable for a research yet: the standard search knows only open sources such as Wikipedia, so it can miss a lot.' : look ? 'The standard search knows only open sources such as Wikipedia, so it can miss new ideas.' : 'Only open sources such as Wikipedia were asked.'} <button type="button" className="link alone" onClick={() => go('web', 'whole')}>Connect a web search</button></p>
}
const FIRST = 4
/** Where the words come from: first the pages the text names. */
export function Sources({ m }: { m: Message }): ReactNode {
  // The note stands only under the newest answer and once in a chat, or a long one would say it again and again.
  const f = useShown(m), [open, setOpen] = useState(false), last = useApp((s) => { const all = s.open ? s.messages[s.open] : undefined; return all?.at(-1)?.id === m.id && !all.slice(0, -1).some((x) => shownOf(x)?.open) })
  if (!f) return null
  const cited = citedIn(m.text), rank = (s: WebSource): number => { const a = cited.indexOf(s.n), b = f.links.indexOf(s.n); return a >= 0 ? a : b >= 0 ? 1_000 + b : 2_000 + s.n }
  const all = [...f.sources].sort((a, b) => rank(a) - rank(b)), cards = f.recipes.length + f.places.length + f.items.length + f.videos.length + f.weather.length + f.money.length > 0, shown = open ? all : cards ? [] : all.slice(0, FIRST)
  return (
    <>
      {shown.length > 0 && <div className="sources">{shown.map((s) => <SourceRow key={s.n} s={s} />)}</div>}
      {all.length > shown.length && <button type="button" className="link web-more" onClick={() => setOpen(true)}>{shown.length ? `All ${all.length} pages` : all.length === 1 ? 'The page it used' : `The ${all.length} pages it used`}</button>}
      {f.notes.map((n) => <p key={n} className="web-fine">{n}</p>)}
      {f.open && last && m.state === 'done' && <OpenOnly />}
    </>
  )
}
/** Who learned something from this answer, for the line under it. */
export function webWords({ webAsked, webOpened }: { webAsked?: string[]; webOpened?: string[] }): string {
  const names = (all: string[], most: number): string => (all.length > most ? `${all.slice(0, most - 1).join(', ')} and ${all.length - most + 1} more` : all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0]!)
  return `${webAsked?.length ? ` The search words went to ${names(webAsked, 4)}.` : ''}${webOpened?.length ? ` It read from ${names(webOpened, 3)}.` : ''}`
}
