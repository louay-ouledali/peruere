import { openRehearsal } from '../work/Rehearse.tsx'
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { GROUNDS, mixTheme, type Api, type Hit, type Named, type Theme, THEMES } from '@app/shared'
import { client } from '../lib/client.ts'
import { best, closeFind, useFind, type Goal } from '../lib/find.ts'
import { when } from '../lib/format.ts'
import { loadDraw, turn } from '../lib/draw.ts'
import { useKeyList } from '../lib/keys.ts'
import { startProject, useStarts } from '../lib/start.ts'
import { PAGES, seek, SETTINGS } from '../lib/seek.ts'
import { hasSide, openFile, openSide } from '../lib/side.ts'
import { useTold } from '../lib/tell.ts'
import { attempt, go, newChat, openSession, saveSettings, showPanel, useApp, useParts, withBot } from '../lib/store.ts'
import { listOf } from '../lib/groups.ts'
import { KIND, openHit } from '../work/Finds.tsx'
import { writeWords } from '../lib/words.ts'
import { NAMES } from '../screens/Topics.tsx'
import { openKept, useCollections, useKept } from '../work/index.ts'
import './find.css'

/** Pages that are no part of the settings: they stand in the menu, or on one of its pages. */
const PLACES: ReadonlySet<string> = new Set(['store', 'ready', 'loras', 'voices', 'models', 'connections', 'services', 'web', 'schedules', 'bots'])

/** What a question over everything looks through, so nobody has to guess. */
function holdsWords(k: Api['mine.kinds']['out']): string {
  const some = ([[k.chats, (n) => `${n} ${n === 1 ? 'chat' : 'chats'}`], [k.notes, (n) => `${n} ${n === 1 ? 'note' : 'notes'}`], [k.files, (n) => `${n} ${n === 1 ? 'file' : 'files'}`], [k.memory, (n) => `${n} ${n === 1 ? 'memory' : 'memories'}`], [k.followed, (n) => `${n} ${n === 1 ? 'followed thing' : 'followed things'}`]] as [number, (n: number) => string][]).filter(([n]) => n > 0).map(([n, say]) => say(n))
  return some.length || k.services.length ? `Looks through ${listOf([...some, ...k.services])}` : 'There is nothing to look through yet'
}
/** One field for everything: a chat, a setting, a theme, something to do. Ctrl K opens it, and so does typing in the menu. What nothing is called can be asked. */
export const Find = (): ReactNode => { const words = useFind((s) => s.words); return words === null ? null : <Open first={words} /> }

