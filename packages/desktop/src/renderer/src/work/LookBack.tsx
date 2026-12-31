import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { dayOf, LOOK_KINDS, type LookKind, type LookPage, type LookWish } from '@app/shared'
import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Button, Choice, Page } from '../ui/basics.tsx'
import type { IconName } from '../ui/Icons.tsx'
import { saveAs } from '../ui/Files.tsx'
import { Tiles } from '../ui/Tiles.tsx'
import './lookback.css'

type Span = 'week' | 'last-week' | 'month' | 'last-month' | 'own'
const SPANS: { value: Span; label: string }[] = [{ value: 'week', label: 'Last 7 days' }, { value: 'last-week', label: 'Last week' }, { value: 'month', label: 'This month' }, { value: 'last-month', label: 'Last month' }, { value: 'own', label: 'Other days' }]
function daysOf(span: Exclude<Span, 'own'>, now = new Date()): { from: string; to: string } {
  const d = (y: number, m: number, n: number): string => dayOf(new Date(y, m, n)), y = now.getFullYear(), m = now.getMonth(), n = now.getDate(), monday = n - ((now.getDay() + 6) % 7)
  return span === 'week' ? { from: d(y, m, n - 6), to: d(y, m, n) } : span === 'last-week' ? { from: d(y, m, monday - 7), to: d(y, m, monday - 1) } : span === 'month' ? { from: d(y, m, 1), to: d(y, m, n) } : { from: d(y, m - 1, 1), to: d(y, m, 0) }
}
const KIND: Record<LookKind, { name: string; icon: IconName; one: string; more: string }> = {
  followed: { name: 'Followed', icon: 'pin', one: 'thing you worked on', more: 'things you worked on' }, commits: { name: 'Changes', icon: 'code', one: 'change saved in a project', more: 'changes saved in projects' },
  files: { name: 'Files', icon: 'report', one: 'file made or changed', more: 'files made or changed' }, chats: { name: 'Chats', icon: 'chat', one: 'chat', more: 'chats' }, research: { name: 'Research', icon: 'search', one: 'research report', more: 'research reports' },
  dates: { name: 'Calendar', icon: 'calendar', one: 'appointment', more: 'appointments' }, notes: { name: 'Notes', icon: 'book', one: 'note', more: 'notes' }, pictures: { name: 'Pictures', icon: 'picture', one: 'picture', more: 'pictures' },
  jobs: { name: 'Bots', icon: 'bot', one: 'time a bot worked', more: 'times a bot worked' }, models: { name: 'The AI', icon: 'chip', one: 'model that answered', more: 'models that answered' },
}
/** Only what is on the paper while it is on the screen. It never gets printed. */
const LIVE = `.paper{padding:84px 80px 72px;border-radius:6px;cursor:default}[data-key]{border-radius:6px;transition:background .12s,box-shadow .12s;cursor:pointer}[data-key]:hover{background:#eef0f3;box-shadow:0 0 0 6px #eef0f3}.files [data-key]:hover{box-shadow:0 0 0 3px #eef0f3}.pictures [data-key]:hover{background:none;box-shadow:none}.pictures [data-key]:hover img{opacity:.45}
[contenteditable]{outline:none;border-radius:6px;cursor:text;transition:background .12s,box-shadow .12s}[contenteditable]:hover,[contenteditable]:focus{background:#eef0f3;box-shadow:0 0 0 6px #eef0f3}.own:empty::before{content:attr(data-empty);color:#868d96}`

/** The paper as it will be printed. The title and the own words are written on it, and a press on a line leaves it out. */
function Sheet({ page, words, busy, onTitle, onWords, onOut }: { page: LookPage; words: string; busy: boolean; onTitle: (t: string) => void; onWords: (t: string) => void; onOut: (key: string) => void }): ReactNode {
  const host = useRef<HTMLDivElement>(null), tell = useRef({ onTitle, onWords, onOut }); tell.current = { onTitle, onWords, onOut }
  useEffect(() => {
    const el = host.current!, root = el.shadowRoot ?? el.attachShadow({ mode: 'open' })
    root.innerHTML = `<style>${page.style}${LIVE}</style><main class="paper">${page.body}</main>`
    const title = root.querySelector<HTMLElement>('h1')!, had = title.textContent ?? ''
    let own = root.querySelector<HTMLElement>('.own')
    if (!own) { own = document.createElement('div'); own.className = 'own'; root.querySelector('.top')!.after(own) }
    own.dataset.empty = 'Write a few words of your own here, if you like'
    for (const [x, name] of [[title, 'Title'], [own, 'Your own words']] as const) { x.contentEditable = 'plaintext-only'; x.setAttribute('role', 'textbox'); x.setAttribute('aria-label', name); x.spellcheck = false }
    title.onkeydown = (e) => { if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); title.blur() } }
    own.onkeydown = (e) => { if (e.key === 'Escape') { e.stopPropagation(); own.blur() } }
    title.onblur = () => { const t = (title.textContent ?? '').trim(); if (t !== had) tell.current.onTitle(t) }
    // What was written is kept as it was written, not as it was drawn.
    own.onfocus = () => { if (own.innerText.trim() !== words) own.innerText = words }
    own.onblur = () => { const t = own.innerText.trim(); if (t !== words) tell.current.onWords(t); else if (!t) own.textContent = '' }
    for (const x of root.querySelectorAll<HTMLElement>('[data-key]')) { x.title = 'Leave it out'; x.onclick = () => tell.current.onOut(x.dataset.key!) }
  }, [page, words])
  return <div className={`look-sheet ${busy ? 'busy' : ''}`}><div ref={host} className="look-paper" /></div>
}

