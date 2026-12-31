import { videoPlayer } from '@app/shared'
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import type { ChatFile } from '@app/shared'
import { client } from '../lib/client.ts'
import { forChat } from '../lib/draw.ts'
import { isShown, pictureOf, putBack, upload } from '../lib/files.ts'
import { nameOf, filesOf, pulled, pulledPart, put, taken, takePicture, useLift, wordsOf, type Is, type Thing } from '../lib/shelf.ts'
import { openSide, useSide, type Place } from '../lib/side.ts'
import { attempt, beginSession, notify, useApp } from '../lib/store.ts'
import { useWords, writeWords } from '../lib/words.ts'
import { Button } from './basics.tsx'
import { Preview } from './Files.tsx'
import { NoteHere } from './MyNotes.tsx'
import { Icon } from './Icons.tsx'
import { LiveView } from './Live.tsx'
import { Markdown } from './Markdown.tsx'
import { LetterCard, PlanCard } from './Written.tsx'

/** What the user put here, each in the form it is best looked at. */
/** The words below their name. The first line isn't said twice. */
export const restOf = (text: string, name: string): string => { const at = text.search(/\S/), end = text.indexOf('\n', at), first = text.slice(at, end < 0 ? undefined : end); return end > 0 && first.replace(/[#*_`]/g, '').trim() === name && text.slice(end).trim() ? text.slice(end).trim() : text }
export function ThingView({ t, sessionId }: { t: Thing; sessionId: string | null }): ReactNode {
  const { is } = t
  if (is.kind === 'live') return <LiveView t={t} />
  if (is.kind === 'plan') return <PlanCard at={is.at} sessionId={sessionId ?? ''} rows={is.rows} open={false} beside />
  if (is.kind === 'letter') return <LetterCard at={is.at} sessionId={sessionId ?? ''} letter={is.letter} open={false} beside />
  if (is.kind === 'pictures') return <Pictures files={is.files} onTake={(id) => takePicture(sessionId, t.id, id)} />
  if (is.kind === 'drawing') return <Pictures files={[is.file]} onTake={() => {}} />
  if (is.kind === 'note') return <NoteHere t={t} id={is.id} sessionId={sessionId} />
  if (is.kind === 'file') return <Preview f={is.file} />
  if (is.kind === 'link') {
    const player = videoPlayer(is.url)
    if (player) return <iframe title={is.title} src={player} allow="autoplay; encrypted-media; picture-in-picture" sandbox="allow-scripts allow-same-origin allow-popups allow-presentation" allowFullScreen style={{ width: '100%', aspectRatio: '16 / 9', border: 0 }} />
  }
  if (is.kind === 'link') return <div className="thing-link"><p>{is.url.replace(/^https?:\/\/(www\.)?/, '')}</p><Button small onClick={() => void attempt(async () => { if (await window.bridge.side!.open(is.url)) openSide('browser'); else notify('This could not be opened.') })}>Open it here</Button></div>
  return <div className="thing-text"><Markdown text={restOf(is.text, t.name ?? nameOf(is))} /></div>
}
function Pictures({ files, onTake }: { files: ChatFile[]; onTake: (id: string) => void }): ReactNode {
  const [large, setLarge] = useState<{ name: string; src: string } | null>(null), box = useRef<HTMLDialogElement>(null)
  const show = (f: ChatFile): void => void attempt(async () => { setLarge({ name: f.name, src: await pictureOf(f, true) }); box.current?.showModal() })
  return <><div className={`thing-pictures ${files.length === 1 ? 'one' : ''}`}>{files.map((f) => <figure key={f.id} {...pulled({ kind: 'pictures', files: [f] })}><button type="button" title={f.name} aria-label={`Show ${f.name} large`} onClick={() => show(f)}><Thumb f={f} /></button>{files.length > 1 && <button type="button" className="thing-less" aria-label={`Take ${f.name} away`} title="Take it away" onClick={() => onTake(f.id)}><Icon name="close" /></button>}</figure>)}</div>
    <dialog ref={box} className="large" aria-label={large?.name} onClick={() => box.current?.close()}>{large && <img src={large.src} alt={large.name} />}</dialog></>
}
function Thumb({ f }: { f: ChatFile }): ReactNode {
  const [src, setSrc] = useState<string | null>(null), [gone, setGone] = useState(false)
  useEffect(() => { let on = true; pictureOf(f).then((s) => { if (on) setSrc(s) }, () => { if (on) setGone(true) }); return () => { on = false } }, [f])
  return src ? <img src={src} alt={f.name} draggable={false} /> : <span className="soft">{gone ? 'It is gone' : 'Loading'}</span>
}

/** Puts what was let go beside the chat, or above its message box. Files from outside are brought in first. */
export async function bring(d: { files: File[]; is: Is | null }, place: Place): Promise<void> {
  const { open, sessions, start } = useApp.getState()
  let chat = open
  if (d.files.length) {
    if (sessions.find((s) => s.id === open)?.unkept ?? (start.unkept && start.kind === 'chat')) return notify('A chat that isn’t kept takes no files.')
    chat ??= (await beginSession())?.id ?? null
    if (!chat) return
    const pictures: ChatFile[] = []
    for (const f of d.files.slice(0, 20)) { const file = await attempt(() => upload(chat!, f, () => {}, new AbortController().signal)); if (!file) continue; if (isShown(file)) pictures.push(file); else put(chat, { kind: 'file', file }, place) }
    if (pictures.length) put(chat, { kind: 'pictures', files: pictures }, place)
  } else if (d.is) {
    let { is } = d
    if (is.kind === 'pictures') { chat ??= (await beginSession())?.id ?? null; if (!chat) return; const files = await attempt(() => forChat((d.is as Extract<Is, { kind: 'pictures' }>).files, chat!)); if (!files) return; is = { ...is, files } }
    if (!put(chat, is, place)) return
  } else return notify('Nothing in it can be kept here.')
  if (place === 'side') openSide(null)
}

/** While something is pulled, the whole side says that it can be let go there. Where the side is closed, a strip at the right edge does. */
export function DropSide(): ReactNode {
  const lift = useLift((s) => s.lift), open = useSide((s) => s.open && !s.kind), [over, setOver] = useState(false)
  useEffect(() => { if (!lift) setOver(false) }, [lift])
  if (!lift || (lift.from?.place === 'side' && open)) return null
  return <div className={`drop-side ${over ? 'over' : ''}`} onDragOver={(e) => { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = e.dataTransfer.effectAllowed === 'move' ? 'move' : 'copy'; setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); const d = taken(e.dataTransfer); useLift.setState({ lift: null }); void bring(d, 'side') }}><p>{over ? 'Let go to keep it here' : 'Keep it in view here'}</p></div>
}
/** Puts it into the message, so the AI is asked about it: files as files, everything else as words. */
export function askAbout(is: Is, chat: string | null, name?: string): void {
  const files = filesOf(is), key = chat ?? 'new'
  if (files.length) void attempt(async () => { const to = chat ?? (await beginSession())?.id; if (!to) return; const own = await forChat(files, to); putBack(to, own); await Promise.all(own.map((f) => client.ask('files.hold', { id: f.id, on: true }).catch(() => {}))) })
  else writeWords(key, [useWords.getState()[key] ?? '', wordsOf(is, name)].filter((x) => x.trim()).join('\n\n'))
}
/** Over the message box a thing of the side goes into the message: files as files, everything else as words. Over the rest of the chat it stands above the box. */
export function letGo(e: DragEvent, chat: string | null): boolean {
  const own = pulledPart(e.dataTransfer, true)
  if (!own) return false
  const box = (e.target as Element).closest('.composer-box'), { is, from } = own
  if (!box) { if (from) void bring({ files: [], is }, 'middle'); return true }
  askAbout(is, chat, from?.name)
  return true
}
