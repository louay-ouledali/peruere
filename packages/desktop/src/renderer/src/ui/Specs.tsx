import type { ReactNode } from 'react'
import type { ShopWork, TaskKind } from '@app/shared'

/** What a model is good at, in a word or two. The same words stand on the cards and on the pages. */
const ABLE: Record<ShopWork | TaskKind, string> = {
  talk: 'Talking', chat: 'Talking', code: 'Code', pictures: 'Reads pictures', tools: 'Uses tools', small: 'Small and quick', 'small-jobs': 'Simple work',
  reasoning: 'Hard questions', 'long-reading': 'Long documents', writing: 'Writing', voice: 'Voice',
}
export function Able({ of, most = 9 }: { of: (ShopWork | TaskKind)[]; most?: number }): ReactNode {
  return <span className="able">{[...new Set(of.map((k) => ABLE[k]))].slice(0, most).map((name) => <span key={name}>{name}</span>)}</span>
}
/** What goes in and what comes out. */
export function InOut({ pictures }: { pictures: boolean }): ReactNode {
  return (
    <div className="in-out" role="group" aria-label={pictures ? 'Takes text and pictures, and answers with text' : 'Takes text, and answers with text'}>
      <p><small>You give it</small>{pictures ? 'Text or pictures' : 'Text'}</p><p><small>It gives back</small>Text</p>
      {pictures && <p className="in-out-more">Picture to text: show it a photo, a screenshot or a scan, and it says what is there, reads the words or answers questions about it. It can’t draw pictures.</p>}
    </div>
  )
}
export interface Fact { name: string; is: ReactNode; /** More about it, for the mouse. */ note?: string }
export function Facts({ all }: { all: (Fact | null | false | undefined | '')[] }): ReactNode {
  return <dl className="spec">{all.map((f) => f && <div key={f.name} title={f.note}><dt>{f.name}</dt><dd>{f.is}</dd></div>)}</dl>
}
