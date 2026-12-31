import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import { applyDelta, applyEvent, FIRST_BOT, type Bot, type Message, type Ready } from '@app/shared'
import { client } from '../../lib/client.ts'
import { wrong } from '../../lib/format.ts'
import { BotFace } from '../../ui/BotFace.tsx'
import type { PerchBridge, Perched } from '../../../../preload/perch.ts'
import './perch.css'

/** So long a bubble stays, unless the mouse is on it. */
const BUBBLE_MS = 8_000, SHORT = 400
type Open = { what: 'face' } | { what: 'bubble'; text: string } | { what: 'menu'; ready: Ready[] } | { what: 'answer'; asked: string }

/** A bot on the screen: its face, and beside it a bubble, a small menu or a short answer. What is drawn is plain on purpose. */
export function Perch({ bridge }: { bridge: PerchBridge }): ReactNode {
  const [at, setAt] = useState<Perched | null>(null), [bot, setBot] = useState<Bot | null>(null), [open, setOpen] = useState<Open>({ what: 'face' }), [messages, setMessages] = useState<Message[]>([]), [error, setError] = useState(''), [held, setHeld] = useState(false)
  const chat = useRef<string | null>(null), pressed = useRef<{ x: number; y: number; moved: boolean } | null>(null), dragged = useRef(false), botId = at?.botId ?? null
  const close = (): void => { chat.current = null; setMessages([]); setError(''); setOpen({ what: 'face' }) }

  useEffect(() => {
    bridge.onState(setAt); bridge.onClose(close)
    void bridge.state().then(setAt)
    client.connect().catch(() => {})
    const off = [
      client.on('event', (e) => { if (e.sessionId === chat.current) setMessages((all) => applyEvent(all, e)) }),
      client.on('answer.delta', (d) => { if (d.sessionId === chat.current) setMessages((all) => all.map((m) => (m.id === d.messageId && m.state === 'streaming' ? applyDelta(m, d) : m))) }),
    ]
    return () => { for (const f of off) f() }
  }, [bridge])
  useEffect(() => { for (const [name, value] of Object.entries(at?.colours ?? {})) document.documentElement.style.setProperty(name, value) }, [at?.colours])
  useEffect(() => {
    if (!botId) return
    const find = (all: Bot[]): void => setBot(all.find((b) => b.id === botId) ?? null)
    void client.ask('bots.list').then(find, () => {})
    const off = [
      client.on('bots', find),
      // The first bot also says what belongs to no other one. An open menu or answer is not pushed away.
      client.on('bots.bubble', (b) => { if (b.botId === botId) setOpen((now) => (now.what === 'face' || now.what === 'bubble' ? { what: 'bubble', text: b.text } : now)) }),
    ]
    return () => { for (const f of off) f() }
  }, [botId])
  useEffect(() => {
    if (open.what !== 'bubble' || held) return
    const t = setTimeout(close, BUBBLE_MS)
    return () => clearTimeout(t)
  }, [open, held])
  useEffect(() => { bridge.opened(open.what === 'menu' || open.what === 'answer'); if (open.what === 'face') { setHeld(false); bridge.through(true) } }, [bridge, open.what])

  if (!at || !bot) return null
  const menu = (): void => {
    if (open.what === 'menu') return close()
    close()
    void client.ask('bots.ready', { botId: bot.id }).then((ready) => setOpen({ what: 'menu', ready }), () => setOpen({ what: 'menu', ready: [] }))
  }
  const press = (r: Ready): void => {
    if ('go' in r.does) { close(); bridge.app(r.does.go.to, r.does.go.id); return }
    const words = r.does.words
    setOpen({ what: 'answer', asked: words }); setMessages([]); setError('')
    void (async () => {
      const { id } = await client.ask('sessions.create', { kind: 'chat', ...(bot.id !== FIRST_BOT ? { botId: bot.id } : {}) })
      chat.current = id
      await client.ask('chat.send', { sessionId: id, text: words })
    })().catch((e: unknown) => setError(wrong(e)))
  }
  // Only the face and what is open take clicks.
  const solid = { onMouseEnter: (): void => bridge.through(false), onMouseLeave: (): void => { if (!pressed.current) bridge.through(true) } }
  const down = (e: PointerEvent<HTMLButtonElement>): void => { if (e.button !== 0) return; pressed.current = { x: e.screenX, y: e.screenY, moved: false }; e.currentTarget.setPointerCapture(e.pointerId) }
  const move = (e: PointerEvent): void => {
    const p = pressed.current
    if (!p) return
    if (!p.moved) { if (Math.hypot(e.screenX - p.x, e.screenY - p.y) < 4) return; p.moved = true; close(); bridge.drag('start') }
    bridge.drag('move')
  }
  const up = (): void => { const p = pressed.current; pressed.current = null; dragged.current = !!p?.moved; if (p?.moved) bridge.drag('end') }
  const answer = messages.findLast((m) => m.role === 'assistant'), asks = !!answer?.steps?.some((s) => s.calls.some((c) => c.state === 'asking'))
  const panel: CSSProperties = { ...(at.side === 'left' ? { left: at.face.x + 80 } : { right: `calc(100% - ${at.face.x - 8}px)` }), ...(at.up ? { bottom: `calc(100% - ${at.face.y + 72}px)`, maxHeight: at.face.y + 72 } : { top: at.face.y, maxHeight: at.height - at.face.y }) }
  return (
    <>
      <button type="button" className="perch-face" aria-label={bot.name} aria-expanded={open.what === 'menu'} style={{ left: at.face.x, top: at.face.y }} {...solid}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onClick={() => { if (!dragged.current) menu(); dragged.current = false }}>
        <BotFace of={bot} size={56} />
      </button>
      {open.what !== 'face' && <div className={`perch-panel perch-${open.what}`} style={panel} {...solid}>
        {open.what === 'bubble' && <p role="status" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>{open.text}</p>}
        {open.what === 'menu' && <div className="perch-menu-list">
          {open.ready.map((r) => <button key={r.id} type="button" className="perch-ready" onClick={() => press(r)}><span>{r.title}</span>{r.says && <small>{r.says}</small>}</button>)}
          <button type="button" onClick={() => { close(); bridge.app() }}>Open the app</button>
          <button type="button" onClick={bridge.home}>Back into the app</button>
        </div>}
        {open.what === 'answer' && <>
          <p className="perch-asked">{open.asked}</p>
          {error ? <p role="alert">{error}</p> : asks ? <p>It has a question for you in the app.</p> : answer?.error ? <p role="alert">{answer.error}</p> : <p className="perch-said" role="status">{answer?.text ? (answer.text.length > SHORT ? `${answer.text.slice(0, SHORT).trimEnd()}…` : answer.text) : 'One moment.'}</p>}
          <button type="button" onClick={() => { const id = chat.current; close(); if (id) bridge.app('chat', id); else bridge.app() }}>Open the chat</button>
        </>}
      </div>}
    </>
  )
}
