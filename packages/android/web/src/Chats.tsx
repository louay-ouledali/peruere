import { useEffect, useState, type ReactNode } from 'react'
import { labelsOf, marked, type Session } from '@app/shared'
import { client } from '@desk/lib/client.ts'
import { byDay, groupsOf } from '@desk/lib/days.ts'
import { when } from '@desk/lib/format.ts'
import { KIND, recentFolders } from '@desk/lib/kinds.ts'
import { folderName } from '@desk/lib/project.ts'
import { mateOf } from '@desk/lib/news.ts'
import { attempt, go as goTo, useApp, useParts } from '@desk/lib/store.ts'
import { Button } from '@desk/ui/basics.tsx'
import { freshOf, useTold } from '@desk/lib/tell.ts'
import { Icon, IconButton } from '@desk/ui/Icons.tsx'
import { Crew } from './Crew.tsx'
import { pickFolder } from './Folders.tsx'
import { add, newChat, openChat, save, usePocket, write } from './link.ts'
import { Marks } from './Marks.tsx'
import { isNew, native } from './native.ts'
import { nav } from './nav.ts'
import { Head, Item, Sheet } from './ui.tsx'

/** Says in plain words why there is no line. */
export function Away(): ReactNode {
  const connected = useApp((s) => s.connected), line = usePocket((s) => s.line)
  if (connected) return null
  if (line === 'foreign') return <section className="away"><p>Another computer answers at this address, so this phone keeps quiet. If your computer got a new address, scan its code again.</p><Rescan /></section>
  return <section className="away" role="status"><p>Your computer doesn’t answer. What you write waits here and goes when it is back.</p><Rescan quiet /></section>
}
export function Rescan({ quiet }: { quiet?: boolean }): ReactNode {
  const [help, setHelp] = useState(false)
  const scan = (): void => void attempt(async () => { await native.ask('scan'); setHelp(false) })
  if (!quiet) return <Button small onClick={scan}>Scan the code</Button>
  return <><button type="button" className="link" onClick={() => setHelp(true)}>What can I do?</button>
    <Sheet open={help} title="No answer from your computer" onClose={() => setHelp(false)}>
      <ul className="plain"><li>Is it on, with the app open?</li><li>Is this phone in the same Wi-Fi?</li><li>Does Android let this app reach nearby devices? You can see it in the settings of this app.</li><li>Did its address change, after a new router for example? Then turn “Let phones in” off and on there, choose Pair a phone, and scan the code here. Nothing on this phone gets lost.</li></ul>
      <div className="stack"><Button look="main" onClick={scan}>Scan the code</Button><Button onClick={() => void native.ask('system', { page: 'app' })}>Settings of this app</Button></div>
    </Sheet></>
}

function Offers(): ReactNode {
  const offers = usePocket((s) => s.offers), connected = useApp((s) => s.connected), [busy, setBusy] = useState('')
  if (!offers.length || !connected) return null
  return <section className="offers"><h2>From your computer</h2>{offers.map(({ file: f }) => <div key={f.id}><b>{f.name}</b><Button small disabled={!!busy} onClick={() => { setBusy(f.id); void attempt(async () => { await save(f); await client.ask('pocket.took', { id: f.id }) }).finally(() => setBusy('')) }}>{busy === f.id ? 'Loading' : 'Save'}</Button><Button small look="quiet" onClick={() => void attempt(() => client.ask('pocket.took', { id: f.id }))}>No</Button></div>)}</section>
}

/** What the computer found, by chat, with the place in the words. Without the computer only the titles are here to look at. */
function useFound(words: string, sessions: Session[], connected: boolean): Map<string, string> | null {
  const [found, setFound] = useState<Map<string, string> | null>(null)
  useEffect(() => {
    if (!words) { setFound(null); return }
    if (!connected) { const w = words.toLowerCase().split(/\s+/); setFound(new Map(sessions.filter((s) => w.every((x) => s.title.toLowerCase().includes(x))).map((s) => [s.id, '']))); return }
    let here = true
    const t = setTimeout(() => void client.ask('sessions.search', { text: words }).then((all) => { if (here) setFound(new Map(all.map((x) => [x.id, x.piece]))) }, () => {}), 200)
    return () => { here = false; clearTimeout(t) }
  }, [words, connected, sessions.length])
  return found
}

