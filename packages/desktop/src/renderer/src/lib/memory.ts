import { FACT_LENGTH, type Fact, type Remembering, type Session } from '@app/shared'
import { folderName } from './project.ts'

/** How the AI writes things down, with one line about each. */
export const KEEPS: { value: Remembering; label: string; text: string }[] = [
  { value: 'self', label: 'By itself', text: 'You see each line in the chat. What you didn’t say yourself waits for your yes.' },
  { value: 'ask', label: 'It asks me each time', text: 'Each line waits here and in the chat until you say yes. It doesn’t stop the answer.' },
  { value: 'off', label: 'Off', text: 'Nothing is written down and nothing is used. What is here stays.' },
]
/** From so many on there is a field to search in them. */
export const SEARCH_FROM = 10

/** Windows writes the same folder in many ways. */
const same = (folder: string): string => (/^[a-z]:|\\/i.test(folder) ? folder.replaceAll('/', '\\').toLowerCase() : folder).replace(/[\\/]+$/, '')
const plain = (t: string): string => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim()
/** Every word somebody looks for has to be there, in the sentence or in the name of the folder. */
export function search(facts: Fact[], text: string): Fact[] {
  const wanted = plain(text).split(' ').filter(Boolean)
  return wanted.length ? facts.filter((f) => { const has = plain(`${f.text} ${f.folder ? folderName(f.folder) : ''}`); return wanted.every((w) => has.includes(w)) }) : facts
}

export interface Block { folder: string; name: string; facts: Fact[] }
/** The page from top to bottom: what waits, what is about the user, and one block for each project. */
export function sorted(facts: Fact[]): { offered: Fact[]; about: Fact[]; projects: Block[] } {
  const projects = new Map<string, Block>()
  for (const f of facts) if (f.state === 'kept' && f.folder) { const b = projects.get(same(f.folder)) ?? { folder: f.folder, name: folderName(f.folder), facts: [] }; b.facts.push(f); projects.set(same(f.folder), b) }
  return { offered: facts.filter((f) => f.state === 'offered'), about: facts.filter((f) => f.state === 'kept' && !f.folder), projects: [...projects.values()] }
}
/** What was just forgotten keeps its place for a moment, in the order of the list. */
export const withGone = (facts: Fact[], gone: Fact[]): Fact[] => [...facts, ...gone.filter((g) => !facts.some((f) => f.id === g.id))].sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id)
/** Every folder that has worked before or already has something here. */
export function foldersOf(sessions: Pick<Session, 'kind' | 'folder'>[], facts: Fact[]): string[] {
  const all = new Map<string, string>()
  for (const f of [...sessions.flatMap((s) => (s.kind === 'work' && s.folder ? [s.folder] : [])), ...facts.flatMap((x) => (x.folder ? [x.folder] : []))]) if (!all.has(same(f))) all.set(same(f), f)
  return [...all.values()]
}

export function day(iso: string, now = new Date()): string {
  const d = new Date(iso), before = new Date(now)
  before.setDate(now.getDate() - 1)
  if (d.toDateString() === now.toDateString()) return 'Today'
  if (d.toDateString() === before.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) })
}
/** Said while somebody writes, and only once it matters. */
export function tooLong(text: string): string | null { const over = text.trim().length - FACT_LENGTH; return over > 0 ? `${over} ${over === 1 ? 'letter' : 'letters'} too many. One short sentence for each thing.` : null }
/** The line below the word in the menu. */
export function memoryCaption(facts: Fact[] | null, remembers: Remembering | undefined): string {
  if (remembers === 'off') return 'Turned off'
  const waits = facts?.filter((f) => f.state === 'offered').length ?? 0, kept = (facts?.length ?? 0) - waits
  return waits ? `${waits} ${waits === 1 ? 'waits' : 'wait'} for your yes` : kept ? `${kept} ${kept === 1 ? 'thing' : 'things'} it knows` : 'What it keeps across chats'
}
/** What became of something the AI wrote down in a chat. null: not known yet. */
export function fateOf(id: number, facts: Fact[] | null): Fact | 'gone' | null { return facts ? facts.find((f) => f.id === id) ?? 'gone' : null }
/** The entry has other words by now than the line in the chat. */
export const differs = (a: string, b: string): boolean => plain(a) !== plain(b)