function Open({ first }: { first: string }): ReactNode {
  const { sessions, bots, open, panel, services } = useParts('sessions', 'bots', 'open', 'panel', 'services'), loaded = useApp((s) => s.engine.state === 'ready'), kept = (useKept() ?? []), collections = (useCollections() ?? [])
  const [words, setWords] = useState(first), [at, setAt] = useState(0), [inside, setInside] = useState<Hit[]>([]), [holds, setHolds] = useState(''), [files, setFiles] = useState<Named[]>([]), box = useRef<HTMLDialogElement>(null), list = useRef<HTMLUListElement>(null), before = useRef(document.activeElement as HTMLElement | null)
  useEffect(() => { box.current?.showModal(); const was = before.current; return () => { if (was?.isConnected) was.focus({ preventScroll: true }) } }, [])
  const typed = words.trim()
  useEffect(() => { void client.ask('mine.kinds').then((k) => setHolds(holdsWords(k)), () => {}) }, [])
  // The words inside of the chats are looked through by the service. An answer that comes after the next letter is dropped.
  useEffect(() => {
    if (typed.length < 3) { setInside([]); return }
    let here = true
    const t = setTimeout(() => void client.ask('mine.find', { words: typed, most: 12 }).then((all) => { if (here) setInside(all) }, () => {}), 140)
    return () => { here = false; clearTimeout(t) }
  }, [typed])
  const folder = sessions.find((s) => s.id === open)?.folder ? open : null
  useEffect(() => {
    if (typed.length < 2 || !folder || !hasSide()) { setFiles([]); return }
    let here = true
    const t = setTimeout(() => void client.ask('project.names', { sessionId: folder, words: typed }).then((all) => { if (here) setFiles(all.filter((x) => x.kind !== 'folder').slice(0, 5)) }, () => {}), 90)
    return () => { here = false; clearTimeout(t) }
  }, [typed, folder])
  const starts = useStarts(folder ? sessions.find((s) => s.id === folder) : undefined)
  const kinds = useMemo((): Goal[][] => {
    const looks = useApp.getState().settings?.looks ?? [], theme = (t: Theme): Promise<void> => saveSettings({ theme: t }), chat = (s: (typeof sessions)[number], note?: string): Goal => ({ id: s.id, name: s.title, /* The day is put into words only for the few that are shown: a thousand of them take longer than the eye waits. */ get note() { return note ?? `Chat, ${when(s.updatedAt).toLowerCase()}` }, also: s.labels?.join(' '), run: () => openSession(s.id) })
    return [
      [
        { id: 'chat', name: 'New chat', note: 'Ctrl N', also: 'begin start talk write', run: () => newChat() }, { id: 'work', name: 'New work', note: 'With files, pages and programs', also: 'begin start code folder project computer', run: () => newChat({ kind: 'work' }) },
        ...starts.map((w): Goal => ({ id: `start ${w.command}`, name: `Start: ${w.command}`, note: 'This project', also: 'run project open server begin', run: () => startProject(folder!, w) })),
        ...(folder ? [{ id: 'faults', name: 'Look for faults in the changes', note: 'This project', also: 'review check bugs errors code diff', run: () => client.ask('review.start', { sessionId: folder }) }] : []),
        ...(folder ? [{ id: 'past', name: 'History of the project', note: 'This project', also: 'commits git log saved versions blame revert push pull send fetch github', run: () => openSide('past') }, { id: 'todos', name: 'Open notes in the code', note: 'This project', also: 'todo fixme hack later comments', run: () => openSide('todos') }] : []),
        ...(hasSide() ? [{ id: 'picture', name: 'Make a picture', note: 'A model on this computer draws it', also: 'draw image paint generate photo illustration', run: () => { newChat(); turn('new'); return loadDraw() } }, { id: 'rehearse', name: 'Rehearse a talk', note: 'Say it out loud once', also: 'practise presentation slides speech speak', run: () => openRehearsal() }] : []),
        { id: 'research', name: 'New research', note: 'A report from many pages', also: 'deep web begin start', run: () => newChat({ research: 'normal' }) }, { id: 'panel', name: panel ? 'Hide the chats' : 'Show the chats', note: 'The list at the left', also: 'sidebar panel list', run: () => showPanel(!panel) },
        ...(loaded ? [{ id: 'unload', name: 'Free the RAM now', note: 'Unloads the model', also: 'unload stop engine memory', run: () => client.ask('engine.stop') }] : []), { id: 'came', name: 'What came', note: 'The bell', also: 'notifications news messages quiet do not disturb mute silence', run: () => useTold.setState({ open: true }) }, { id: 'keys', name: 'All keys', note: 'F1', also: 'shortcuts keyboard hotkeys help', run: () => useKeyList.setState({ open: true }) }, { id: 'mix', name: 'Mix a new theme', note: 'A look nobody chose', also: 'random surprise colour design', run: async () => theme({ ...useApp.getState().settings!.theme, ...mixTheme() }) },
      ],
      sessions.filter((s) => s.id !== open).map((s) => chat(s)),
      [...bots.slice(1).filter((b) => b.on).map((b): Goal => ({ id: b.id, name: `Talk to ${b.name}`, note: 'Bot', also: 'bot chat', run: () => withBot(b) })), ...collections.map((c): Goal => ({ id: c.id, name: `New chat in ${c.name}`, note: 'Collection', also: 'collection', run: async () => { const s = await client.ask('collections.begin', { id: c.id }); await openSession(s.id) } })), ...kept.map((k): Goal => ({ id: k.id, name: k.name, note: 'Program you keep', also: 'program app', run: () => openKept(k.id) }))],
      [...Object.entries(NAMES).map(([id, name]): Goal => ({ id: `page ${id}`, name, note: PLACES.has(id) ? 'Page' : 'Settings', also: PAGES[id as keyof typeof PAGES], run: () => go(id as never) })), ...services.map((x): Goal => ({ id: `service ${x.id}`, name: x.name, note: x.state === 'off' ? 'Connector, not connected' : 'Connector', also: `connect ${x.what}`, run: () => go('services', `service/${x.id}`) })), ...SETTINGS.map(([page, name, also]): Goal => ({ id: `${page} ${name}`, name, note: PLACES.has(page) ? NAMES[page]! : `Settings, ${NAMES[page]}`, also, run: () => { go(page); setTimeout(() => seek(name), 60) } }))],
      [...looks.map(({ name, ...look }): Goal => ({ id: `look ${name}`, name, note: 'Your look', also: 'theme look design own mine', run: () => theme({ ...useApp.getState().settings!.theme, ...look }) })), ...THEMES.map((t): Goal => ({ id: `theme ${t.name}`, name: t.name, note: GROUNDS[t.ground].light ? 'Light theme' : 'Dark theme', also: `theme look design ${GROUNDS[t.ground].light ? 'light bright white day' : 'dark black night'}`, run: () => theme({ ...useApp.getState().settings!.theme, accent: t.accent, ground: t.ground, wall: { art: t.art, clear: 2 } }) }))],
    ]
  }, [sessions, bots, kept, collections, loaded, panel, open, starts, services])
  const goals = useMemo((): Goal[] => {
    if (!typed) return [...kinds[1]!.slice(0, 6), ...kinds[0]!.slice(0, 2)]
    const found = best(typed, kinds), had = new Set(found.map((g) => g.id)), more = inside.filter((x) => x.go.to !== 'chat' || (!had.has(x.go.id!) && x.go.id !== open)).map((x): Goal => ({ id: `mine ${x.kind} ${x.go.id ?? x.n}`, name: x.title, note: `${KIND[x.kind]}, ${x.piece}`, run: () => openHit(x) })).slice(0, 6)
    const names = folder ? files.map((x): Goal => { const p = x.in ?? x.name; return { id: `file ${x.kind} ${x.name} ${p}`, name: x.kind === 'name' ? x.name : p.split('/').at(-1)!, note: x.kind === 'name' ? `In ${p}` : p.includes('/') ? p : 'File', run: () => openFile(folder, x.kind === 'name' ? { path: p, find: x.name } : { path: p }) } }) : []
    return [...found, ...names, ...more, { id: 'mine', name: `Ask everything you have: ${typed}`, note: holds, run: () => { newChat(); writeWords('new', `Look through my own things: ${typed}`); setTimeout(() => document.querySelector<HTMLElement>('.composer textarea')?.focus(), 60) } }, { id: 'ask', name: `Ask: ${typed}`, note: 'New chat', run: () => { newChat(); writeWords('new', typed); setTimeout(() => document.querySelector<HTMLElement>('.composer textarea')?.focus(), 60) } }]
  }, [typed, kinds, inside, files, folder, sessions, holds])
  const now = Math.min(at, goals.length - 1)
  useEffect(() => { list.current?.children[now]?.scrollIntoView({ block: 'nearest' }) }, [now])
  const run = (g: Goal | undefined): void => { if (!g) return; before.current = null; closeFind(); useApp.setState({ menu: false }); void attempt(async () => { await g.run() }) }
  const key = (e: KeyboardEvent): void => {
    const by = e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey) ? 1 : e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 0
    if (by) { e.preventDefault(); setAt((now + by + goals.length) % goals.length) } else if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); run(goals[now]) } else if (e.key.toLowerCase() === 'k' && e.ctrlKey) { e.preventDefault(); closeFind() }
    e.stopPropagation()
  }
  return (
    <dialog ref={box} className="find" aria-label="Find anything" onCancel={(e) => { e.preventDefault(); closeFind() }} onClick={(e) => { if (e.target === e.currentTarget) closeFind() }} onKeyDown={key}>
      <input type="text" autoFocus maxLength={200} spellCheck={false} placeholder="Find a chat, a setting or a theme, or ask something" aria-label="Find anything" role="combobox" aria-expanded aria-controls="find-list" aria-activedescendant={`find-${now}`} value={words} onChange={(e) => { setWords(e.target.value); setAt(0) }} />
      <ul id="find-list" ref={list} role="listbox" aria-label="Found">{goals.map((g, i) => <li key={g.id} id={`find-${i}`} role="option" aria-selected={i === now} onMouseMove={() => { if (i !== now) setAt(i) }} onClick={() => run(g)}><b>{g.name}</b><span>{g.note}</span></li>)}</ul>
    </dialog>
  )
}
