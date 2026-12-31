/** What is in the folder of a chat: its repositories, what changed in them, and what runs there. */
export interface Repository { /** From the folder of the chat, `.` for the folder itself. */ path: string; name: string; /** Empty when no branch is checked out. */ branch: string; /** Files that are different from the last commit. */ changed: number; /** Commits that are not at the other side yet. */ ahead: number }
export interface HereFile { path: string; /** When it was changed, for one that is gone when its folder was. */ at: string; how: 'new' | 'changed' | 'gone' }
export interface HereRunning { id: string; name: string; kind: 'terminal' | 'server'; url?: string }
export interface Here {
  folder: string | null
  repositories: Repository[]
  /** The newest first, at most 30. */
  changed: HereFile[]
  running: HereRunning[]
  /** There was no time to look at all of it. */
  more?: true
}
/** The place of a page of this computer, the same for every spelling of it, such as `localhost:5173`. null: the page is somewhere else. */
export function localPlace(url: string): string | null {
  if (!URL.canParse(url)) return null
  const { protocol, hostname, port } = new URL(url)
  if (!/^https?:$/.test(protocol) || !/^(localhost|127(\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\])$/.test(hostname)) return null
  return `localhost:${port || (protocol === 'https:' ? '443' : '80')}`
}
export const HERE_LIMITS = { repositories: 12, changed: 30, ms: 300 }

export interface HereApi {
  /** Looks, and from then on says when something of it is different, until another chat is asked about. */
  'work.here': { in: { sessionId: string }; out: Here }
  'work.watch': { in: { sessionId: string | null }; out: Here | null }
}
export interface HerePush { 'work.here': { sessionId: string } & Here }
