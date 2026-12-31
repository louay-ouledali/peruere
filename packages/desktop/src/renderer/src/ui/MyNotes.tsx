import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { NotePast, NotePiece, UserNote } from '@app/shared'
import { client } from '../lib/client.ts'
import { putBack } from '../lib/files.ts'
import { when, wrong } from '../lib/format.ts'
import { showNote, useNotes } from '../lib/notes.ts'
import { addBeside, backToAnswer, type Thing } from '../lib/shelf.ts'
import { attempt, beginSession, notify, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'
import { Icon, IconButton } from './Icons.tsx'
import { More } from './More.tsx'
import './notes.css'

const show = (id: string | null): void => useNotes.setState({ on: id })
/** The user's own notes: all of them, or the one that is open. The AI reads none of them unless it is asked to. */
export function MyNotes(): ReactNode {
  const { on } = useNotes()
  useEffect(() => { void attempt(async () => useNotes.setState({ all: await client.ask('notes.list') })) }, [])
  return on ? <One key={on} id={on === 'new' ? null : on} /> : <All />
}

function All(): ReactNode {
  const all = useNotes((s) => s.all), [text, setText] = useState(''), [found, setFound] = useState<Record<string, string> | null>(null), words = text.trim()
  useEffect(() => {
    if (!words) { setFound(null); return }
    let on = true
    const t = setTimeout(() => void client.ask('notes.find', { text: words }).then((r) => { if (on) setFound(Object.fromEntries(r.map((x) => [x.id, x.piece]))) }, () => {}), 140)
    return () => { on = false; clearTimeout(t) }
  }, [words])
  if (!all) return null
  const some = found ? all.filter((n) => found[n.id] !== undefined) : all
  return (
    <section className="notes" aria-label="Notes">
      <div className="notes-bar">{all.length > 0 && <input className="field" type="text" maxLength={200} placeholder="Search in your notes" aria-label="Search in your notes" value={text} onChange={(e) => setText(e.target.value)} />}<Button small onClick={() => show('new')}>New note</Button></div>
      {!all.length ? <div className="space-none"><h3>No notes yet</h3><p>Write one, or save a plan or a letter here with “Save to”. The AI doesn’t read them by itself.</p></div>
        : <div className="notes-all">{some.map((n) => <button key={n.id} type="button" onClick={() => show(n.id)}><b>{n.pinned && <Icon name="tack" />}{n.title || 'Without words'}</b><p>{found?.[n.id] || n.start}</p><small>{[n.offer && 'A change waits', when(n.changed)].filter(Boolean).join(', ')}</small></button>)}{found && !some.length && <p className="soft">Nothing found.</p>}</div>}
    </section>
  )
}

/** One note as a part of the side. It is read there. A press on it opens it over the chat, to write in it. */
export function NoteHere({ t, id, sessionId }: { t: Thing; id: string | null; sessionId: string | null }): ReactNode {
  const changed = useNotes((s) => s.all?.find((n) => n.id === id)?.changed), [note, setNote] = useState<UserNote | null>(null), [gone, setGone] = useState(false), away = (): void => backToAnswer(sessionId ?? 'new', t.id)
  useEffect(() => { if (id) client.ask('notes.get', { id }).then((n) => { setNote(n); setGone(false) }, () => setGone(true)) }, [id, changed])
  // One that never got a word.
  useEffect(() => { if (!id) away() }, [id])
  if (gone) return <div className="soft said"><span>This note is gone.</span><button type="button" className="link" onClick={away}>Take it away</button></div>
  if (!note) return null
  const cut = note.text.indexOf('\n'), [name, words] = cut < 0 ? [note.text, ''] : [note.text.slice(0, cut), note.text.slice(cut + 1).trim()]
  return <button type="button" className="note-seen" title="Write in it" onClick={() => { if (!getSelection()?.toString()) showNote(note.id) }}>{name && <b>{name}</b>}{words && <p>{words}</p>}</button>
}
/** What can be put beside the chat: a new note, or one that is there. */
export function PickNote({ onPick }: { onPick: (id: string | null) => void }): ReactNode {
  const all = useNotes((s) => s.all)
  useEffect(() => { void attempt(async () => useNotes.setState({ all: await client.ask('notes.list') })) }, [])
  return <div className="pick-note"><button type="button" onClick={() => onPick(null)}><b>A new note</b></button>{all?.slice(0, 6).map((n) => <button key={n.id} type="button" onClick={() => onPick(n.id)}><b>{n.title || 'Without a name'}</b><span>{when(n.changed)}</span></button>)}{(all?.length ?? 0) > 6 && <button type="button" className="link" onClick={() => showNote(null)}>All {all!.length} notes</button>}</div>
}
/** The name of a note, as it is now. */
export const useNoteName = (id: string | null): string => useNotes((s) => (id && s.all?.find((n) => n.id === id)?.title) || (id ? 'Note' : 'New note'))

function One({ id: begun }: { id: string | null }): ReactNode {
  const [note, setNote] = useState<UserNote | null>(null), [text, setText] = useState(''), [said, setSaid] = useState<string | null>(null), [past, setPast] = useState<NotePast[] | null>(null), [asks, setAsks] = useState(false), [gone, setGone] = useState(false)
  const now = useRef({ id: begun, mark: '', saved: '', text: '', busy: false, /** Deleted: nothing is written any more. */ over: false, /** The page is left. What was typed last is still written, at once. */ left: false, chat: useApp.getState().open }), clock = useRef<ReturnType<typeof setTimeout>>(undefined)
  const took = useCallback((n: UserNote, keep = false): void => { const s = now.current; if (!s.id && useNotes.getState().beside) addBeside(s.left ? s.chat : useApp.getState().open, { kind: 'note', id: n.id }); s.id = n.id; s.mark = n.mark; s.saved = n.text; if (!keep) { s.text = n.text; setText(n.text) } setNote(n) }, [])
  const save = useCallback(async (): Promise<void> => {
    const s = now.current
    if (s.busy || s.over || s.text === s.saved || (!s.id && !s.text.trim())) return
    s.busy = true
    const words = s.text
    try { took(await client.ask('notes.write', { ...(s.id ? { id: s.id, mark: s.mark } : {}), text: words }), true); setSaid(null) } catch (e) {
      // It was written somewhere else meanwhile. Both stay: what is new there, and below it the words from here.
      const other = s.id ? await client.ask('notes.get', { id: s.id }).catch(() => null) : null
      if (other && other.mark !== s.mark) { s.text = `${other.text}\n\n${s.text}`; s.mark = other.mark; s.saved = other.text; setText(s.text); setNote(other); setSaid('It was changed somewhere else too. Your words stand below.') } else setSaid(wrong(e))
    } finally { s.busy = false }
    if (s.text === words || s.over) return
    if (s.left) return save()
    clock.current = setTimeout(() => void save(), 500)
  }, [took])
  useEffect(() => { if (begun) void client.ask('notes.get', { id: begun }).then((n) => took(n), () => setGone(true)) }, [begun, took])
  useEffect(() => { const s = now.current; s.left = false; return () => { clearTimeout(clock.current); s.left = true; void save() } }, [save])
  useEffect(() => client.on('notes.help', (h) => { if (h.id !== now.current.id) return; if (h.letters !== undefined) { setSaid(`${h.letters} letters so far`); return } setSaid(h.why ?? null); void client.ask('notes.get', { id: h.id }).then((n) => took(n), () => {}) }), [took])
  const title = useRef<HTMLTextAreaElement>(null), area = useRef<HTMLTextAreaElement>(null), cut = text.indexOf('\n'), [name, words] = cut < 0 ? [text, ''] : [text.slice(0, cut), text.slice(cut + 1)]
  useLayoutEffect(() => { const a = title.current; if (a) { a.style.height = '0'; a.style.height = `${a.scrollHeight}px` } }, [text])
  /** After the words were cut in two or put together, the cursor stands where it was. */
  const [spot, setSpot] = useState<{ in: 'title' | 'area'; at: number } | null>(null)
  useLayoutEffect(() => { if (!spot) return; const a = spot.in === 'title' ? title.current : area.current; a?.focus(); a?.setSelectionRange(spot.at, spot.at) }, [spot])
  const write = (t: string): void => { setText(t); now.current.text = t; clearTimeout(clock.current); clock.current = setTimeout(() => void save(), 600) }
  const act = (what: () => Promise<unknown>): void => void attempt(async () => { clearTimeout(clock.current); await save(); await what() })
  if (gone) return <div className="space-none"><h3>This note is gone</h3><Button small onClick={() => show(null)}>All notes</Button></div>
  const offered = note?.offered
  return (
    <section className="notes one" aria-label="A note">
      <div className={`notes-bar ${said ? 'says' : ''}`}>
        <IconButton icon="left" look="small" tip="All notes" onClick={() => show(null)} /><span className="soft" role="status">{said ?? (note ? `Saved ${when(note.changed).toLowerCase()}` : begun ? '' : 'It saves itself')}</span>
        {note && <><Button small look="quiet" aria-expanded={asks} onClick={() => { setAsks(!asks); setPast(null) }}>Ask the AI</Button>
          <More under what="More with this note" items={[
            { name: 'Put it into the chat', act: () => act(async () => { const chat = useApp.getState().open ?? (await beginSession())?.id; if (chat) putBack(chat, [await client.ask('notes.file', { id: note.id, sessionId: chat })]) }) },
            { name: note.pinned ? 'Unpin it' : 'Pin it to the top', act: () => act(async () => { await client.ask('notes.pin', { id: note.id, pinned: !note.pinned }); took(await client.ask('notes.get', { id: note.id })) }) },
            { name: past ? 'Hide earlier states' : 'Earlier states', act: () => { setAsks(false); if (past) setPast(null); else act(async () => setPast(await client.ask('notes.past', { id: note.id }))) } },
            { name: 'Keep it beside the chat', act: () => addBeside(useApp.getState().open, { kind: 'note', id: note.id }) },
            { name: 'Delete it', act: () => act(async () => { const { id } = note; now.current.over = true; await client.ask('notes.remove', { id }); show(null); notify('The note is deleted.', { name: 'Put it back', run: () => void attempt(async () => { await client.ask('notes.back', { id }); show(id) }) }) }) },
          ]} /></>}
      </div>
      {asks && note && <Help note={note} onSend={async (ask, modelId) => { await save(); await client.ask('notes.help', { id: note.id, mark: now.current.mark, ask, modelId }); setAsks(false); setSaid('It is writing') }} />}
      {past && note && <div className="notes-past">{past.length ? past.map((p) => <button key={p.n} type="button" onClick={() => void attempt(async () => { took(await client.ask('notes.restore', { id: note.id, n: p.n, mark: now.current.mark })); setPast(null); notify('This is how it was. The state before is kept too.') })}><b>{when(p.at)}</b><span>{p.start}</span></button>) : <p className="soft">There is no earlier state yet. One is kept every ten minutes while you write.</p>}</div>}
      {offered && <div className="notes-offer"><header><b>{offered.name} suggests</b><span>{offered.ask}</span></header>
        {offered.pieces.map((p) => <Piece key={p.id} p={p} onTake={() => act(async () => took(await client.ask('notes.take', { id: note!.id, piece: p.id })))} onLeave={() => act(async () => took(await client.ask('notes.leave', { id: note!.id, piece: p.id })))} />)}
        <footer><Button small look="main" onClick={() => act(async () => took(await client.ask('notes.take', { id: note!.id })))}>Take all</Button><Button small onClick={() => act(async () => took(await client.ask('notes.leave', { id: note!.id })))}>Leave all</Button></footer></div>}
      {/* The first line is the name of the note. Both fields are one text, and the cursor goes from one to the other. */}
      <textarea ref={title} className="note-title" rows={1} autoFocus={!begun} aria-label="The name of the note" placeholder="Name" value={name} disabled={!!begun && !note}
        onChange={(e) => { const v = e.target.value, n = v.indexOf('\n'), at = e.target.selectionStart; write(cut < 0 ? v : `${v}\n${words}`); if (n >= 0 && at > n) setSpot({ in: 'area', at: at - n - 1 }) }}
        onKeyDown={(e) => { const t = e.currentTarget, end = t.selectionStart === t.value.length && t.selectionEnd === t.value.length; if ((e.key === 'ArrowDown' || e.key === 'ArrowRight') && end) { e.preventDefault(); setSpot({ in: 'area', at: 0 }) } }} />
      <textarea ref={area} className="notes-text" aria-label="The note" placeholder={name ? '' : 'What you want to keep in mind'} value={words} disabled={!!begun && !note} onChange={(e) => write(`${name}\n${e.target.value}`)}
        onKeyDown={(e) => { const t = e.currentTarget; if (t.selectionStart || t.selectionEnd) return; if (e.key === 'Backspace') { e.preventDefault(); write(name + words); setSpot({ in: 'title', at: name.length }) } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { e.preventDefault(); setSpot({ in: 'title', at: name.length }) } }} />
    </section>
  )
}
function Piece({ p, onTake, onLeave }: { p: NotePiece; onTake: () => void; onLeave: () => void }): ReactNode {
  return <div className="notes-piece">{p.was.length > 0 && <del>{p.was.join('\n')}</del>}{p.now.length > 0 && <ins>{p.now.join('\n')}</ins>}<div>{p.clash ? <span className="soft">You changed this place since.</span> : <Button small onClick={onTake}>Take</Button>}<Button small look="quiet" onClick={onLeave}>Leave</Button></div></div>
}
/** Asking for a change. Who gets the note is always said. */
function Help({ note, onSend }: { note: UserNote; onSend: (ask: string, modelId: string) => Promise<void> }): ReactNode {
  const [all, setAll] = useState<{ modelId: string; name: string; away?: true; first?: true }[] | null>(null), [model, setModel] = useState(''), [ask, setAsk] = useState(''), who = all?.find((m) => m.modelId === model)
  useEffect(() => { void client.ask('notes.models').then((m) => { setAll(m); setModel((m.find((x) => x.first) ?? m[0])?.modelId ?? '') }, () => setAll([])) }, [])
  if (all && !all.length) return <p className="notes-help soft">Without a model nobody can help. Get one in the store first.</p>
  return (
    <form className="notes-help" onSubmit={(e) => { e.preventDefault(); if (ask.trim() && model) void attempt(() => onSend(ask.trim(), model)) }}>
      <input className="field" type="text" autoFocus maxLength={4_000} placeholder="What should be different? Such as: make it shorter" aria-label="What should be different" value={ask} onChange={(e) => setAsk(e.target.value)} />
      <div>{all && all.length > 1 && <select className="field" aria-label="Who helps" value={model} onChange={(e) => setModel(e.target.value)}>{all.map((m) => <option key={m.modelId} value={m.modelId}>{m.name}</option>)}</select>}<Button small look="main" type="submit" disabled={!ask.trim() || !model || note.working}>Ask</Button></div>
      <p>{who?.away ? `The note goes to ${who.name} on another computer. ` : ''}Nothing changes before you take it.</p>
    </form>
  )
}
