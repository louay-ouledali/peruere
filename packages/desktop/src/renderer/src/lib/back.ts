import type { ChatFile, Message, Session } from '@app/shared'
import { client } from './client.ts'
import { putBack, takeOut } from './files.ts'
import { attempt, notify, useApp, ways } from './store.ts'

/** Files that answers after this place changed and nobody has undone yet. For a message of the user its own answer counts, for an answer only what follows. */
export function changedAfter(session: Session, m: Message): string[] {
  const list = useApp.getState().messages[session.id] ?? [], at = list.findIndex((x) => x.id === m.id)
  if (at < 0) return []
  return [...new Set(list.slice(m.role === 'user' ? at : at + 1).flatMap((x) => (x.undone ? [] : x.changes?.map((c) => c.path) ?? [])))]
}
/** Names for a sentence: two of them, and how many more there are. */
export const someOf = (names: string[]): string => { const last = names.map((n) => n.split('/').at(-1)!); return last.length <= 2 ? last.join(' and ') : `${last.slice(0, 2).join(', ')} and ${last.length - 2} more` }

/** What the last step back put into the message box, so it can be taken out again when everything comes back. */
const given = new Map<string, { text: string; files: string[] }>()

/** Goes back to just before a message of the user, whose words come into the message box, or to the end of an answer. */
export async function goBack(session: Session, m: Message, files?: 'undo'): Promise<void> {
  const back = await attempt(() => client.ask('sessions.rewind', { id: session.id, messageId: m.id, ...(files ? { files } : {}) }))
  if (!back) return
  give(session.id, back.text, back.files)
  if (back.left.length) notify(`${someOf(back.left.map((l) => l.path))} ${back.left.length === 1 ? 'was' : 'were'} left alone. ${back.left[0]!.why}`)
}
export async function comeBack(session: Session): Promise<void> {
  const all = await attempt(() => client.ask('sessions.return', { id: session.id }))
  const put = given.get(session.id)
  given.delete(session.id)
  if (!all || !put) return
  if (ways.draft.read(session.id) === put.text) ways.draft.write(session.id, '')
  takeOut(session.id, put.files)
}
/** A new chat with everything up to this place. A message of the user comes into its message box. */
export async function forkFrom(session: Session, m: Message): Promise<void> {
  await attempt(async () => {
    const made = await client.ask('sessions.fork', { id: session.id, messageId: m.id })
    give(made.session.id, made.text, made.files)
    await ways.open(made.session.id)
  })
}
function give(id: string, text: string, files: ChatFile[]): void {
  // Words that wait there already stay, behind these.
  const there = ways.draft.read(id).trim()
  if (text) ways.draft.write(id, there ? `${text}\n\n${there}` : text)
  putBack(id, files)
  given.set(id, { text, files: files.map((f) => f.id) })
}
