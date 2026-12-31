import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { applyDelta, applyEvent, type Message } from '@app/shared'
import { client } from '../../lib/client.ts'
import { upload } from '../../lib/files.ts'
import { wrong } from '../../lib/format.ts'
import { Button } from '../../ui/basics.tsx'
import { IconButton } from '../../ui/Icons.tsx'
import { Markdown } from '../../ui/Markdown.tsx'
import { Ring } from '../../ui/Ring.tsx'
import './look.css'

interface Got { picture?: string; title?: string; region?: true; problem?: string; colours?: Record<string, string> }
interface Piece { x: number; y: number; w: number; h: number }
const ASKS: [string, string][] = [['What is this?', 'What is this? Explain it in a few sentences.'], ['What went wrong?', 'What went wrong here, and what can I do about it?'], ['Read the text', 'Write down the text in this picture, as it stands there.'], ['Translate it', 'Translate the text in this picture into the language I usually write in.']]

/** Only the piece that was drawn goes into the question. */
async function cut(picture: string, p: Piece | null): Promise<File> {
  if (!p) return new File([Uint8Array.from(atob(picture.slice(picture.indexOf(',') + 1)), (x) => x.charCodeAt(0))], 'Screen.png', { type: 'image/png' })
  const img = new Image(); img.src = picture; await img.decode()
  const c = document.createElement('canvas'), w = Math.max(8, Math.round(p.w * img.naturalWidth)), h = Math.max(8, Math.round(p.h * img.naturalHeight)); c.width = w; c.height = h
  c.getContext('2d')!.drawImage(img, p.x * img.naturalWidth, p.y * img.naturalHeight, w, h, 0, 0, w, h)
  return new File([await new Promise<Blob>((r) => { c.toBlob((b) => r(b!), 'image/png') })], 'Screen.png', { type: 'image/png' })
}

/** A picture of the window that was in front, and a question about it. The answer stands here too, and the chat is in the app. */
export function Look(): ReactNode {
  const bridge = window.bridge.glance!, [got, setGot] = useState<Got>({}), [piece, setPiece] = useState<Piece | null>(null), [text, setText] = useState(''), [asked, setAsked] = useState(''), [chat, setChat] = useState<string | null>(null), [messages, setMessages] = useState<Message[]>([]), [problem, setProblem] = useState('')
  const open = useRef<string | null>(null), from = useRef<{ x: number; y: number } | null>(null), field = useRef<HTMLInputElement>(null), turn = useRef(0)
  useEffect(() => {
    const take = (x: Got): void => { for (const [name, value] of Object.entries(x.colours ?? {})) document.documentElement.style.setProperty(name, value); turn.current++; open.current = null; setGot(x); setPiece(null); setText(''); setAsked(''); setChat(null); setMessages([]); setProblem(''); setTimeout(() => field.current?.focus()) }
    bridge.onState(take); void bridge.state().then(take); client.connect().catch(() => {})
    const off = [client.on('event', (e) => { if (e.sessionId === open.current) setMessages((all) => applyEvent(all, e)) }), client.on('answer.delta', (d) => { if (d.sessionId === open.current) setMessages((all) => all.map((m) => (m.id === d.messageId && m.state === 'streaming' ? applyDelta(m, d) : m))) })]
    return () => { for (const f of off) f() }
  }, [bridge])
  useEffect(() => { const key = (e: KeyboardEvent): void => { if (e.key === 'Escape') { e.preventDefault(); bridge.close() } }; addEventListener('keydown', key); return () => removeEventListener('keydown', key) }, [bridge])
  const answer = messages.findLast((m) => m.role === 'assistant'), works = !!asked && !problem && (!answer || answer.state === 'streaming')
  const ask = (words: string, shown = words): void => {
    if (!words.trim() || works || !got.picture) return
    const mine = turn.current
    setAsked(shown); setText(''); setProblem('')
    void (async () => {
      let id = open.current, files: string[] = []
      if (!id) {
        id = (await client.ask('sessions.create', { kind: 'chat' })).id
        files = [(await upload(id, await cut(got.picture!, piece), () => {}, new AbortController().signal)).id]
        if (mine === turn.current) { open.current = id; setChat(id) }
      }
      await client.ask('chat.send', { sessionId: id, text: words, ...(files.length ? { files } : {}) })
    })().catch((e: unknown) => { if (mine === turn.current) setProblem(wrong(e)) })
  }
  const at = (e: PointerEvent<HTMLElement>): { x: number; y: number } => { const r = e.currentTarget.getBoundingClientRect(); return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) } }
  const draw = (e: PointerEvent<HTMLElement>): void => { const a = from.current; if (!a) return; const b = at(e); setPiece({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }) }
  return (
    <main className={`look-at ${asked ? 'asked' : ''}`}>
      <header><h1>{got.problem ? 'Ask about the screen' : got.title || 'Ask about the screen'}</h1><IconButton icon="close" look="small" tip="Close" tipAt="to-left" onClick={() => bridge.close()} /></header>
      {got.problem ? <><p className="look-none" role="alert">{got.problem}</p><p><Button onClick={() => bridge.region()}>Take the whole screen</Button></p></> : got.picture && <>
        <div className="look-picture"><span onPointerDown={(e) => { if (asked) return; e.currentTarget.setPointerCapture(e.pointerId); from.current = at(e); setPiece(null) }} onPointerMove={draw} onPointerUp={() => { from.current = null; setPiece((p) => (p && p.w * p.h > 0.0004 ? p : null)) }}>
          <img src={got.picture} alt={got.title ?? 'The screen'} draggable={false} />{piece && <i style={{ left: `${piece.x * 100}%`, top: `${piece.y * 100}%`, width: `${piece.w * 100}%`, height: `${piece.h * 100}%` }} />}
        </span></div>
        {asked ? <div className="look-answer" aria-live="polite"><p>{asked}</p>{problem || answer?.error ? <p role="alert">{problem || answer?.error}</p> : answer?.steps?.some((s) => s.calls.some((c) => c.state === 'asking')) ? <p>It has a question for you in the app.</p> : answer?.text ? <Markdown text={answer.text} grows={answer.state === 'streaming'} /> : <Ring size={24} />}</div>
          : <><div className="look-hint said">{piece ? <><span>Only the piece you drew is sent.</span><button type="button" className="link" onClick={() => setPiece(null)}>Take all of it</button></> : <><span>Draw on it to ask about a piece.</span>{!got.region && <button type="button" className="link" onClick={() => bridge.region()}>Take the whole screen</button>}</>}</div>
            <div className="look-ways">{ASKS.map(([name, words]) => <Button key={name} small onClick={() => ask(words, name)}>{name}</Button>)}</div></>}
        <form onSubmit={(e) => { e.preventDefault(); ask(text.trim()) }}><input ref={field} className="field" autoFocus maxLength={4_000} value={text} placeholder={asked ? 'Ask more' : 'Ask something about it'} aria-label="Your question" onChange={(e) => setText(e.target.value)} /><IconButton icon="send" look="small main" tip="Ask" tipAt="to-left" type="submit" disabled={!text.trim() || works} /></form>
        {chat && <button type="button" className="link" onClick={() => bridge.open(chat)}>Open in the app</button>}
      </>}
    </main>
  )
}
