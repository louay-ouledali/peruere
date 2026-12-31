import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { HelpWay } from '@app/shared'
import { client } from '../../lib/client.ts'
import { Button } from '../../ui/basics.tsx'
import { copyText } from '../../lib/copy.ts'
import { wrong } from '../../lib/format.ts'
import { IconButton } from '../../ui/Icons.tsx'
import { Ring } from '../../ui/Ring.tsx'
import './words.css'

const WAYS: { way: HelpWay; name: string }[] = [{ way: 'better', name: 'Better' }, { way: 'shorter', name: 'Shorter' }, { way: 'friendlier', name: 'Friendlier' }, { way: 'formal', name: 'More formal' }, { way: 'translate', name: 'Translate' }, { way: 'explain', name: 'Explain' }]
const LANGUAGES = ['English', 'German', 'French', 'Spanish', 'Italian', 'Turkish', 'Arabic', 'Portuguese', 'Polish'], LAST = 'words-language'
interface Got { text?: string; problem?: string; colours?: Record<string, string> }
interface Made { id: string; way: HelpWay; name: string; text: string; done?: boolean; problem?: string }

/** Marked words of any program come in, and go back better. The words from before stay to be seen until the new ones are put in. */
export function Words(): ReactNode {
  const [got, setGot] = useState<Got>({}), [made, setMade] = useState<Made | null>(null), [wish, setWish] = useState(''), [languages, setLanguages] = useState(false), [mine, setMine] = useState(false), [copied, setCopied] = useState(false), bridge = window.bridge.rewrite!, now = useRef<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    const take = (x: Got): void => { for (const [name, value] of Object.entries(x.colours ?? {})) document.documentElement.style.setProperty(name, value); now.current = null; setGot(x); setMade(null); setWish(''); setLanguages(false); setMine(false); field.current?.focus() }
    bridge.onState(take); void bridge.state().then(take); client.connect().catch(() => {})
    return client.on('rewrite', (p) => { if (p.id === now.current) setMade((m) => m && { ...m, text: p.text || m.text, done: !!p.done, ...(p.problem ? { problem: p.problem } : {}) }) })
  }, [bridge])
  const stop = (): void => { if (now.current) void client.ask('rewrite.stop', { id: now.current }).catch(() => {}); now.current = null }
  const begin = (way: HelpWay, name: string, more: { wish?: string; to?: string } = {}): void => {
    setMine(false); setLanguages(false); setMade({ id: '', way, name, text: '' })
    client.ask('rewrite.begin', { text: got.text!, way, ...more }).then(({ id }) => { now.current = id; setMade((m) => m && { ...m, id }) }, (e: unknown) => setMade((m) => m && { ...m, done: true, problem: wrong(e) }))
  }
  const choose = (w: (typeof WAYS)[number]): void => { if (w.way === 'translate') setLanguages(true); else begin(w.way, w.name) }
  const translate = (to: string): void => { localStorage.setItem(LAST, to); begin('translate', to, { to }) }
  const first = localStorage.getItem(LAST), all = first ? [first, ...LANGUAGES.filter((l) => l !== first)] : LANGUAGES
  const back = (): void => { stop(); setMade(null); setMine(false); setTimeout(() => field.current?.focus()) }, close = (): void => { stop(); bridge.close() }
  const fits = !!made?.done && !!made.text && !made.problem, put = (): void => { if (fits && made.way !== 'explain') bridge.take(made.text) }
  const keys = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); if (made || languages) { back(); setLanguages(false) } else close() }
    else if (e.key === 'Enter' && fits && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); put() }
    else if (!made && !wish && /^[1-9]$/.test(e.key) && !e.ctrlKey && !e.altKey) { const n = +e.key - 1; if (languages ? all[n] : WAYS[n]) { e.preventDefault(); if (languages) translate(all[n]!); else choose(WAYS[n]!) } }
  }
  // A pressed button is gone afterwards, and the keyboard with it. So the whole window listens.
  useEffect(() => { addEventListener('keydown', keys); return () => removeEventListener('keydown', keys) })
  return (
    <main className="words">
      <header><h1>{got.problem ? 'Better words' : made ? made.name.charAt(0).toUpperCase() + made.name.slice(1) : languages ? 'Into which language?' : 'What should happen with it?'}</h1><IconButton icon="close" look="small" tip="Close" tipAt="to-left" onClick={close} /></header>
      {got.problem ? <p className="words-none" role="alert">{got.problem}</p> : <>
        <div className={`words-text ${made && !mine ? 'new' : ''}`} dir="auto" aria-live="polite">{made && !mine ? made.text || (made.problem ? '' : <Ring size={26} />) : got.text}</div>
        {made?.problem && <p role="alert">{made.problem}</p>}
        {made ? <footer>
          {made.way !== 'explain' && <Button look="main" disabled={!fits} onClick={put}>Put it in</Button>}
          <Button onClick={back}>{made.done ? 'Something else' : 'Stop'}</Button>
          <span className="gap" />
          {made.done && !!made.text && <><button type="button" className="link" aria-pressed={mine} onClick={() => setMine(!mine)}>{mine ? 'Show the new one' : 'Show mine'}</button><IconButton icon={copied ? 'done' : 'copy'} look="small" tip={copied ? 'Copied' : 'Copy'} tipAt="above to-left" onClick={() => void copyText(made.text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1_300) })} /></>}
        </footer> : <>
          <div className="words-ways">{languages ? all.map((l) => <Button key={l} small onClick={() => translate(l)}>{l}</Button>) : WAYS.map((w) => <Button key={w.way} small onClick={() => choose(w)}>{w.name}</Button>)}</div>
          <form onSubmit={(e) => { e.preventDefault(); const t = wish.trim(); if (t) { if (languages) translate(t); else begin('own', t, { wish: t }) } }}><input ref={field} className="field" autoFocus maxLength={500} value={wish} placeholder={languages ? 'Another language' : 'Or say it in your own words'} aria-label={languages ? 'Another language' : 'What should happen'} onChange={(e) => setWish(e.target.value)} /><IconButton icon="send" look="small main" tip="Do it" tipAt="to-left" type="submit" disabled={!wish.trim()} /></form>
        </>}
      </>}
    </main>
  )
}
