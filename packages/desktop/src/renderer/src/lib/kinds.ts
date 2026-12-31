import type { PermissionLevel, ServiceGroup, Session, SessionKind } from '@app/shared'
import type { IconName } from '../ui/Icons.tsx'

/** The two types of chat, with the words and the icon they have everywhere. */
export const KIND: Record<SessionKind, { name: string; icon: IconName; text: string }> = {
  chat: { name: 'Chat', icon: 'chat', text: 'Talk, ask, write and look things up.' },
  work: { name: 'Work', icon: 'screen', text: 'Code, files, web pages and programs on this computer. It asks before anything risky.' },
}
export const RESEARCH = 'It asks back when something is unclear, reads many pages and writes a report with its sources. You can go on with other things meanwhile.'
/** What it means to turn a chat into work. */
export const TO_WORK = 'It can then use web pages and programs on this computer, and with a folder also its files and commands. It asks before anything risky. It stays work from then on.'

/** The sign of a service whose logo the app doesn't have. A server of the user's own has a plug. */
const SERVICE_ICON: Record<string, IconName> = { youtube: 'play', 'google-calendar': 'calendar', 'outlook-calendar': 'calendar', caldav: 'calendar', 'calendar-link': 'calendar', ntfy: 'phone', paperless: 'report' }
/** What a service is for, in the order of the page, with a sign for those that have none of their own. */
export const SERVICE_KINDS: [ServiceGroup, string, IconName][] = [['mail', 'Mail and calendar', 'mail'], ['tasks', 'Tasks', 'list'], ['notes', 'Notes', 'write'], ['files', 'Files', 'folder'], ['code', 'Code', 'code'], ['reading', 'Reading and videos', 'book'], ['home', 'At home', 'bulb'], ['phone', 'Messages', 'chat']]
export const serviceIcon = (s: { id: string; group?: ServiceGroup }): IconName => SERVICE_ICON[s.id] ?? SERVICE_KINDS.find(([g]) => g === s.group)?.[2] ?? 'plug'

type Rights = Record<PermissionLevel, { name: string; text: string }>
const IN_FOLDER: Rights = {
  'read-only': { name: 'Only look', text: 'It reads files and pages, and explains. It changes, presses and types nothing.' },
  'ask-always': { name: 'Ask every time', text: 'It asks before each change to a file, each command that does more than look, and each thing it presses or types.' },
  'ask-risky': { name: 'Ask if risky', text: 'It edits files in its folder on its own. It asks before commands that do more than look, before each new site or program, and before buttons it can\'t judge.' },
  'free-in-folder': { name: 'Free in the folder', text: 'It also runs your tests, builds and scripts there without asking. Such a program can do more than the app can see, so choose this for projects you trust. Pages and programs still ask.' },
}
const WITHOUT: Pick<Rights, 'read-only' | 'ask-always' | 'ask-risky'> = {
  'read-only': { name: 'Only look', text: 'It opens pages and reads them. It presses and types nothing.' },
  'ask-always': { name: 'Ask every time', text: 'It asks before each thing it presses or types.' },
  'ask-risky': { name: 'Ask if risky', text: 'It asks before each new site or program, and before buttons it can\'t judge.' },
}
/** What work may do without asking. The last step only frees commands in a folder, so without one it isn't there. */
export function rightsFor(folder: boolean): { level: PermissionLevel; name: string; text: string }[] {
  return Object.entries(folder ? IN_FOLDER : WITHOUT).map(([level, words]) => ({ level: level as PermissionLevel, ...words }))
}
/** The step that counts, in words. Without a folder the freest one does no more than the one before it. */
export function rightOf(level: PermissionLevel, folder: boolean): { level: PermissionLevel; name: string; text: string } {
  const all = rightsFor(folder)
  return all.find((r) => r.level === level) ?? all.at(-1)!
}

/** The folders somebody worked in last, the newest first. */
export const recentFolders = (sessions: Pick<Session, 'kind' | 'folder'>[], most = 3): string[] => [...new Set(sessions.flatMap((s) => (s.kind === 'work' && s.folder ? [s.folder] : [])))].slice(0, most)
