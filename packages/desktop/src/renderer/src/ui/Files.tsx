import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { ChatFile } from '@app/shared'
import { client } from '../lib/client.ts'
import { content, detach, fileSize, isShown, pictureOf, useDraftsOf, type Draft } from '../lib/files.ts'
import { pulled } from '../lib/shelf.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Icon } from './Icons.tsx'
import './shots.css'

const KIND: Record<ChatFile['kind'], string> = { picture: 'Picture', pdf: 'PDF', word: 'Word', excel: 'Excel', powerpoint: 'Presentation', table: 'Table', text: 'Text', web: 'Web page', sound: 'Sound' }
/** Each a whole phrase, so another language can say it in its own way. */
export const pagesOf = (kind: ChatFile['kind'], n: number): string => (kind === 'powerpoint' ? `${n} ${n === 1 ? 'slide' : 'slides'}` : kind === 'excel' ? `${n} ${n === 1 ? 'sheet' : 'sheets'}` : `${n} ${n === 1 ? 'page' : 'pages'}`)
export const about = (f: ChatFile): string => [isShown(f) ? 'Picture' : KIND[f.kind], ...(f.pages ? [pagesOf(f.kind, f.pages)] : []), fileSize(f.bytes)].join(', ')

/** What a phone can do with a file. The app on it fills this in. */
export const hands: { name: string; go: (f: ChatFile) => Promise<unknown> }[] = []

/** Puts a file where the user wants it. On the phone the app there does that. */
export async function saveAs(f: ChatFile): Promise<boolean> {
  const phone = hands.find((h) => h.name === 'Save')
  if (phone) { await phone.go(f); return false }
  const path = await window.bridge.saveAs(f.name)
  if (path) await client.ask('files.save', { id: f.id, path })
  return !!path
}

function Acts({ f, far }: { f: ChatFile; far?: boolean }): ReactNode {
  const phones = useApp((s) => s.phones)
  const [sent, setSent] = useState(false), [busy, setBusy] = useState(false)
  const run = (what: () => Promise<unknown>): void => { setBusy(true); void attempt(what).finally(() => setBusy(false)) }
  if (far) return <div className="file-acts">{busy ? <button type="button" disabled>Loading</button> : hands.map((h) => <button key={h.name} type="button" onClick={() => run(() => h.go(f))}>{h.name}</button>)}</div>
  const open = async (): Promise<void> => { const problem = await window.bridge.openFile((await client.ask('files.open', { id: f.id })).path); if (problem) notify(problem) }
  return (
    <div className="file-acts">
      {f.opens && <button type="button" disabled={busy} onClick={() => run(open)}>Open</button>}
      <button type="button" disabled={busy} onClick={() => run(() => saveAs(f))}>Save as</button>
      {!!phones?.phones.length && <button type="button" disabled={busy || sent} onClick={() => run(async () => { await client.ask('files.offer', { id: f.id }); setSent(true) })}>{sent ? 'Ready on your phone' : 'Send to phone'}</button>}
    </div>
  )
}

function Picture({ f, far }: { f: ChatFile; far?: boolean }): ReactNode {
  const [src, setSrc] = useState<string | null>(null), [large, setLarge] = useState<string | null>(null), [gone, setGone] = useState(false)
  const box = useRef<HTMLDialogElement>(null)
  useEffect(() => { let on = true; pictureOf(f).then((s) => { if (on) setSrc(s) }, () => { if (on) setGone(true) }); return () => { on = false } }, [f])
  const show = (): void => { setLarge(src); box.current?.showModal(); void pictureOf(f, true).then(setLarge, () => {}) }
  return (
    <figure className="shown" {...(far ? {} : pulled({ kind: 'pictures', files: [f] }))}>
      {src ? <button type="button" className="shown-picture" aria-label={`Show ${f.name} large`} onClick={show}><img src={src} alt={f.name} /></button> : <p className="soft">{gone ? 'This picture can’t be shown.' : 'Loading'}</p>}
      <figcaption><span title={f.name}>{f.name}</span><Acts f={f} far={far} /></figcaption>
      <dialog ref={box} className="large" aria-label={f.name} onClick={() => box.current?.close()} onClose={() => setLarge(null)}>{large && <img src={large} alt={f.name} />}</dialog>
    </figure>
  )
}

