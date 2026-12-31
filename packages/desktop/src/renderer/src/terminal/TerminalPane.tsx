import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import type { Terminal } from '@app/shared'
import { block, endOf } from '../lib/ask.ts'
import { putToChat } from '../lib/put.ts'
import { client } from '../lib/client.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import { folderName } from '../lib/project.ts'
import { Icon, IconButton } from '../ui/Icons.tsx'
import { draw, guess, LINK_KEY, type Screen } from './screen.ts'
import '@xterm/xterm/css/xterm.css'
import './terminal.css'

/** The terminals of one folder, each in a tab. They keep running while this isn't shown. */
export function TerminalPane({ folder, draft, begins, top, more = [], other = null, onOther, children }: { /** Where its tabs stand, when that isn't above it. */ top?: HTMLElement | null; /** Tabs that aren't the user's own, and the one of them that is shown. `children` is what stands in it. */ more?: { id: string; name: string; note?: string | undefined }[]; other?: string | null; onOther?: (id: string | null) => void; children?: ReactNode; /** null: the user's own folder, and every terminal that is open. */ folder: string | null; /** One opens by itself when there is none. */ begins?: boolean; /** The message box that gets what stands here, when the user asks about it. */ draft: string }): ReactNode {
  const connected = useApp((s) => s.connected)
  const [all, setAll] = useState<Terminal[]>([])
  const [chosen, setChosen] = useState<string | null>(null)
  const [link, setLink] = useState<string | null>(null)
  const [starting, setStarting] = useState(false), [known, setKnown] = useState(false), begun = useRef(false)
  const body = useRef<HTMLDivElement>(null)
  const words = useRef<Record<string, Screen['words']>>({})

  useEffect(() => {
    if (!connected) return
    let news = false
    const stop = client.on('terminals', (list) => { news = true; setAll(list) })
    void attempt(async () => { const list = await client.ask('terminals.list'); if (!news) setAll(list); setKnown(true) })
    return () => { news = true; stop() }
  }, [connected])

  const here = all.filter((t) => folder === null || t.folder === folder)
  const now = here.find((t) => t.id === chosen) ?? here.at(-1) ?? null

  const note = link ? `${LINK_KEY} and click opens ${link}` : now?.state === 'closed' && now.exitCode ? `Ended with code ${now.exitCode}` : null

  const open = async (): Promise<void> => {
    setStarting(true)
    const t = await attempt(() => client.ask('terminals.open', { ...(folder ? { folder } : {}), ...guess((body.current?.clientWidth ?? 640) - 24, (body.current?.clientHeight ?? 300) - 16) }))
    if (t) { setAll((list) => (list.some((x) => x.id === t.id) ? list : [...list, t])); setChosen(t.id); onOther?.(null) }
    setStarting(false)
  }
  // Whoever comes here wants to type, so it is there at once. After the last one was closed nothing opens by itself.
  useEffect(() => { if (begins && known && !here.length && !begun.current) { begun.current = true; void open() } else if (here.length) begun.current = true }, [begins, known, here.length])
  const close = (id: string): void => {
    const i = here.findIndex((t) => t.id === id)
    if (id === now?.id) setChosen((here[i + 1] ?? here[i - 1])?.id ?? null)
    void attempt(() => client.ask('terminals.close', { id }))
  }
  const arrows = (e: KeyboardEvent): void => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!step || !now) return
    const next = here[(here.indexOf(now) + step + here.length) % here.length]!
    e.preventDefault()
    setChosen(next.id); onOther?.(null)
    document.getElementById(`terminal-tab-${next.id}`)?.focus()
  }

  const ask = (): void => { const w = now && words.current[now.id]?.(), said = w ? (w.marked ? w.text.trimEnd() : endOf(w.text)) : ''; if (said) putToChat(draft, `This stands in my terminal:\n\n${block(said)}`); else notify('Nothing stands in this terminal yet.') }
  // One terminal needs no tab. It is what one sees.
  const tabs = here.length + more.length > 1 || (!top && here.length > 0), line = <>
    {tabs && <div className={top ? 'side-tablist' : 'terminal-tabs'} role="tablist" aria-label="Terminals" onKeyDown={arrows}>
      {more.map((m) => <span key={m.id} className={`tab ${other === m.id ? 'on' : ''}`}><button type="button" role="tab" aria-selected={other === m.id} tabIndex={other === m.id ? 0 : -1} onClick={() => onOther?.(m.id)}><b>{m.name}</b>{m.note && <small>{m.note}</small>}</button></span>)}
      {here.map((t) => (
        <span key={t.id} className={`tab ${t === now && !other ? 'on' : ''}`}>
          <button id={`terminal-tab-${t.id}`} type="button" role="tab" aria-selected={t === now && !other} aria-controls={`terminal-${t.id}`} title={t.folder} tabIndex={t === now && !other ? 0 : -1} onClick={() => { setChosen(t.id); onOther?.(null) }}><b>{t.title}</b>{t.state === 'closed' ? <small>ended</small> : folder === null && <small>{folderName(t.folder)}</small>}</button>
          <button type="button" className="tab-close" aria-label={`Close ${t.title}`} title={t.state === 'open' ? 'Close it. What runs in it ends' : 'Close it'} onClick={() => close(t.id)}><Icon name="close" /></button>
        </span>
      ))}
    </div>}
    <IconButton icon="plus" look="small" tip="New terminal" disabled={starting || !connected} onClick={() => void open()} />
    {/* Up here, because a line below would change the size of the terminal each time it comes and goes. */}
    {note && <p className="terminal-note" title={note}>{note}</p>}
    {now && !other && (top ? <IconButton icon="chat" look="small" tip="Ask the AI about what is marked, or the last lines" onClick={ask} /> : <Button small look="quiet" title="Puts what is marked, or the last lines, into your message" onClick={ask}>Ask the AI</Button>)}
  </>
  return (
    <section className={`terminal ${top === undefined ? '' : 'headless'}`} aria-label="Terminal">
      {top ? createPortal(line, top) : top === undefined && <div className="terminal-top">{line}</div>}
      <div className="terminal-body" ref={body}>
        {here.map((t) => <Drawn key={t.id} terminal={t} shown={t === now && !other} onLink={setLink} words={words} />)}
        {children}
        {!now && !other && (
          <div className="terminal-empty">
            <p>Your own terminal{folder ? ` in ${folderName(folder)}` : ''}. Type any command, or start any program.</p>
            <Button look="main" disabled={starting || !connected} onClick={() => void open()}>Open a terminal</Button>
          </div>
        )}
      </div>
    </section>
  )
}

function Drawn({ terminal, shown, onLink, words }: { terminal: Terminal; shown: boolean; onLink: (url: string | null) => void; words: RefObject<Record<string, Screen['words']>> }): ReactNode {
  const into = useRef<HTMLDivElement>(null)
  const screen = useRef<Screen | null>(null)
  const { id } = terminal
  useEffect(() => {
    const s = draw(id, into.current!, onLink)
    screen.current = s
    const all = words.current
    all[id] = s.words
    return () => { screen.current = null; delete all[id]; s.end() }
  }, [id, onLink, words])
  useEffect(() => { if (shown) { screen.current?.show(); screen.current?.focus() } }, [shown])
  return <div className="terminal-screen" id={`terminal-${id}`} role="tabpanel" aria-labelledby={`terminal-tab-${id}`} hidden={!shown}><div ref={into} /></div>
}