/** What happened in some days, from everything the app has, as a paper to keep or to hand on. */
export function LookBack(): ReactNode {
  const [span, setSpan] = useState<Span>('week'), [own, setOwn] = useState(() => daysOf('week')), [off, setOff] = useState<LookKind[]>(['models']), [without, setWithout] = useState<string[]>([])
  const [title, setTitle] = useState(''), [words, setWords] = useState(''), [page, setPage] = useState<LookPage | null>(null), [busy, setBusy] = useState(false), [saves, setSaves] = useState(false), [fault, setFault] = useState(''), connected = useApp((s) => s.connected), accent = useApp((s) => s.settings?.theme.accent)
  const days = span === 'own' ? own : daysOf(span), right = !!days.from && !!days.to && days.from <= days.to
  const wish = useMemo((): LookWish => ({ ...days, kinds: LOOK_KINDS.filter((k) => !off.includes(k)), ...(title ? { title } : {}), ...(words ? { words } : {}), ...(without.length ? { without } : {}) }), [days.from, days.to, off, title, words, without])
  useEffect(() => {
    if (!connected || !right) return
    let on = true
    setBusy(true)
    client.ask('lookback.page', wish).then((p) => { if (on) { setPage(p); setFault('') } }, (e: unknown) => { if (on) setFault(wrong(e)) }).finally(() => { if (on) setBusy(false) })
    return () => { on = false }
  }, [wish, connected, right, accent])
  const other = (s: Span): void => { if (s === 'own') setOwn(days); setSpan(s); setWithout([]) }
  const save = (as: 'pdf' | 'docx'): void => { setSaves(true); void attempt(async () => { if (await saveAs(await client.ask('lookback.paper', { ...wish, as }))) notify('Saved.') }).finally(() => setSaves(false)) }
  const has = page?.has ?? [], some = has.length > 0
  return (
    <Page title="What you did" lead="Counted from your chats, projects, calendar and notes. No AI writes or guesses any of it.">
      <div className="look-days"><Choice name="Which days" value={span} options={SPANS} onChange={other} />
        {span === 'own' && <div className="look-own"><input className="field" type="date" aria-label="The first day" value={own.from} max={own.to} onChange={(e) => { setOwn({ ...own, from: e.target.value }); setWithout([]) }} /><span>to</span><input className="field" type="date" aria-label="The last day" value={own.to} min={own.from} onChange={(e) => { setOwn({ ...own, to: e.target.value }); setWithout([]) }} /></div>}
      </div>
      {fault ? <p className="soft">{fault}</p> : page && !some ? <p className="soft">Nothing was written down in these days.</p> : page && <>
        <div className="look-kinds"><Tiles name="What stands in it" kind="switch" wide={66} rest="Press one to leave it out or take it in." all={has.map(({ kind, n }) => { const k = KIND[kind], on = !off.includes(kind); return { id: kind, name: k.name, icon: k.icon, on, say: `${n.toLocaleString('en-US')} ${n === 1 ? k.one : k.more}`, act: () => setOff(on ? [...off, kind] : off.filter((x) => x !== kind)) } })} /></div>
        <div className="look-acts"><Button look="main" disabled={saves || busy} onClick={() => save('pdf')}>{saves ? 'Making it' : 'Save as PDF'}</Button><Button disabled={saves || busy} onClick={() => save('docx')}>Save for Word</Button>
          <div className="soft said">{without.length ? <><span>{without.length === 1 ? 'One line is' : `${without.length} lines are`} left out.</span><button type="button" className="link" onClick={() => setWithout([])}>Put {without.length === 1 ? 'it' : 'them'} back</button></> : 'Press a line on the paper to leave it out.'}</div></div>
        <Sheet page={page} words={words} busy={busy} onTitle={setTitle} onWords={setWords} onOut={(k) => setWithout((all) => [...all, k])} />
      </>}
    </Page>
  )
}