export function Chats(): ReactNode {
  const { sessions, connected, ready, bots, schedules } = useParts('sessions', 'connected', 'ready', 'bots', 'schedules'), { unsent } = usePocket()
  const [fresh, setFresh] = useState(false), [text, setText] = useState<string | null>(null), [held, setHeld] = useState<string | null>(null), [away, setAway] = useState(false), archived = marked(sessions, { archived: true }), one = sessions.find((s) => s.id === held)
  // Chats are only narrowed by a label while somebody searches.
  const [label, setLabel] = useState<string | null>(null), labels = text === null ? [] : labelsOf(sessions), only = label && labels.includes(label) ? label : null
  const found = useFound(text?.trim() ?? '', sessions, connected), shown = found ? byDay(sessions.filter((s) => found.has(s.id) && (!only || s.labels?.includes(only)))) : groupsOf(sessions.filter((s) => !mateOf(s, bots, schedules)), null, Infinity, only ?? undefined)
  useEffect(() => (text === null ? undefined : nav.sheet(() => setText(null))), [text === null])
  const mine = [...new Set(unsent.map((m) => m.sessionId).filter(isNew))]
  const note = (s: Session): string => (unsent.some((m) => m.sessionId === s.id) ? 'Has a message that waits' : s.state === 'needs-you' ? 'Needs your answer' : s.waits ? 'Waits its turn' : s.state === 'answering' ? 'Answering' : [s.folder ? folderName(s.folder) : '', when(s.updatedAt)].filter(Boolean).join(', '))
  const row = (s: Session): ReactNode => <Item key={s.id} icon={s.schedule ? 'clock' : KIND[s.kind].icon} title={s.title} text={<span className={s.state === 'needs-you' ? 'failed' : ''}>{found?.get(s.id) || note(s)}</span>} onClick={() => void attempt(() => openChat(s.id))} onHold={() => setHeld(s.id)} side={s.pinned ? <span className="tack" role="img" aria-label="Pinned"><Icon name="tack" /></span> : undefined} />
  return (
    <div className="screen">
      <Head title="Chats"><Bell /><IconButton icon="search" tip={text === null ? 'Search' : 'Close the search'} aria-pressed={text !== null} onClick={() => setText(text === null ? '' : null)} /><IconButton icon="write" tip="New chat" onClick={() => setFresh(true)} /></Head>
      {text !== null && <div className="look-for"><input className="field" autoFocus maxLength={200} spellCheck={false} placeholder={connected ? 'Search in all chats' : 'Search in the titles'} aria-label="Search in all chats" value={text} onChange={(e) => setText(e.target.value)} /></div>}
      {labels.length > 0 && <div className="by-label" role="group" aria-label="Labels">{labels.map((l) => <Button key={l} small look={only === l ? 'main' : 'quiet'} aria-pressed={only === l} onClick={() => setLabel(only === l ? null : l)}>{l}</Button>)}</div>}
      <div className="scroll">
        {text === null && <><Away /><Offers /><Crew row={row} /></>}
        <nav className="list" aria-label="Chats">
          {!found && mine.map((id) => <Item key={id} title={unsent.find((m) => m.sessionId === id)!.text.slice(0, 60) || 'New chat'} text="Waits for your computer" onClick={() => void openChat(id)} />)}
          {shown.map((g) => <section key={g.day} aria-label={g.day}>{g.day !== 'Pinned' && <h2 className="day">{g.day}</h2>}{g.all.map(row)}</section>)}
          {!found && !only && archived.length > 0 && <section aria-label="Archived"><button type="button" className="link away-line" aria-expanded={away} onClick={() => setAway(!away)}>{archived.length} archived</button>{away && archived.map(row)}</section>}
        </nav>
        {(found || only) && !shown.length && <p className="soft empty">Nothing found.</p>}
        {/* A computer that answers has not said which chats there are until everything is read. */}
        {!sessions.length && !mine.length && (ready || !connected) && <p className="soft empty">{connected ? 'No chats yet. Begin one at the top right.' : 'Your chats appear here when the computer answers.'}</p>}
      </div>
      <Fresh open={fresh} onClose={() => setFresh(false)} />
      <Sheet open={!!one} title={one?.title ?? ''} onClose={() => setHeld(null)}>{one && <Marks session={one} onDone={() => setHeld(null)} />}</Sheet>
    </div>
  )
}

