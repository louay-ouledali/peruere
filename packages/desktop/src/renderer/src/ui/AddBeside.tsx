import { useEffect, useRef, useState, type ReactNode } from 'react'
import { client } from '../lib/client.ts'
import { showNote, useNotes } from '../lib/notes.ts'
import { addBeside } from '../lib/shelf.ts'
import { openSheet, openSide, showAdds } from '../lib/side.ts'
import { attempt, useApp } from '../lib/store.ts'
import { PickNote } from './MyNotes.tsx'
import { bring } from './Things.tsx'
import { Picks } from './Picks.tsx'
import type { Tiled } from './Tiles.tsx'

/** Everything that can stand beside the chat, as signs. The browser, the terminal and a file that is read take the whole side, all the rest joins what is there. */
export function AddBeside({ alone }: { /** Words above it say already what can be dropped here. */ alone?: boolean }): ReactNode {
  const session = useApp((s) => s.sessions.find((x) => x.id === s.open)), chat = session?.id ?? null, picker = useRef<HTMLInputElement>(null), [notes, setNotes] = useState(false), folder = !!session?.folder, none = useNotes((s) => s.all?.length === 0)
  useEffect(() => { void client.ask('notes.list').then((all) => useNotes.setState({ all }), () => {}) }, [])
  const add = (run: () => void) => (): void => { showAdds(false); run() }
  const parts: Tiled[] = [
    { id: 'note', name: 'Note', icon: 'write', say: 'Write something down, or take one of your notes.', on: notes, act: () => (none ? add(() => showNote('new', true))() : setNotes(!notes)) },
    { id: 'draw', name: 'Drawing', icon: 'palette', say: 'A sheet to draw on. The AI can look at it.', act: add(() => openSheet(null)) },
    { id: 'file', name: 'File', icon: 'clip', say: 'A picture or a file to keep in view. You can also drop it here.', act: () => picker.current?.click() },
  ]
  const wholes: Tiled[] = [
    { id: 'browser', name: 'Browser', icon: 'globe', say: 'Web pages, with tabs. It takes the whole side.', act: add(() => openSide('browser')) },
    { id: 'terminal', name: 'Terminal', icon: 'terminal', say: 'Commands of your own. It takes the whole side.', act: add(() => openSide('terminal')) },
    ...(folder ? [
      { id: 'project', name: 'Files', icon: 'folder' as const, say: 'Read and change the files of this project.', act: add(() => openSide('project')) },
      { id: 'past', name: 'History', icon: 'clock' as const, say: 'What was saved in this project, and sending it on.', act: add(() => openSide('past')) },
      { id: 'plan', name: 'Plan', icon: 'plan' as const, say: 'The plan files of this project.', act: add(() => openSide('plan')) },
      { id: 'todos', name: 'Left to do', icon: 'list' as const, say: 'Open remarks in the code.', act: add(() => openSide('todos')) },
    ] : []),
  ]
  return (
    <div className="add-beside">
      <input ref={picker} type="file" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) { showAdds(false); void attempt(() => bring({ files, is: null }, 'side')) } }} />
      <Picks name="Put beside the chat" kind="do" all={[...parts, ...wholes]} />
      {notes && <PickNote onPick={(id) => { setNotes(false); showAdds(false); if (id) addBeside(chat, { kind: 'note', id }); else showNote('new', true) }} />}
    </div>
  )
}
