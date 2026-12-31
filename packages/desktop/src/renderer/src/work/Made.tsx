import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { aboutLines, type Made, type MadeView as Seen } from '@app/shared'
import { blocks } from '../lib/blocks.ts'
import { client } from '../lib/client.ts'
import { openSide } from '../lib/side.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import { IconButton } from '../ui/Icons.tsx'
import { Markdown } from '../ui/Markdown.tsx'
import './made.css'

/** What the AI made in this chat and what can be looked at, the newest first. Asked again after each answer and each change in the folder. */
export function useMade(sessionId: string | null | undefined): Made[] {
  const [got, setGot] = useState<{ id: string; all: Made[] } | null>(null), connected = useApp((s) => s.connected), works = useApp((s) => s.sessions.some((x) => x.id === sessionId && x.state !== 'idle'))
  useEffect(() => {
    if (!sessionId || !connected) return
    let on = true
    const ask = (): void => { client.ask('made.list', { sessionId }).then((all) => { if (on) setGot({ id: sessionId, all }) }, () => {}) }
    ask()
    const off = client.on('project.changed', (p) => { if (p.sessionId === sessionId) ask() })
    return () => { on = false; off() }
  }, [sessionId, connected, works])
  return got && got.id === sessionId ? got.all : NONE
}
const NONE: Made[] = [], KIND: Record<Made['kind'], string> = { page: 'Page', drawing: 'Drawing', text: 'Text' }

/** The things themselves by name. A click opens one in `MadeView`. */
export function MadeList({ all, onOpen }: { all: Made[]; onOpen: (id: string) => void }): ReactNode {
  return <div className="made-list">{all.map((m) => <button key={m.id} type="button" className="made-row" title={m.name} onClick={() => onOpen(m.id)}><b>{m.name.split('/').at(-1)}</b><em>{KIND[m.kind]}{m.versions.length > 1 ? `, ${m.versions.length} versions` : ''}</em></button>)}</div>
}

interface Picked { from: number; to: number }
/** One thing with all its versions. A click on a part of it says which part is meant, and the words go into the chat with its lines. Without `id` it is the newest. */
export function MadeView({ sessionId, id }: { sessionId: string; id?: string }): ReactNode {
  const all = useMade(sessionId), one = id ? all.find((m) => m.id === id) : all[0], count = one?.versions.length ?? 0
  // null: always the newest, also when another one comes.
  const [at, setAt] = useState<number | null>(null), [is, setIs] = useState<{ key: string; view: Seen | null } | null>(null), [picked, setPicked] = useState<Picked | null>(null)
  const n = Math.min(at ?? count - 1, count - 1), stamp = one?.versions[n]?.at, key = one ? `${one.id} ${n} ${stamp}` : ''
  useEffect(() => { setAt(null) }, [sessionId, one?.id])
  useEffect(() => {
    setPicked(null)
    if (!key || !one) return
    let on = true
    client.ask('made.get', { sessionId, id: one.id, version: n }).then((view) => { if (on) setIs({ key, view }) }, () => { if (on) setIs({ key, view: null }) })
    return () => { on = false }
    // `all` is another list after each change in the folder, and the file on the disk may be another one then.
  }, [sessionId, key, all])
  if (!one) return null
  const view = is?.key === key ? is.view : undefined
  const tryIt = (): void => void attempt(async () => { const { url } = await client.ask('made.try', { sessionId, id: one.id, version: n }); if (await window.bridge.side!.open(url)) openSide('browser'); else notify('This page could not be opened.') })
  return (
    <section className="made" aria-label={one.name}>
      <header className="made-top">
        <b title={one.name}>{one.name.split('/').at(-1)}</b>
        {count > 1 && <span className="made-versions"><IconButton icon="left" look="small" tip="Earlier" disabled={n <= 0} onClick={() => setAt(n - 1)} /><em>Version {n + 1} of {count}</em><IconButton icon="right" look="small" tip="Later" disabled={n >= count - 1} onClick={() => setAt(n + 1 >= count - 1 ? null : n + 1)} /></span>}
        {view && one.kind !== 'text' && window.bridge.side && <Button small look="quiet" title="It opens again later, on this computer only and without the internet" onClick={() => void attempt(async () => { const k = await client.ask('kept.add', { sessionId, id: one.id, version: n }); notify(`${k.name} is kept.`) })}>Keep it</Button>}
        {view?.runs && window.bridge.side && <Button small look="quiet" title="Opens it in the browser beside the chat, where its scripts run" onClick={tryIt}>Try it</Button>}
      </header>
      {view === null && <p className="soft">This version can’t be shown any more.</p>}
      {view && (view.kind === 'text' ? <Text text={view.text} picked={picked} onPick={setPicked} /> : <Frame key={key} html={view.shown ?? ''} name={one.name} picked={picked} onPick={setPicked} />)}
      {view && <Say one={one} text={view.text} old={n < count - 1 ? n + 1 : null} picked={picked} sessionId={sessionId} onClear={() => setPicked(null)} />}
    </section>
  )
}