/** How much is new, and a moon while it is quiet. */
function Bell(): ReactNode {
  const items = useTold((s) => s.items), until = useTold((s) => s.quiet.until), connected = useApp((s) => s.connected), count = freshOf(items).length, still = !!until && Date.parse(until) > Date.now()
  if (!connected) return null
  return <span className="bell"><IconButton icon={still ? 'moon' : 'bell'} tip={count ? `${count} new` : 'What came'} onClick={() => nav.go({ kind: 'news' })}>{count > 0 && <b>{count > 99 ? '99' : count}</b>}</IconButton></span>
}

/** Chat or work. For work the next step is the folder, which it can also do without. */
function Fresh({ open, onClose }: { open: boolean; onClose: () => void }): ReactNode {
  const { connected, sessions } = useParts('connected', 'sessions'), [work, setWork] = useState(false)
  useEffect(() => { if (open) setWork(false) }, [open])
  const go = (what: () => Promise<unknown>): void => { onClose(); void attempt(what) }
  const start = async (folder?: string): Promise<void> => openChat((await client.ask('sessions.create', { kind: 'work', ...(folder ? { folder } : {}) })).id)
  return (
    <Sheet open={open} title={work ? 'Where should it work?' : 'Start something new'} onClose={() => (work ? setWork(false) : onClose())}>
      {!work ? <>
        <Item icon={KIND.chat.icon} title={KIND.chat.name} text={KIND.chat.text} onClick={() => go(newChat)} />
        <Item icon={KIND.work.icon} title={KIND.work.name} text={KIND.work.text.replace('this computer', 'your computer')} disabled={!connected} onClick={() => setWork(true)} />
        <Item icon="bot" title="Bot" text="Somebody who follows your work and writes to you" disabled={!connected} onClick={() => { onClose(); goTo('bots', 'add') }} />
      </> : <>
        <p className="soft">Your phone asks for your finger.</p>
        {recentFolders(sessions).map((f) => <Item key={f} title={folderName(f)} text={f} onClick={() => go(() => start(f))} />)}
        <Item title={recentFolders(sessions).length ? 'Another folder' : 'Choose a folder'} text="For files, commands, pages and programs" onClick={() => go(async () => { const folder = await pickFolder(); if (folder) await start(folder) })} />
        <Item title="Without a folder" text="Only web pages and programs" onClick={() => go(() => start())} />
      </>}
    </Sheet>
  )
}

/** Files or words from another app. */
export function SharedIn(): ReactNode {
  const shared = usePocket((s) => s.shared), sessions = useApp((s) => s.sessions)
  const close = (): void => usePocket.setState({ shared: null })
  const into = (id: Promise<string>): void => { const s = shared!; close(); void attempt(async () => { const to = await id; if (usePocket.getState().hello?.paired) { if (s.text) { const was = usePocket.getState().words[to]; write(to, [was, s.text].filter(Boolean).join('\n')) } await add(to, s.files ?? []) } }) }
  const what = [shared?.files?.length ? (shared.files.length === 1 ? shared.files[0]!.name : `${shared.files.length} files`) : '', shared?.text ? 'some words' : ''].filter(Boolean).join(' and ')
  return (
    <Sheet open={!!shared} title="Where should it go?" onClose={close}>
      {shared?.problem && <p className="failed">{shared.problem}</p>}
      {what && <><p className="soft">{what}</p><Item title="A new chat" onClick={() => into(newChat())} />{sessions.slice(0, 8).map((s) => <Item key={s.id} title={s.title} text={when(s.updatedAt)} onClick={() => into(openChat(s.id).then(() => s.id))} />)}</>}
    </Sheet>
  )
}
