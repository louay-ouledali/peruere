import { useEffect, useState, type ReactNode } from 'react'
import { smaller } from '../lib/examples.ts'
import { NEWER_PROGRAM, type Message, type StoreCard, type StoreCardState } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes, wrong } from '../lib/format.ts'
import { atDesk } from '../lib/side.ts'
import { go, into, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'
import { Maker } from './Maker.tsx'
import { Wave } from './Wave.tsx'
import './store-cards.css'

export function StoreCards({ message, sessionId, openOnPhone }: { message: Message; sessionId: string; openOnPhone?: (card: StoreCard) => void }): ReactNode {
  return message.steps?.flatMap((step) => step.calls.flatMap((call) => call.store?.map((card) =>
    <Offer key={`${call.id}/${card.id}`} card={card} sessionId={sessionId} callId={call.id} openOnPhone={openOnPhone} />) ?? []))
}

function Offer({ card, sessionId, callId, openOnPhone }: { card: StoreCard; sessionId: string; callId: string; openOnPhone?: ((card: StoreCard) => void) | undefined }): ReactNode {
  const desktop = atDesk(), connected = useApp((s) => s.connected)
  const [state, setState] = useState<StoreCardState | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState('')
  useEffect(() => {
    if (!connected) { setState(null); return }
    let stopped = false, running = false, timer: ReturnType<typeof setTimeout> | undefined
    const refresh = async (): Promise<void> => {
      if (running || stopped) return
      running = true
      try {
        const next = await client.ask('shop.card', { sessionId, callId, id: card.id })
        if (!stopped) {
          setState(next)
          if (next.download && ['running', 'waiting', 'checking'].includes(next.download.state)) soon()
        }
      } catch { if (!stopped) setState(null) } finally { running = false }
    }
    const soon = (): void => {
      if (timer !== undefined) return
      timer = setTimeout(() => { timer = undefined; void refresh() }, 450)
    }
    const off = [
      client.on('download', () => { if (card.what === 'models') soon() }),
      client.on('shop.cards', ({ what }) => { if (card.what === what || (what === 'pictures' && card.what === 'loras')) soon() }),
    ]
    void refresh()
    return () => { stopped = true; clearTimeout(timer); off.forEach((f) => f()) }
  }, [sessionId, callId, card.id, card.what, connected])
  // The model's own picture, where its page has one. It is asked for once the card is known again.
  const [seen, setSeen] = useState<string | null>(null), draws = card.what === 'pictures' || card.what === 'loras', known = !!state
  useEffect(() => {
    if (!draws || card.picture || !known || !desktop) return
    let here = true
    client.ask(card.what === 'pictures' ? 'draw.models.look' : 'draw.loras.look', { id: card.id }).then((src) => src && smaller(src)).then((src) => { if (here) setSeen(src) }, () => {})
    return () => { here = false }
  }, [card.id, known])
  const picture = card.picture ?? seen
  const request = { sessionId, callId, id: card.id }
  const act = async (work: () => Promise<void>): Promise<void> => {
    setBusy(true); setError('')
    try { await work() } catch (e) { setError(wrong(e)) } finally { setBusy(false) }
  }
  const open = (): void => {
    if (!desktop) { openOnPhone?.(card); return }
    void act(async () => {
      await client.ask('shop.card.open', request)
      if (card.what === 'pictures' || card.what === 'loras') {
        go('loras')
        into(card.model ? `${card.model.id}#loras/${encodeURIComponent(card.id)}` : card.id)
      } else if (card.what === 'voices') {
        go('voices')
        into(card.id)
      } else {
        go('store')
        into(card.repo ? encodeURIComponent(card.repo) : `own:${card.id}`)
      }
    })
  }
  const download = state?.download
  const moving = !!download && ['running', 'waiting', 'checking'].includes(download.state)
  const progress = download?.totalBytes ? Math.min(1, download.bytes / download.totalBytes) : 0
  return <article className="chat-store-card">
    <button type="button" className="chat-store-open" onClick={open} disabled={!!card.part || busy || (desktop ? !connected : !openOnPhone)}>
      {picture ? <img src={picture} alt="" /> : card.what === 'voices' ? <Wave id={card.id} /> : <Maker name={card.name} maker={card.maker} />}
      <span><strong>{card.name}</strong><small>{card.about}</small><small>{card.fits === NEWER_PROGRAM ? card.fits : `${card.bytes ? bytes(card.bytes) : 'Size unknown'}, ${card.fits.toLowerCase()}`}</small></span>
    </button>
    <footer>
      {moving && <progress aria-label={`Downloading ${card.name}`} max={1} value={download?.totalBytes ? progress : undefined} />}
      {state?.here ? <span>Here</span> : moving ? <span>{download?.state === 'checking' ? 'Checking files' : download?.state === 'waiting' ? 'Waiting' : `${Math.floor(progress * 100)}%`}</span> : connected && !desktop && !card.part && <span>Download at your computer</span>}
      {desktop && connected && !card.locked && !state?.here && !moving &&
        <Button small disabled={busy} onClick={() => void act(async () => { await client.ask('shop.card.get', request); setState(await client.ask('shop.card', request)) })}>{download?.state === 'paused' ? 'Resume' : download?.state === 'failed' ? 'Retry download' : 'Download'}</Button>}
      {desktop && card.fits === NEWER_PROGRAM && !state?.here && <Button small onClick={() => go('computer', 'pictures-program')}>Update program</Button>}
      {state?.redraw && <Button small disabled={busy} onClick={() => void act(() => client.ask('shop.card.draw', request))}>Draw it again with this</Button>}
    </footer>
    {(error || download?.error) && <p className="failed" role="status">{error || download?.error}</p>}
  </article>
}
