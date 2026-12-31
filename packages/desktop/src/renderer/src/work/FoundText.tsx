import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { FoundFile, FoundPlace, FoundWords } from '@app/shared'
import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { openFile } from '../lib/side.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Button } from '../ui/basics.tsx'
import './found.css'

const FIRST = 5, FILES = 30
const keyOf = (f: FoundFile, p: FoundPlace): string => `${f.path}:${p.line}:${p.col}`
/** Where words stand in the files of a project, below the names that were found. They can be replaced in one step. */
export function FoundText({ sessionId, words }: { sessionId: string; words: string }): ReactNode {
  const [got, setGot] = useState<{ words: string; is: FoundWords } | null>(null), [why, setWhy] = useState(''), [to, setTo] = useState<string | null>(null), [not, setNot] = useState<ReadonlySet<string>>(new Set()), [open, setOpen] = useState<ReadonlySet<string>>(new Set()), [all, setAll] = useState(false), [busy, setBusy] = useState(false), [turn, setTurn] = useState(0), connected = useApp((s) => s.connected), asks = words.trim().length > 1, writes = useRef(false)
  writes.current = to !== null
  useEffect(() => { setTo(null); setOpen(new Set()); setAll(false) }, [sessionId, words])
  useEffect(() => {
    setNot(new Set()); setWhy('')
    if (!asks || !connected) { setGot(null); return }
    let on = true
    const t = setTimeout(() => { client.ask('project.find', { sessionId, words }).then((is) => { if (on) setGot({ words, is }) }, (e: unknown) => { if (on) { setGot(null); setWhy(wrong(e)) } }) }, 250)
    return () => { on = false; clearTimeout(t) }
  }, [sessionId, words, asks, connected, turn])
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | undefined
    // While somebody chooses what to replace, the list stays as it is.
    const off = client.on('project.changed', (p) => { if (p.sessionId !== sessionId) return; clearTimeout(t); t = setTimeout(() => { if (!writes.current) setTurn((n) => n + 1) }, 1_000) })
    return () => { clearTimeout(t); off() }
  }, [sessionId])
  if (!asks) return null
  const again = why && <p role="status">{why} <button type="button" className="link alone" onClick={() => setTurn((n) => n + 1)}>Look again</button></p>
  if (!got || got.words !== words) return again ? <div className="found">{again}</div> : null
  const { files, more } = got.is
  if (!files.length) return <p className="soft">{more ? 'These words were not found in the time there was. Not every file was looked at.' : 'These words stand in no file.'}</p>
  // A file with more places than are shown goes as a whole or not at all.
  const whole = (f: FoundFile): boolean => f.all > f.places.length, kept = (f: FoundFile): number => (whole(f) ? (not.has(f.path) ? 0 : f.all) : f.places.filter((p) => !not.has(keyOf(f, p))).length)
  const sum = files.reduce((n, f) => n + f.all, 0), chosen = files.reduce((n, f) => n + kept(f), 0), keys = (f: FoundFile): string[] => (whole(f) ? [f.path] : f.places.map((p) => keyOf(f, p)))
  const turnOff = (which: string[], off: boolean): void => setNot((was) => { const next = new Set(was); for (const k of which) if (off) next.add(k); else next.delete(k); return next })
  const go = (): void => {
    if (to === null || !chosen || busy) return
    const only = files.filter((f) => kept(f)).map((f) => ({ path: f.path, mark: f.mark, ...(kept(f) < f.all ? { at: f.places.filter((p) => !not.has(keyOf(f, p))).map(({ line, col }) => ({ line, col })) } : {}) }))
    setBusy(true); setWhy('')
    client.ask('project.replace', { sessionId, words, to, only }).then((r) => {
      setTo(null); setTurn((n) => n + 1)
      notify(`${r.places.toLocaleString('en')} ${r.places === 1 ? 'place' : 'places'} in ${r.files.toLocaleString('en')} ${r.files === 1 ? 'file' : 'files'} replaced.`, { name: 'Take it back', run: () => void attempt(() => client.ask('project.return', { sessionId, taken: r.taken })) })
    }, (e: unknown) => setWhy(wrong(e))).finally(() => setBusy(false))
  }
  const row = (f: FoundFile, p: FoundPlace): ReactNode => {
    const key = keyOf(f, p)
    return (
      <div key={key} className="found-place">
        {to !== null && !whole(f) && <input type="checkbox" aria-label={`Replace in line ${p.line} of ${f.path}`} checked={!not.has(key)} onChange={() => turnOff([key], !not.has(key))} />}
        <button type="button" onClick={() => openFile(sessionId, { path: f.path, from: p.line })}><small>{p.line}</small><code>{p.text.slice(0, p.from)}<mark>{p.text.slice(p.from, p.to)}</mark>{p.text.slice(p.to)}</code></button>
      </div>
    )
  }
  const rest = files.length - FILES
  return (
    <div className="found">
      <div className="found-sum"><span className="soft">{more ? `${sum.toLocaleString('en')} ${sum === 1 ? 'place' : 'places'} in ${files.length.toLocaleString('en')} ${files.length === 1 ? 'file' : 'files'}, and there are more.` : `${sum.toLocaleString('en')} ${sum === 1 ? 'place' : 'places'} in ${files.length.toLocaleString('en')} ${files.length === 1 ? 'file' : 'files'}.`}</span>{to === null && <Button small look="quiet" onClick={() => setTo('')}>Replace</Button>}</div>
      {to !== null && (
        <form onSubmit={(e) => { e.preventDefault(); go() }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setTo(null) } }}>
          <input className="field" autoFocus aria-label={`What stands in the place of ${words}`} placeholder="Replace with" value={to} maxLength={2_000} spellCheck={false} autoCapitalize="off" autoComplete="off" onChange={(e) => { setTo(e.target.value); setWhy('') }} />
          <Button type="submit" small look="main" disabled={busy || !chosen || to === words}>{busy ? 'Replacing' : to ? `Replace ${chosen.toLocaleString('en')} ${chosen === 1 ? 'place' : 'places'}` : `Take out ${chosen.toLocaleString('en')} ${chosen === 1 ? 'place' : 'places'}`}</Button>
          {more && <p className="soft">Only what is in this list is replaced.</p>}
        </form>
      )}
      {again}
      {files.slice(0, all ? undefined : FILES).map((f) => {
        const cut = f.path.lastIndexOf('/') + 1, shown = open.has(f.path) || to !== null ? f.places : f.places.slice(0, FIRST)
        return (
          <section key={f.path} aria-label={f.path}>
            <h4 title={f.path}>{to !== null && <input type="checkbox" aria-label={`Replace in ${f.path}`} checked={kept(f) === f.all} ref={(e) => { if (e) e.indeterminate = kept(f) > 0 && kept(f) < f.all }} onChange={() => turnOff(keys(f), kept(f) === f.all)} />}<b>{f.path.slice(cut)}</b><span>{f.path.slice(0, Math.max(0, cut - 1))}</span></h4>
            {shown.map((p) => row(f, p))}
            {shown.length < f.places.length ? <button type="button" className="link" onClick={() => setOpen(new Set([...open, f.path]))}>{f.all - shown.length} more</button> : whole(f) && <p className="soft">{f.all - f.places.length} more in this file</p>}
          </section>
        )
      })}
      {!all && rest > 0 && <button type="button" className="link" onClick={() => setAll(true)}>{`Show ${rest.toLocaleString('en')} ${rest === 1 ? 'more file' : 'more files'}`}</button>}
    </div>
  )
}