/** Several pictures of one message are one small group: a glance shows all, a click shows one large, and the arrows lead through them. */
function Shots({ files, far }: { files: ChatFile[]; far?: boolean }): ReactNode {
  const [src, setSrc] = useState<Record<string, string>>({}), [at, setAt] = useState(0), box = useRef<HTMLDialogElement>(null), one = files[Math.min(at, files.length - 1)]!, [large, setLarge] = useState<{ id: string; src: string } | null>(null), [open, setOpen] = useState(false)
  useEffect(() => { let on = true; for (const f of files) pictureOf(f).then((s) => { if (on) setSrc((x) => ({ ...x, [f.id]: s })) }, () => { if (on) setSrc((x) => ({ ...x, [f.id]: '' })) }); return () => { on = false } }, [files.map((f) => f.id).join()])
  useEffect(() => { if (!open) return; let on = true; pictureOf(one, true).then((s) => { if (on) setLarge({ id: one.id, src: s }) }, () => {}); return () => { on = false } }, [open, one])
  const go = (by: number): void => setAt((n) => (Math.min(n, files.length - 1) + by + files.length) % files.length), seen = large?.id === one.id ? large.src : src[one.id]
  return (
    <section className="shots" aria-label={`${files.length} pictures`}>
      <div className="shots-all" data-n={files.length === 2 || files.length === 4 ? 2 : 3}>{files.map((f, n) => <button key={f.id} type="button" title={f.name} aria-label={`Show ${f.name} large`} onClick={() => { setAt(n); setOpen(true); box.current?.showModal() }} {...(far ? {} : pulled({ kind: 'pictures', files: [f] }))}>{src[f.id] ? <img src={src[f.id]} alt={f.name} /> : <span className="soft">{src[f.id] === '' ? 'This picture can’t be shown.' : 'Loading'}</span>}</button>)}</div>
      <p title={far ? undefined : 'Pull all of them to the side or into the message'} {...(far ? {} : pulled({ kind: 'pictures', files }))}>{files.length} pictures</p>
      <dialog ref={box} className="large shots-large" aria-label={one.name} onClick={(e) => { if (e.target === e.currentTarget || (e.target as HTMLElement).tagName === 'IMG') box.current?.close() }} onClose={() => { setOpen(false); setLarge(null) }} onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); go(e.key === 'ArrowLeft' ? -1 : 1) } }}>
        {open && <>{seen && <img src={seen} alt={one.name} />}<div className="shots-foot"><button type="button" className="icon-button" aria-label="The one before" onClick={() => go(-1)}><Icon name="left" /></button><span>{one.name.replace(/\.\w{2,5}$/, '')}, {Math.min(at, files.length - 1) + 1} of {files.length}</span><button type="button" className="icon-button" aria-label="The next one" onClick={() => go(1)}><Icon name="right" /></button><Acts key={one.id} f={one} far={far} /></div></>}
      </dialog>
    </section>
  )
}

/** The first page of a PDF, and the first words of everything else. */
export function Preview({ f, far }: { f: ChatFile; far?: boolean }): ReactNode {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [text, setText] = useState<string | null>(null), [scan, setScan] = useState<string | null>(null)
  const drawn = f.kind === 'pdf' && !far && !f.eyes && f.bytes < 3e7
  const [page, setPage] = useState(drawn)
  useEffect(() => {
    let on = true
    const words = (): void => void client.ask('files.look', { id: f.id }).then((l) => { if (on) setText(l.text.trim() || 'There is no text in it.') }, () => { if (on) setText('This file is gone.') })
    if (f.eyes) pictureOf(f).then((s) => { if (on) setScan(s) }, words)
    else if (!page) words()
    else void (async () => {
      const [data, { firstPage }] = await Promise.all([content(f.id), import('../lib/pdf.ts')])
      if (on && canvas.current) await firstPage(data, canvas.current, 520)
    })().catch(() => { if (on) setPage(false) })
    return () => { on = false }
  }, [f, page])
  return <div className="file-look">{scan ? <img src={scan} alt="The first page" /> : page ? <canvas ref={canvas} role="img" aria-label="The first page" /> : <pre>{text ?? 'Loading'}</pre>}</div>
}

