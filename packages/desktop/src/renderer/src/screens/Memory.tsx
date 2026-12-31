import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { Fact } from '@app/shared'
import { client } from '../lib/client.ts'
import { KEEPS, SEARCH_FROM, day, differs, fateOf, foldersOf, search, sorted, tooLong, withGone } from '../lib/memory.ts'
import { folderName } from '../lib/project.ts'
import { attempt, into, newChat, saveSettings, useApp, useParts, ways } from '../lib/store.ts'
import { Button, Page, Row, Sure, Switch } from '../ui/basics.tsx'
import { Icon } from '../ui/Icons.tsx'
import { Link } from '../ui/Other.tsx'
import { Skills } from '../ui/Project.tsx'
import { Notes } from '../ui/Scenes.tsx'
import { Drawn, Ways } from '../ui/Shown.tsx'
import { hasSide } from '../lib/side.ts'
import { writeWords } from '../lib/words.ts'
import { DidPage, LookBack } from '../work/index.ts'

/** So many sentences are shown at first. */
const MANY = 12

/** What the AI keeps across all chats, to read, change and forget. */
export function MemoryPage(): ReactNode { const deep = useApp((s) => s.deep); return deep === 'report' ? <LookBack /> : deep === 'did' ? <DidPage /> : <Known /> }
function Known(): ReactNode {
  const { facts, settings, sessions } = useParts('facts', 'settings', 'sessions')
  const [gone, setGone] = useState<Fact[]>([]), [text, setText] = useState(''), [adds, setAdds] = useState(false), [sure, setSure] = useState(false)
  const [open, setOpen] = useState<number | null>(null), [shown, setShown] = useState<string[]>([]), [all, setAll] = useState(false)
  if (!facts || !settings) return null
  const how = KEEPS.find((k) => k.value === settings.remembers)!, off = settings.remembers === 'off'
  const { offered, about, projects } = sorted(search(withGone(facts, gone), text)), none = !facts.length && !gone.length, nothing = !offered.length && !about.length && !projects.length
  const forget = (f: Fact): Promise<unknown> => attempt(async () => { await client.ask('memory.forget', { ids: [f.id] }); setGone((all) => [...all, f]) })
  const list = (some: Fact[], more?: ReactNode): ReactNode => <ul className="known told">{some.map((f) => (gone.some((g) => g.id === f.id) ? <Forgotten key={f.id} f={f} onEnd={() => setGone((all) => all.filter((g) => g.id !== f.id))} /> : <Line key={f.id} f={f} here={!settings.remembersElsewhere && !f.away} open={open === f.id} onOpen={(o) => setOpen(o ? f.id : null)} onForget={() => forget(f)} />))}{more}</ul>
  // Many of them are a wall. The newest are enough to begin with, and the search finds the rest.
  const cut = !all && !text && about.length > MANY + 2 ? about.slice(0, MANY) : about
  return (
    <Page lead="What the AI keeps across all chats.">
      {(facts.length >= SEARCH_FROM || text) && <div className="known-find"><input className="field" type="search" value={text} placeholder="Search in the memory" aria-label="Search in the memory" onChange={(e) => setText(e.target.value)} /></div>}
      {offered.length > 0 && <section><h2 className="part">Waiting for your yes</h2><ul className="known">{offered.map((f) => <Offered key={f.id} f={f} old={facts.find((x) => x.id === f.insteadOf)} />)}</ul></section>}
      {about.length > 0 && <section><h2 className="part">About you</h2>{list(cut, cut.length < about.length && <li><button type="button" className="fact more" onClick={() => setAll(true)}>Show all {about.length}</button></li>)}</section>}
      {projects.length > 0 && <h2 className="part">About your projects</h2>}
      {projects.map((p) => <OfProject key={p.folder} p={p} open={!!text || shown.includes(p.folder)} onOpen={() => setShown((x) => (x.includes(p.folder) ? x.filter((y) => y !== p.folder) : [...x, p.folder]))}>{list(p.facts)}</OfProject>)}
      {none && off && <p className="known-none">There is nothing here, and the AI writes nothing down while this is off.</p>}
      {!none && nothing && <p className="known-none">Nothing here has these words.</p>}
      {adds ? <Add folders={foldersOf(sessions, facts)} onEnd={() => setAdds(false)} /> : none
        ? <Ways all={[!off && hasSide() && { icon: 'chat', title: 'Say it in a chat', text: '“Remember that I like short answers.”', go: () => { newChat(); writeWords('new', 'Remember that I like short answers.') } }, { icon: 'write', title: 'Write it down yourself', text: 'One short sentence that every chat should know.', go: () => setAdds(true) }]} />
        : <div className="known-add"><Button small onClick={() => setAdds(true)}>Add something yourself</Button></div>}
      <h2 className="part">Looking back</h2>
      <Ways all={[{ icon: 'book', title: 'What you did', text: 'Any week or month on one paper, to keep or to hand on as a PDF.', go: () => into('report') }, { icon: 'again', title: 'What the AI did', text: 'In all chats, with a way back for most of it.', go: () => into('did') }]} />
      <h2 className="part">How it keeps things</h2>
      <Row title="It writes things down" text={how.text} below={<Drawn name="It writes things down" value={settings.remembers} onChange={(remembers) => void saveSettings({ remembers })} all={KEEPS.map((k) => ({ value: k.value, label: k.label, draw: <Notes how={k.value} /> }))} />} />
      <Row title="Models elsewhere get all of it" text={settings.remembersElsewhere ? 'Everything here can go to a model that runs elsewhere, when you use one.' : 'Off, they only get what you told one of them.'}><Switch label="Models elsewhere get all of it" on={settings.remembersElsewhere} onChange={(remembersElsewhere) => void saveSettings({ remembersElsewhere })} /></Row>
      <Skills />
      {facts.length > 0 && <Row title="Forget everything" text={sure ? `${facts.length === 1 ? 'The only entry goes' : `All ${facts.length} entries go`} for good, also about your projects. What was said in the chats stays there.` : undefined}>
        <Sure label="Forget" onAsk={setSure} yes="Forget all of it" onYes={() => void attempt(async () => { await client.ask('memory.forget', { ids: facts.map((f) => f.id) }); setGone([]); setText('') })} />
      </Row>}
    </Page>
  )
}

