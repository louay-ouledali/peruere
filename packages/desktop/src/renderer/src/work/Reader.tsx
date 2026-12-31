import { useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import type { FileText, FolderList, Named } from '@app/shared'
import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { languageOf, paintLines } from '../lib/paint.ts'
import { openFile, openSide, setDraft, useSide } from '../lib/side.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { cellsOf, linkedFile, numbersOf, withoutTags } from '../lib/write.ts'
import { Button } from '../ui/basics.tsx'
import { Markdown } from '../ui/Markdown.tsx'
import { Icon, IconButton } from '../ui/Icons.tsx'
import { Changes, changeWords, Say, useChanges, useOwnChange } from './Changes.tsx'
import { FoundText } from './FoundText.tsx'
import { LineFrom } from './History.tsx'
import { Writer } from './Writer.tsx'
import './reader.css'

/** The files of the project, to look at and to write in beside the chat. A click on a number says something about that line, shift takes in the lines between. */
export function Reader(): ReactNode {
  const session = useApp((s) => s.sessions.find((x) => x.id === s.open)), at = useSide((s) => (session ? s.reading[session.id] : undefined))
  if (!session?.folder) return <div className="reader"><p className="soft">This chat works without a folder.</p></div>
  return at ? <Text key={`${session.id} ${at.path}`} sessionId={session.id} {...at} /> : <Look key={session.id} sessionId={session.id} />
}

/** All folders, and a field that finds files and the names in them. */
function Look({ sessionId }: { sessionId: string }): ReactNode {
  const [words, setWords] = useState(''), [found, setFound] = useState<Named[] | null>(null), typed = words.trim()
  useEffect(() => {
    if (!typed) { setFound(null); return }
    let here = true
    const t = setTimeout(() => void client.ask('project.names', { sessionId, words: typed }).then((all) => { if (here) setFound(all.filter((x) => x.kind !== 'folder')) }, () => {}), 120)
    return () => { here = false; clearTimeout(t) }
  }, [typed, sessionId])
  // What looks like a file and isn't there can be begun.
  const fresh = /^[^\\:*?"<>|]*[^\\/:*?"<>|\s.]\.[a-z\d]{1,12}$/i.test(typed) && !/(?:^|\/)\.{1,2}\/|^\/|\/\//.test(typed) && found && !found.some((x) => x.kind === 'file' && x.name.toLowerCase() === typed.toLowerCase()) ? typed : null
  const begin = (path: string): void => { setDraft(draftOf(sessionId, path), { text: '', mark: '' }); openFile(sessionId, { path }) }
  const open = (x: Named): void => openFile(sessionId, x.kind === 'name' ? { path: x.in!, find: x.name } : { path: x.name })
  return (
    <div className="reader">
      <input type="text" className="field" spellCheck={false} maxLength={100} placeholder="Find a file, a name or any words" aria-label="Find a file, a name or any words" value={words} onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && found?.[0]) open(found[0]); if (e.key === 'Escape' && words) { e.stopPropagation(); setWords('') } }} />
      <div className="reader-list">
        {!found ? <Folder sessionId={sessionId} path="" depth={0} /> : found.length ? found.map((x) => { const p = x.kind === 'name' ? x.in! : x.name, cut = p.lastIndexOf('/') + 1; return <button key={`${x.kind} ${x.name} ${x.in ?? ''}`} type="button" title={p} onClick={() => open(x)}><b>{x.kind === 'name' ? x.name : p.slice(cut)}</b><span>{x.kind === 'name' ? p : p.slice(0, Math.max(0, cut - 1))}</span></button> }) : !fresh && typed.length < 2 && <p className="soft">Nothing in the project is called like this.</p>}
        {found && <FoundText sessionId={sessionId} words={words} />}
        {!found && <button type="button" className="reader-new" onClick={() => openSide('todos')}>Open notes in the code</button>}
        {fresh && <button type="button" className="reader-new" onClick={() => begin(fresh)}>Make the file {fresh}</button>}
      </div>
    </div>
  )
}
function Folder({ sessionId, path, depth }: { sessionId: string; path: string; depth: number }): ReactNode {
  const changed = useChanges(sessionId)?.files, [is, setIs] = useState<FolderList | string | null>(null), [open, setOpen] = useState<string[]>([])
  useEffect(() => {
    let here = true
    const ask = (): void => void client.ask('project.folder', { sessionId, path }).then((l) => { if (here) setIs(l) }, (e: Error) => { if (here) setIs(wrong(e)) })
    ask()
    const off = client.on('project.changed', (p) => { if (p.sessionId === sessionId) ask() })
    return () => { here = false; off() }
  }, [sessionId, path])
  if (!is) return null
  if (typeof is === 'string') return <p className="soft">{is}</p>
  const inside = (name: string): string => (path ? `${path}/${name}` : name), style = { paddingLeft: 8 + depth * 16 }
  return <>
    {is.folders.map((f) => { const on = open.includes(f); return <div key={f}><button type="button" className="reader-folder" aria-expanded={on} style={style} onClick={() => setOpen(on ? open.filter((x) => x !== f) : [...open, f])}><Icon name={on ? 'down' : 'right'} /><b>{f}</b></button>{on && <Folder sessionId={sessionId} path={inside(f)} depth={depth + 1} />}</div> })}
    {is.files.map((f) => <button key={f} type="button" style={{ paddingLeft: 30 + depth * 16 }} title={inside(f)} onClick={() => openFile(sessionId, { path: inside(f) })}><b>{f}</b>{changed?.filter((c) => c.path === inside(f)).map((c) => <span key={c.path}>{changeWords(c)}</span>)}</button>)}
    {!is.folders.length && !is.files.length && !is.left.length && <p className="soft" style={style}>{depth ? 'Empty' : 'This folder is empty.'}</p>}
    {is.more > 0 && <p className="soft" style={style}>{is.more} more</p>}
    {depth === 0 && is.left.length > 0 && <p className="soft reader-left">Downloaded or built, so not shown: {is.left.join(', ')}</p>}
  </>
}

