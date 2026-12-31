import type { CSSProperties, ReactNode } from 'react'
import { isHit, pieces, toView, useSeek } from '../lib/seek.ts'
import { Icon, type IconName } from './Icons.tsx'
import { walk } from './Tiles.tsx'
import './shown.css'

/** One of a few, and each is drawn: one sees what it does before one takes it. For the settings, where there is room. */
export function Drawn<T extends string>({ name, value, onChange, all, low }: { name: string; value: T; onChange: (v: T) => void; all: { value: T; label: string; /** A few words below the name. */ say?: string; draw: ReactNode }[]; /** Half as high, for small signs. */ low?: boolean }): ReactNode {
  return (
    <div className={`sketches ${low ? 'low' : ''}`} role="radiogroup" aria-label={name} onKeyDown={walk} style={{ '--n': all.length, '--least': all.length === 3 ? '94px' : '132px' } as CSSProperties}>
      {all.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} onClick={() => onChange(o.value)}><span className="drawn-on">{o.draw}</span><span><b>{o.label}</b>{o.say && <small>{o.say}</small>}</span></button>)}
    </div>
  )
}

/** What holds for this page, said by a few signs beside each other. Nothing of it can be pressed. */
export const Signs = ({ all }: { all: ([IconName, string, ReactNode] | false)[] }): ReactNode => <ul className="signs">{all.map((x) => x && <li key={x[1]}><Icon name={x[0]} /><span><b>{x[1]}</b>{x[2]}</span></li>)}</ul>

export interface Way { title: string; text?: ReactNode; icon?: IconName; /** A logo or a face in place of the icon. */ sign?: ReactNode; /** Something waits behind it. */ calls?: boolean; go: () => void }
/** Several groups of them, each with its name at the left and what belongs to it beside. */
export const ByKind = ({ all }: { all: { name: string; ways: (Way | null | false | undefined)[] }[] }): ReactNode => <div className="by-kind">{all.filter((g) => g.ways.some(Boolean)).map((g) => <section key={g.name} aria-label={g.name}><h2>{g.name}</h2><Ways all={g.ways} /></section>)}</div>
/** What lies one step further. The whole field is the button, so nothing needs a word like "Open" beside it. */
export function Ways({ all, small }: { all: (Way | null | false | undefined)[]; /** Three beside each other, for logos and short words. Exactly three stand like that by themselves. */ small?: boolean }): ReactNode {
  const words = useSeek((s) => s.words), some = all.filter((w): w is Way => !!w)
  return some.length ? <div className={`ways ${small || some.length === 3 ? 'small' : ''}`}>{some.map((w) => {
    const hit = !!words && isHit(words, w.title, typeof w.text === 'string' ? w.text : '')
    return <button key={w.title} ref={hit ? toView : undefined} type="button" className={`way ${hit ? 'hit' : ''} ${w.calls ? 'calls' : ''}`} onClick={w.go}>{w.sign ?? (w.icon && <Icon name={w.icon} />)}<span><b>{hit ? pieces(words, w.title).map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x)) : w.title}</b>{w.text && <small>{w.text}</small>}</span></button>
  })}</div> : null
}