function From({ f, here, project }: { f: Fact; here?: boolean; project?: boolean }): ReactNode {
  const title = useApp((s) => s.sessions.find((x) => x.id === f.from?.id)?.title)
  return <p className="known-from">{project && f.folder ? `For ${folderName(f.folder)}. ` : ''}{day(f.at)}{f.from && <>, from <Link to={f.from}>{title ?? f.from.title}</Link></>}{here && `. Stays on ${ways.door ? 'this' : 'your'} computer`}</p>
}

/** A sentence, and nothing else. Pressed, it opens where it stands and says where it is from and what can be done with it. */
function Line({ f, here, open, onOpen, onForget }: { f: Fact; here: boolean; open: boolean; onOpen: (open: boolean) => void; onForget: () => Promise<unknown> }): ReactNode {
  const [edits, setEdits] = useState(false), [busy, setBusy] = useState(false)
  if (edits) return <li className="whole"><Write start={f} onEnd={() => setEdits(false)} onSave={async ({ text, away }) => { if (text !== f.text || away !== f.away) await client.ask('memory.change', { id: f.id, ...(text === f.text ? {} : { text }), ...(away === f.away ? {} : { away }) }) }} /></li>
  return (
    <li className={open ? 'whole' : ''}>
      <button type="button" className="fact" dir="auto" aria-expanded={open} onClick={() => onOpen(!open)}><span>{f.text}</span></button>
      {open && <div className="known-under"><From f={f} here={here} /><span><Button small onClick={() => setEdits(true)}>Change</Button><Button small disabled={busy} onClick={() => { setBusy(true); void onForget().finally(() => setBusy(false)) }}>Forget</Button></span></div>}
    </li>
  )
}
/** The things about one project are one line until somebody wants to see them. */
function OfProject({ p, open, onOpen, children }: { p: { folder: string; name: string; facts: Fact[] }; open: boolean; onOpen: () => void; children: ReactNode }): ReactNode {
  return (
    <section className="known-project">
      <button type="button" aria-expanded={open} title={p.folder} onClick={onOpen}><b>{p.name}</b><small>{p.facts.length} {p.facts.length === 1 ? 'thing' : 'things'}</small><Icon name={open ? 'up' : 'down'} /></button>
      {open && <>{children}<p className="path known-path">{p.folder}</p></>}
    </section>
  )
}

/** For a few seconds there is a way back, and it comes back as it was. */
function Forgotten({ f, onEnd }: { f: Fact; onEnd: () => void }): ReactNode {
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (busy) return; const t = setTimeout(onEnd, 8_000); return () => clearTimeout(t) }, [busy])
  const back = async (): Promise<void> => { setBusy(true); await attempt(async () => { await client.ask('memory.back', { ids: [f.id] }); onEnd() }); setBusy(false) }
  return <li className="known-gone" role="status">Forgotten. <button type="button" className="link" disabled={busy} onClick={() => void back()}>Bring it back</button></li>
}