const WHY: Record<NonNullable<FileText['only']>, string> = { closed: 'This file may hold passwords or keys, so it stays closed here.', large: 'This file is too large to show.', binary: 'This file isn’t text.' }, PIECE = 100
/** Where a name is made, or else where it stands first. */
function lineOf(lines: string[], name: string): number {
  const word = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), made = new RegExp(`(?:\\b(?:function|class|interface|type|enum|const|let|var|def|fn|func|struct|trait|impl|module|namespace|fun|object|record)\\*?\\s+|^\\s*(?:(?:public|private|protected|static|async|export|override)\\s+)*)${word}\\b`), any = new RegExp(`(?<![\\w$])${word}(?![\\w$])`), at = lines.findIndex((l) => made.test(l))
  return (at < 0 ? lines.findIndex((l) => any.test(l)) : at) + 1
}
function Text({ sessionId, path, from, to, find }: { sessionId: string; path: string; from?: number; to?: number; find?: string }): ReactNode {
  const [is, setIs] = useState<FileText | string | null>(null), [asText, setAsText] = useState(from !== undefined || find !== undefined), [busy, setBusy] = useState(false), [range, setRange] = useState<[number, number] | null>(null), box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let here = true
    const ask = (): void => void client.ask('project.read', { sessionId, path }).then((f) => { if (here) setIs((was) => (was && typeof was === 'object' && was.text === f.text && was.only === f.only && was.mark === f.mark && was.picture === f.picture ? was : f)) }, (e: Error) => { if (here) setIs(wrong(e)) })
    ask()
    const off = client.on('project.changed', (p) => { if (p.sessionId === sessionId) ask() })
    window.addEventListener('focus', ask)
    return () => { here = false; off(); window.removeEventListener('focus', ask) }
  }, [sessionId, path])
  const text = is && typeof is === 'object' ? is.text : undefined, lines = useMemo(() => (text ?? '').replace(/\n$/, '').split('\n'), [text]), painted = useMemo(() => (text === undefined ? [] : paintLines(text.replace(/\n$/, ''), languageOf(path))), [text, path])
  // Goes to the place that was asked for as soon as the text is there. Later changes of the file don't pull the reader back.
  const there = text !== undefined
  useEffect(() => {
    if (!there) return
    const line = from ?? (find ? lineOf(lines, find) : 0)
    if (line < 1 || line > lines.length) { setRange(null); return }
    setRange([line, Math.min(to ?? line, lines.length)])
    requestAnimationFrame(() => box.current?.querySelector(`[data-n="${line}"]`)?.scrollIntoView({ block: 'center' }))
  }, [there, from, to, find])
  const pick = (e: MouseEvent): void => {
    const n = Number((e.target as Element).closest('span[data-n]')?.getAttribute('data-n'))
    if (n) setRange(e.shiftKey && range ? [Math.min(range[0], n), Math.max(range[1], n)] : range?.[0] === n && range[1] === n ? null : [n, n])
  }
  // A file that isn't there yet has its own name, also when another one ends like it.
  const begun = useSide((s) => s.drafts[draftOf(sessionId, path)]), name = begun?.mark === '' ? path : (typeof is === 'object' ? is?.path : undefined) ?? path, key = draftOf(sessionId, name), held = useSide((s) => s.drafts[key]), other = typeof is === 'object' && is?.path === name ? is.mark : undefined
  const clash = !!held && other !== undefined && other !== held.mark, cut = name.lastIndexOf('/') + 1, page = typeof is === 'object' ? is?.page : undefined, kind = page ? 'page' as const : kindOf(name), whole = kind && is && typeof is === 'object' && (page ? true : kind === 'picture' ? is.picture : there && text!.trim() && text!.length <= WHOLE) ? kind : null
  const own = useOwnChange(sessionId, name), [diff, setDiff] = useState(false), shown = diff && !!own.file && !held
  /** Deleted or renamed by something else while somebody writes in it. */
  const gone = !!held && held.mark !== '' && typeof is === 'string'
  const leave = (): void => { setDraft(key, null); if (held?.mark === '') openFile(sessionId, null) }
  const save = (mark: string): void => {
    if (!held || busy) return
    setBusy(true)
    void attempt(async () => {
      const r = await client.ask('project.write', { sessionId, path: name, mark, text: held.text }), back = r.taken
      // What was written while it was being saved stays open.
      const now = useSide.getState().drafts[key], more = !!now && now.text !== held.text
      setIs({ path: r.path, text: held.text, mark: r.mark }); setDraft(key, more ? { text: now.text, mark: r.mark } : null); if (!more) setAsText(true)
      if (back) notify(`${name.slice(cut)} is saved.`, { name: 'Take it back', run: () => void attempt(() => client.ask('project.return', { sessionId, taken: back })) })
    }).finally(() => setBusy(false))
  }
  return (
    <div className="reader">
      <header className="reader-top"><b title={name}>{name.slice(cut)}</b><span>{name.slice(0, Math.max(0, cut - 1))}</span>
        {held ? !clash && !gone && <><Button small look="quiet" disabled={busy} onClick={leave}>Cancel</Button><Button small disabled={busy || (held.mark !== '' && held.text === text)} onClick={() => save(held.mark)}>Save</Button></> : <>
          {own.file && !own.file.only && <Button small look="quiet" onClick={() => setDiff(!diff)}>{shown ? 'The whole file' : 'What changed'}</Button>}
          {whole && there && !shown && <Button small look="quiet" onClick={() => setAsText(!asText)}>{asText ? AS[whole] : 'As text'}</Button>}
          {there && !page && !shown && <IconButton icon="write" look="small" tip="Edit" onClick={() => setDraft(key, { text: text!, mark: (is as FileText).mark! })} />}
          <IconButton icon="folder" look="small" tip="All files" onClick={() => openFile(sessionId, null)} />
        </>}
      </header>
      {clash && <div className="reader-clash" role="alert"><span>The file was changed on the disk too. Which one stays?</span><Button small disabled={busy} onClick={() => save(other!)}>Mine</Button><Button small disabled={busy} onClick={() => setDraft(key, null)}>The one on the disk</Button></div>}
      {gone && <div className="reader-clash" role="alert"><span>The file isn’t on the disk any more. Your words are still here.</span><Button small disabled={busy} onClick={() => save('')}>Make it again</Button><Button small disabled={busy} onClick={() => { setDraft(key, null); openFile(sessionId, null) }}>Let it go</Button></div>}
      {held ? <Writer key={key} text={held.text} path={name} {...(range ? { at: range[0] } : {})} onChange={(words) => setDraft(key, { ...held, text: words })} onSave={() => save(held.mark)} onLeave={() => { if (held.text === (text ?? '')) leave(); else (document.activeElement as HTMLElement | null)?.blur() }} />
        : typeof is === 'string' ? <p className="soft">{is}</p> : shown ? <div className="reader-changes"><Changes sessionId={sessionId} only={name} /></div> : whole && (!asText || !there) ? <Whole kind={whole} file={is as FileText} sessionId={sessionId} /> : is?.only ? <p className="soft">{WHY[is.only]}</p> : there && (text === '' ? <p className="soft">This file is empty.</p> : (
        <div className="reader-text" data-file={path} tabIndex={0} ref={box} onClick={pick}><div style={{ '--digits': `${String(lines.length).length}ch` } as object}>
          {Array.from({ length: Math.ceil(painted.length / PIECE) }, (_, p) => (
            <div key={p} className="reader-piece" style={{ containIntrinsicHeight: `auto ${Math.min(PIECE, painted.length - p * PIECE) * 21}px` }}>{painted.slice(p * PIECE, (p + 1) * PIECE).map((parts, i) => {
              const n = p * PIECE + i + 1
              return <div key={n} className={[range && n >= range[0] && n <= range[1] ? 'picked' : '', own.fresh.has(n) ? 'fresh' : own.less.has(n) ? 'less' : ''].filter(Boolean).join(' ') || undefined}><span data-n={n} title="Say something about this line" /><code>{parts.length ? parts.map(([kind, t], k) => (kind ? <span key={k} className={`is-${kind}`}>{t}</span> : t)) : '\n'}</code></div>
            })}</div>
          ))}
        </div></div>
      ))}
      {there && !held && !shown && range && (!whole || asText) && <LineFrom sessionId={sessionId} path={name} line={range[0]} onOpen={() => openSide('past')} />}
      {there && !held && !shown && range && (!whole || asText) && <Say key={range.join()} path={path} rows={lines.slice(range[0] - 1, range[1]).map((t, i) => ({ n: range[0] + i, sign: ' ', text: t }))} sessionId={sessionId} onDone={() => setRange(null)} calm />}
    </div>
  )
}