function Card({ f, far, start }: { f: ChatFile; far?: boolean; start?: boolean }): ReactNode {
  const [open, setOpen] = useState(!!start)
  return (
    <section className="file" aria-label={f.name}>
      <div className="file-top" title={far ? undefined : 'Pull it to the side or into the message'} {...(far ? {} : pulled({ kind: 'file', file: f }))}><div><b title={f.name}>{f.name}</b><span>{about(f)}</span></div><div className="file-acts"><button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide' : 'Look'}</button></div><Acts f={f} far={far} /></div>
      {f.note && <p>{f.note}</p>}
      {open && <Preview f={f} far={far} />}
    </section>
  )
}

/** The files of a message. One that the AI just made shows its beginning at once. */
export function Files({ files, far }: { files: ChatFile[] | undefined; far?: boolean }): ReactNode {
  if (!files?.length) return null
  const some = files.filter(isShown)
  if (some.length > 1) return <div className="files"><Shots files={some} far={far} />{files.filter((f) => !isShown(f)).map((f) => <Card key={f.id} f={f} far={far} />)}</div>
  return <div className="files">{files.map((f) => (isShown(f) ? <Picture key={f.id} f={f} far={far} /> : <Card key={f.id} f={f} far={far} start={f.from === 'ai' && files.length === 1 && !far} />))}</div>
}

/** What is added to the next message, above the words. */
export function Drafts({ sessionId }: { sessionId: string | undefined }): ReactNode {
  const all = useDraftsOf(sessionId)
  if (!sessionId || !all.length) return null
  const state = (d: Draft): string => d.problem ?? (d.file ? about(d.file) : d.sent > 0.97 ? 'Reading' : `${fileSize(d.bytes)}, ${Math.round(d.sent * 100)}%`)
  return (
    <ul className="drafts" aria-label="Files for this message">
      {all.map((d) => (
        <li key={d.key} className={d.problem ? 'bad' : ''}>
          {d.thumb && <img src={d.thumb} alt="" />}
          <div><b title={d.name}>{d.file?.name ?? d.name}</b><span role={d.problem ? 'alert' : undefined}>{state(d)}</span></div>
          <button type="button" aria-label={`Remove ${d.name}`} onClick={() => detach(sessionId, d.key)}>Remove</button>
        </li>
      ))}
    </ul>
  )
}
/** Nothing is on its way, and nothing went wrong. */
export const useReady = (sessionId: string | undefined): { ready: boolean; some: boolean; eyes: boolean } => { const all = useDraftsOf(sessionId); return { ready: all.every((d) => d.file), some: all.length > 0, eyes: all.some((d) => d.file?.eyes) } }

/** Said before sending: this model would get a picture and see nothing. */
export function Blind({ name, other, onChoose, onStore }: { name: string; other: { name: string; place: string } | undefined; onChoose: () => void; onStore?: () => void }): ReactNode {
  return (
    <p className="blind" role="status">
      <span>{name} can’t see pictures.{other ? '' : ' None of your models can.'}</span>
      {other ? <button type="button" onClick={onChoose}>Use {other.name} instead ({other.place})</button> : onStore && <button type="button" onClick={onStore}>Look in the store</button>}
    </p>
  )
}

/** Pasted pictures and files. Office puts a picture next to copied text, and then the text is meant. */
export const pasted = (d: DataTransfer): File[] => (d.types.includes('text/plain') ? [] : [...d.files])
