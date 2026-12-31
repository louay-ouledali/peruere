import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { applyDelta, applyEvent, type Message } from '@app/shared'
import { client } from '../../lib/client.ts'
import { wrong } from '../../lib/format.ts'
import { Markdown } from '../../ui/Markdown.tsx'
import type { QuickBridge } from '../../../../preload/quick.ts'
import './quick.css'

/** One field and the answer below it. What is asked here becomes a chat like every other. Escape closes it, and the next time it begins anew. */
export function QuickQuestion({ bridge }: { bridge: QuickBridge }): ReactNode {
  const [text, setText] = useState(''), [chat, setChat] = useState<string | null>(null), [messages, setMessages] = useState<Message[]>([]), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null), field = useRef<HTMLTextAreaElement>(null), open = useRef<string | null>(null), asked = useRef(''), turn = useRef(0)
  const answer = messages.findLast((m) => m.role === 'assistant'), works = busy || answer?.state === 'streaming', asks = !!answer?.steps?.some((s) => s.calls.some((c) => c.state === 'asking'))
  const close = (): void => { bridge.hide(); turn.current++; open.current = null; setChat(null); setMessages([]); setText(''); setError(''); setBusy(false) }
  useEffect(() => {
    bridge.onShown(() => field.current?.focus())
    client.connect().catch(() => {})
    const off = [
      client.on('event', (e) => { if (e.sessionId === open.current) setMessages((all) => applyEvent(all, e)) }),
      client.on('answer.delta', (d) => { if (d.sessionId === open.current) setMessages((all) => all.map((m) => (m.id === d.messageId && m.state === 'streaming' ? applyDelta(m, d) : m))) }),
    ]
    return () => { for (const f of off) f() }
  }, [bridge])
  // The window is as high as what stands in it.
  useLayoutEffect(() => { const el = box.current; if (!el) return; const sizes = new ResizeObserver(() => bridge.fit(el.offsetHeight)); sizes.observe(el); return () => sizes.disconnect() }, [bridge])
  useLayoutEffect(() => { const f = field.current; if (f) { f.style.height = 'auto'; f.style.height = `${Math.min(f.scrollHeight, 160)}px` } }, [text])
  const send = (): void => {
    const words = text.trim()
    if (!words || works) return
    setBusy(true); setError(''); setText(''); asked.current = words
    // Closed in the meantime: what still comes belongs to nobody here. The chat itself goes on in the app.
    const mine = turn.current
    void (async () => {
      const id = open.current ?? (await client.ask('sessions.create', { kind: 'chat' })).id
      if (mine === turn.current) { open.current = id; setChat(id) }
      await client.ask('chat.send', { sessionId: id, text: words })
    })().catch((e: unknown) => { if (mine !== turn.current) return; setError(wrong(e)); setText(words) }).finally(() => { if (mine === turn.current) setBusy(false) })
  }
  const keys = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); close() } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send() } }
  return (
    <div className="quick" ref={box} onKeyDown={keys}>
      <textarea ref={field} autoFocus rows={1} aria-label="Your question" placeholder={chat ? 'Ask more' : 'Ask something'} maxLength={100_000} value={text} onChange={(e) => setText(e.target.value)} />
      {(chat || error) && <div className="quick-answer">
        {asked.current && <p className="quick-asked">{asked.current}</p>}
        {error ? <p role="alert">{error}</p> : asks ? <p>It has a question for you in the app.</p> : answer?.error ? <p role="alert">{answer.error}</p> : answer?.text ? <Markdown text={answer.text} grows={answer.state === 'streaming'} /> : works && <p role="status">One moment</p>}
        {chat && !busy && <button type="button" onClick={() => { const id = chat; close(); bridge.open(id) }}>Open in the app</button>}
      </div>}
    </div>
  )
}
