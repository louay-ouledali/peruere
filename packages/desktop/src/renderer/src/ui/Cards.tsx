import { useState, type ReactNode } from 'react'
import { playerOf, type WebMoney, type WebVideo, type WebWeather } from '@app/shared'
import type { Shown } from '../lib/web.ts'
import { Button } from './basics.tsx'
import { Photo } from './Web.tsx'

/** Packages, papers, books and other things out of a collection. Each one leads to its own page. */
export function Items({ all }: { all: Shown['items'] }): ReactNode {
  return (
    <section className="web-block" aria-label="Found">
      <div className="found-things">{all.map((x) => (
        <a key={x.n} className="found-thing" href={x.source?.address} target="_blank" rel="noreferrer">
          {x.picture && <Photo p={x.picture} />}
          <span><b>{x.title}</b>{x.by && <span>{x.by}</span>}<span className="found-facts">{x.facts.join(', ')}</span>{x.about && <em>{x.about}</em>}{x.source && <span className="found-site">{x.source.site}</span>}</span>
        </a>
      ))}</div>
    </section>
  )
}

/** Nothing is loaded from YouTube before the user presses play. On the phone it opens there. */
export function Videos({ all, far }: { all: WebVideo[]; far?: boolean }): ReactNode {
  const [plays, setPlays] = useState<string | null>(null), now = all.find((v) => v.id === plays), player = now && playerOf(now.id), page = (v: WebVideo): string => `https://www.youtube.com/watch?v=${v.id}`
  return (
    <section className="web-block" aria-label="Videos">
      {now && player && (
        <div className="video-now">
          <iframe key={now.id} src={player} title={now.title} allow="autoplay; encrypted-media" sandbox="allow-scripts allow-same-origin allow-popups allow-presentation" />
          <div><b>{now.title}</b><div className="web-acts"><a className="button small" href={page(now)} target="_blank" rel="noreferrer">Open on YouTube</a><Button small look="quiet" onClick={() => setPlays(null)}>Close</Button></div></div>
        </div>
      )}
      <div className="recipes">{all.filter((v) => v !== now).map((v) => {
        const inner = <>{v.picture ? <Photo p={v.picture} /> : <span className="photo words">{v.title}</span>}<b>{v.title}</b><span>{v.channel}</span></>
        return far ? <a key={v.id} className="recipe" href={page(v)} target="_blank" rel="noreferrer">{inner}</a>
          : <div key={v.id} className="recipe">{inner}<div className="web-acts video-acts"><Button small onClick={() => setPlays(v.id)} aria-label={`Play ${v.title}`}>Play</Button><a className="button small quiet" href={page(v)} target="_blank" rel="noreferrer">Open on YouTube</a></div></div>
      })}</div>
    </section>
  )
}

const dayName = (date: string): string => new Date(`${date}T12:00:00Z`).toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })
const big = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
export function Weather({ w }: { w: WebWeather }): ReactNode {
  return (
    <section className="web-block weather-card" aria-label={`Weather in ${w.place}`}>
      <h3>{w.place}</h3><p className="soft">Now {[`${w.now.degrees}°`, w.now.sky, `wind ${w.now.wind} km/h`].filter(Boolean).join(', ')}</p>
      <table><tbody>{w.days.map((d) => <tr key={d.date}><th scope="row">{dayName(d.date)}</th><td>{d.sky && big(d.sky)}</td><td>{d.low}° to {d.high}°</td><td>{d.rain ? `${d.rain} mm` : 'Dry'}</td></tr>)}</tbody></table>
      <p className="web-fine">From <a href="https://www.met.no/en" target="_blank" rel="noreferrer">MET Norway</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>.</p>
    </section>
  )
}
const sum = (n: number, code: string): string => { try { return n.toLocaleString([], { style: 'currency', currency: code, currencyDisplay: 'code', maximumFractionDigits: n < 1 ? 6 : 2 }) } catch { return `${n} ${code}` } }
export function Money({ m }: { m: WebMoney }): ReactNode {
  return (
    <section className="web-block weather-card" aria-label="Exchange rate">
      <h3>{sum(m.amount, m.from)}</h3>
      <table><tbody>{m.to.map((t) => <tr key={t.code}><th scope="row">{t.name}</th><td>{sum(t.amount, t.code)}</td><td>1 {m.from} is {t.rate} {t.code}</td></tr>)}</tbody></table>
      <p className="web-fine">Rates of {dayName(m.date)}, from central banks by way of <a href="https://frankfurter.dev" target="_blank" rel="noreferrer">Frankfurter</a>. A bank takes more.</p>
    </section>
  )
}