/** Longer ones are only shown as text. */
const WHOLE = 300_000, ROWS = 300, AS = { page: 'As a page', table: 'As a table', picture: 'As a picture' }
type Kind = keyof typeof AS
const draftOf = (sessionId: string, path: string): string => `file ${sessionId} ${path}`
const kindOf = (name: string): Kind | null => (/\.(?:md|markdown|mdx)$/i.test(name) ? 'page' : /\.(?:csv|tsv)$/i.test(name) ? 'table' : /\.(?:png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i.test(name) ? 'picture' : null)
/** A page, a table or a picture, as it is meant to be looked at. */
function Whole({ kind, file, sessionId }: { kind: Kind; file: FileText; sessionId: string }): ReactNode {
  // A link to another file of the project opens it here. The others go where links go.
  const go = (e: MouseEvent): void => {
    const to = (e.target as Element).closest('a')?.getAttribute('href')
    if (!to || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(to)) return
    e.preventDefault()
    const at = linkedFile(file.path, to)
    if (at) openFile(sessionId, { path: at })
  }
  return <div className="reader-page" tabIndex={0} onClickCapture={go}>{kind === 'page' ? <Markdown text={withoutTags(file.page ?? file.text!)} /> : kind === 'table' ? <Cells text={file.text!} /> : <Picture file={file} />}</div>
}
function Picture({ file }: { file: FileText }): ReactNode {
  const [size, setSize] = useState('')
  return <><img src={file.picture} alt={file.path.split('/').at(-1)} onLoad={(e) => { const { naturalWidth: w, naturalHeight: h } = e.currentTarget; setSize(w && h ? `${w} x ${h}` : '') }} /><p className="soft">{size}</p></>
}
/** A click on the name of a column puts the rows in its order, a second one turns it round. */
function Cells({ text }: { text: string }): ReactNode {
  const [by, setBy] = useState<{ column: number; down: boolean } | null>(null), all = useMemo(() => cellsOf(text), [text]), [head = [], ...body] = all
  /** How each column is read as numbers. null: it holds words. */
  const numbers = useMemo(() => (all[0] ?? []).map((_, c) => { const filled = all.slice(1).map((r) => r[c]?.trim() ?? '').filter(Boolean), read = numbersOf(filled); return filled.length > 0 && filled.slice(0, 200).every((x) => read(x) !== null) ? read : null }), [all])
  const rows = useMemo(() => {
    if (!by) return body
    const { column: c, down } = by, read = numbers[c], less = (a: string, b: string): number => (read ? (read(a) ?? -1e308) - (read(b) ?? -1e308) : a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    return body.toSorted((a, b) => less(a[c] ?? '', b[c] ?? '') * (down ? -1 : 1))
  }, [all, by, numbers])
  return (
    <>
      <table className="reader-table">
        <thead><tr>{head.map((h, c) => <th key={c} className={numbers[c] ? 'number' : undefined} aria-sort={by?.column === c ? (by.down ? 'descending' : 'ascending') : undefined}><button type="button" title="Put the rows in this order" onClick={() => setBy(by?.column === c ? (by.down ? null : { column: c, down: true }) : { column: c, down: false })}>{h || `${c + 1}`}</button></th>)}</tr></thead>
        <tbody>{rows.slice(0, ROWS).map((r, i) => <tr key={i}>{head.map((_, c) => <td key={c} className={numbers[c] ? 'number' : undefined} title={r[c] && r[c].length > 40 ? r[c] : undefined}>{r[c]}</td>)}</tr>)}</tbody>
      </table>
      <p className="soft">{rows.length > ROWS ? `The first ${ROWS} of ${rows.length.toLocaleString('en')} rows` : `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`}</p>
    </>
  )
}
