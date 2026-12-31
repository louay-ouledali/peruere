import { useState, type ReactNode } from 'react'
import type { Download, ShopWork, TaskKind } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes } from '../lib/format.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'
import { Icon } from './Icons.tsx'
import { Maker, MakerSign } from './Maker.tsx'
import { Able } from './Specs.tsx'

export const Shelf = ({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }): ReactNode => <section className="shelf"><header><h3>{title}</h3>{side}</header><div className="shop-cards">{children}</div></section>

interface PlateProps {
  name: string; maker?: string; mark?: string | undefined; good?: (ShopWork | TaskKind)[]; /** What it is for, in two or three words, where the models have theirs. */ tags?: string[]; text?: string; size?: string; pace?: string
  /** The engine that comes along, in bytes. */ newer?: number | undefined
  download?: Download | undefined; installed?: boolean; locked?: boolean
  /** The picture in place of the maker's logo, and the line below the name. */ face?: ReactNode; under?: string
  /** A press on the picture does this, apart from the rest of the card. */ onFace?: (() => void) | undefined; faceSays?: string
  /** A large picture above everything. */ top?: ReactNode
  /** What stands where the round button would, once it is here. */ end?: ReactNode
  /** How its download is held and goes on. Else as downloads are. */ hold?: (runs: boolean) => Promise<unknown>
  onOpen: () => void; onGet: () => Promise<unknown>
}
/** A card of a shop. While it is fetched the card fills from below, as far as the file is really here, and a click holds it. */
export function Plate({ name, maker, mark, good = [], tags, text, size, pace, newer, download: d, installed, locked, face, under, onFace, faceSays, top, end, hold, onOpen, onGet }: PlateProps): ReactNode {
  const [busy, setBusy] = useState(false), [begins, setBegins] = useState(false), others = useApp((s) => Object.values(s.downloads).some((x) => x.id !== d?.id && x.state === 'running'))
  // From the click on it moves, long before the first piece of the file is here.
  const real = !!d && d.state !== 'done' && d.state !== 'cancelled', moving = real || begins, part = real && d.totalBytes ? d.bytes / d.totalBytes : 0, percent = `${Math.floor(part * 100)}%`, runs = !real || d.state === 'running' || d.state === 'waiting'
  const act = (work: () => Promise<unknown>): void => { setBusy(true); void attempt(work).finally(() => setBusy(false)) }
  const get = (): void => { setBegins(true); setBusy(true); void attempt(onGet).finally(() => { setBusy(false); setBegins(false) }) }
  const words = !moving ? '' : !real || (d.state === 'waiting' && !others) || (d.state === 'running' && !d.bytes) ? 'Starting' : d.state === 'waiting' ? 'Next in line' : d.state === 'checking' ? 'Checking the file' : d.state === 'failed' ? d.error ?? 'It stopped' : d.state === 'paused' ? `Held at ${percent}` : `${percent} is here`
  const picture = face !== undefined ? face : <Maker name={name} maker={maker} size={42} />
  return (
    <article className={`shop-card ${moving ? 'moving' : ''} ${top ? 'topped' : ''} ${onFace ? 'faced' : ''}`}>
      {moving && <i className={`fill ${runs || d?.state === 'checking' ? 'runs' : ''}`} style={{ height: `max(${percent}, 14px)` }} aria-hidden="true"><svg viewBox="0 0 400 10" preserveAspectRatio="none"><path d="M0 10V5q25-5 50 0t50 0 50 0 50 0 50 0 50 0 50 0 50 0V10z" /></svg></i>}
      {top}
      {onFace && <button type="button" className="shop-face" aria-label={faceSays} title={faceSays} onClick={onFace}>{picture}<Icon name="play" /></button>}
      <button type="button" className="shop-open" onClick={onOpen}>
        <span className="shop-who">{onFace ? <span className="shop-room" aria-hidden="true" /> : picture}<span><h4>{name}</h4><small>{maker && !under && <MakerSign maker={maker} beside={name} />}{under ?? maker}</small></span></span>
        {mark && <em>{mark}</em>}
        {good.length > 0 && <Able of={good} />}
        {!!tags?.length && <div className="able">{tags.map((t) => <span key={t}>{t}</span>)}</div>}
        {text && <p>{text}</p>}
      </button>
      <footer>
        {moving ? <span role="status">{words}</span> : <span className="shop-facts">{newer ? <><span>Model {size}</span><span>Engine {bytes(newer)}</span></> : <>{size && <span title="To download">{size}</span>}{pace && <span title="On this computer">{pace}</span>}</>}</span>}
        {installed || d?.state === 'done' ? end ?? <span className="seal" title="On this computer"><Icon name="done" /></span>
          : real ? d.state !== 'checking' && <Button small disabled={busy} onClick={() => act(() => (hold ? hold(runs) : client.ask(runs ? 'downloads.pause' : 'downloads.resume', { id: d.id })))}>{runs ? 'Hold' : 'Go on'}</Button>
          : !locked && !begins && (newer ? <Button small look="main" disabled={busy} onClick={get}>Get both</Button> : <button type="button" className="icon-button main" aria-label={`Download ${name}`} title="Download" disabled={busy} onClick={get}><Icon name="download" /></button>)}
      </footer>
    </article>
  )
}