function Offered({ f, old }: { f: Fact; old: Fact | undefined }): ReactNode {
  return <li><p dir="auto">{f.text}</p>{old && <p className="known-old" dir="auto">Instead of: {old.text}</p>}<div className="known-under"><From f={f} project /><YesNo f={f} /></div></li>
}
/** The answer to something the AI would like to keep, here and in the chat. */
function YesNo({ f }: { f: Fact }): ReactNode {
  const [busy, setBusy] = useState(false), run = (what: () => Promise<unknown>): void => { setBusy(true); void attempt(what).finally(() => setBusy(false)) }
  return <span className="known-yes"><Button small look="main" disabled={busy} onClick={() => run(() => client.ask('memory.keep', { id: f.id }))}>Keep</Button><Button small disabled={busy} onClick={() => run(() => client.ask('memory.forget', { ids: [f.id] }))}>No</Button></span>
}

/** One sentence to write or change. Enter saves, Esc leaves. */
function Write({ start, onSave, onEnd, children }: { start?: Fact; onSave: (to: { text: string; away: boolean }) => Promise<unknown>; onEnd: () => void; children?: ReactNode }): ReactNode {
  const { settings } = useParts('settings'), [text, setText] = useState(start?.text ?? ''), [away, setAway] = useState(start?.away ?? false), [busy, setBusy] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  // The buttons below the field have to be in sight too.
  useEffect(() => { form.current?.scrollIntoView({ block: 'center' }) }, [])
  const long = tooLong(text), can = !!text.trim() && !long && !busy
  const save = (): void => { if (!can) return; setBusy(true); void attempt(async () => { await onSave({ text: text.trim(), away }); onEnd() }).finally(() => setBusy(false)) }
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onEnd() }
    if (e.key === 'Enter' && !e.nativeEvent.isComposing && (e.target as HTMLElement).matches('textarea')) { e.preventDefault(); save() }
  }
  return (
    <form ref={form} className="known-write" onSubmit={(e) => { e.preventDefault(); save() }} onKeyDown={key}>
      <textarea className="field" dir="auto" rows={2} autoFocus value={text} placeholder="One short sentence" aria-label="One short sentence" onFocus={(e) => e.currentTarget.setSelectionRange(text.length, text.length)} onChange={(e) => setText(e.target.value.replace(/\n/g, ' '))} />
      {long && <p className="failed" role="status">{long}</p>}
      {children}
      {start && !settings?.remembersElsewhere && <label className="tick"><input type="checkbox" checked={away} onChange={(e) => setAway(e.target.checked)} /><span>Models elsewhere may get this one</span></label>}
      <div className="ask-row"><Button small look="main" type="submit" disabled={!can}>Save</Button><Button small look="quiet" onClick={onEnd}>Leave it</Button></div>
    </form>
  )
}
function Add({ folders, onEnd }: { folders: string[]; onEnd: () => void }): ReactNode {
  const [folder, setFolder] = useState('')
  return (
    <div className="known-add"><Write onEnd={onEnd} onSave={({ text }) => client.ask('memory.add', { text, folder: folder || null })}>
      {folders.length > 0 && <label className="known-where">It is <select className="field" value={folder} onChange={(e) => setFolder(e.target.value)}><option value="">about you, for all chats</option>{folders.map((f) => <option key={f} value={f}>about {folderName(f)}, {f}</option>)}</select></label>}
    </Write></div>
  )
}

/** Below the line where the AI wrote something down: what became of it, and what can be done. */
export function Kept({ id, said }: { id: number; said?: string }): ReactNode {
  const { facts } = useParts('facts'), f = fateOf(id, facts), [busy, setBusy] = useState(false)
  if (!f) return null
  if (f === 'gone') return <p className="known-fate">No longer in the memory.</p>
  const old = facts?.find((x) => x.id === f.insteadOf)
  return (
    <div className="known-fate">
      {said !== undefined && differs(said, f.text) && <p dir="auto">It now says: {f.text}</p>}
      {old && <p dir="auto">Instead of: {old.text}</p>}
      {f.state === 'offered' ? <YesNo f={f} /> : <button type="button" className="link" disabled={busy} onClick={() => { setBusy(true); void attempt(() => client.ask('memory.forget', { ids: [f.id] })).finally(() => setBusy(false)) }}>Forget it</button>}
    </div>
  )
}