/** No script runs in the frame, and the rules of the window hold in it too, so it can load nothing from elsewhere. Because no script runs, the window may reach into it and hear the clicks. */
function Frame({ html, name, picked, onPick }: { html: string; name: string; picked: Picked | null; onPick: (p: Picked | null) => void }): ReactNode {
  const frame = useRef<HTMLIFrameElement>(null), marked = useRef<{ el: HTMLElement | SVGElement; was: string } | null>(null), pick = useRef(onPick)
  pick.current = onPick
  const clear = (): void => { const m = marked.current; if (m) m.el.style.outline = m.was; marked.current = null }
  useEffect(() => { if (!picked) clear() }, [picked])
  const ready = (): void => {
    const doc = frame.current?.contentDocument
    if (!doc) return
    doc.addEventListener('submit', (e) => e.preventDefault(), true)
    doc.addEventListener('click', (e) => {
      e.preventDefault()
      const el = (e.target as Element | null)?.closest?.('[data-line]') as HTMLElement | SVGElement | null, same = el && marked.current?.el === el
      clear()
      if (!el || same || /^(html|body)$/i.test(el.tagName)) { pick.current(null); return }
      marked.current = { el, was: el.style.outline }
      el.style.outline = `2px solid ${getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || 'Highlight'}`
      const from = Number(el.dataset['line']), all = [...el.querySelectorAll<HTMLElement | SVGElement>('[data-line]')].map((x) => Number(x.dataset['line'])).filter(Number.isFinite)
      pick.current({ from, to: all.reduce((a, b) => Math.max(a, b), from) })
    }, true)
  }
  return <iframe ref={frame} className="made-frame" title={name} sandbox="allow-same-origin" referrerPolicy="no-referrer" srcDoc={html} onLoad={ready} />
}

/** A text, part by part. */
function Text({ text, picked, onPick }: { text: string; picked: Picked | null; onPick: (p: Picked | null) => void }): ReactNode {
  const parts = useMemo(() => { let line = 1; return blocks(text).map((t) => { const from = line; line += t.split('\n').length - 1; return { t, from, to: from + t.trimEnd().split('\n').length - 1 } }) }, [text])
  const choose = (p: Picked): void => onPick(picked?.from === p.from ? null : { from: p.from, to: p.to })
  const keys = (e: KeyboardEvent, p: Picked): void => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); choose(p) } }
  return <div className="made-text">{parts.map((p) => <div key={p.from} role="button" tabIndex={0} aria-pressed={picked?.from === p.from} onClick={(e) => { if (!(e.target as Element).closest('a, button') && getSelection()?.isCollapsed !== false) choose(p) }} onKeyDown={(e) => keys(e, p)}><Markdown text={p.t} /></div>)}</div>
}

/** What should be different. It goes into the chat like every other message, so the user sees what was sent. */
function Say({ one, text, old, picked, sessionId, onClear }: { one: Made; text: string; old: number | null; picked: Picked | null; sessionId: string; onClear: () => void }): ReactNode {
  const [words, setWords] = useState(''), [busy, setBusy] = useState(false), field = useRef<HTMLInputElement>(null)
  useEffect(() => { if (picked) field.current?.focus() }, [picked])
  const send = (): void => {
    if (!words.trim() || busy) return
    setBusy(true)
    const about = old ? `${words.trim()}\nI mean version ${old} of it, which is not the newest.` : words
    void attempt(async () => { await client.ask('chat.send', { sessionId, text: picked ? aboutLines(one.name, picked.from, picked.to, text.split('\n').slice(picked.from - 1, picked.to), about) : `About \`${one.name}\`: ${about.trim()}` }); setWords(''); onClear() }).finally(() => setBusy(false))
  }
  return (
    <form className="made-say" onSubmit={(e) => { e.preventDefault(); send() }}>
      <input ref={field} className="field" aria-label="What should be different" placeholder={picked ? 'What should be different here?' : 'Click a part, or say something about all of it'} value={words} maxLength={4_000} onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape' && picked) { e.preventDefault(); e.stopPropagation(); onClear() } }} />
      {(picked || words.trim()) && <Button type="submit" small look="main" disabled={busy || !words.trim()}>Send</Button>}
    </form>
  )
}
