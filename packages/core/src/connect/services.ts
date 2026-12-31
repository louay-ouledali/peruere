import type { AccountDeed, ServiceGroup } from '@app/shared'
import type { Wanted } from '../accounts/steps.ts'
import type { SignIn } from '../web/signin.ts'
import { OWN_TOOL, type OwnServer } from './own.ts'

/** What a model may write into a call. `item` is a number the app gave out, never a sign of the service. */
export type Field = 'text' | 'title' | 'to' | 'start' | 'end' | 'item'
export interface Action {
  fields: Field[]
  /** Without them it isn't done. */
  needs?: Field[]
  /** In the words of the user, for the settings. */
  says: string
  /** Missing: it only reads. The app decides this here, and nothing the service says about itself changes it. */
  step?: { deed: AccountDeed; wants: Wanted; what: (i: Told) => string; did: (i: Told) => string; final?: true; /** Others see it. */ seen?: string; /** Asked every time. */ asks?: true }
}
/** The fields of a call, with the title of the thing in place of its number. */
export type Told = Partial<Record<Field, string>>
/** A reading action that is asked again and again, to wake an assistant for what is new. */
export interface Watch { id: string; /** Reads after "When there is". */ name: string; action: string; input: Record<string, string>; /** A thing counts again when its words change, not only when it is new. */ changes?: true }
export interface Service {
  id: string
  /** The name of its tool. */
  tool: string
  name: string
  /** One short sentence that speaks to the user. */
  what: string
  /** What kind of thing it is. Not there for a server the user added. */
  group?: ServiceGroup
  /** What the numbers stand for. */
  thing: string
  way: 'key' | 'browser' | 'own' | 'none'
  /** Besides the key. `needed`: the user types where it is. `optional`: a place of their own instead of the usual one, which is `home`. */
  asks?: { address?: 'needed' | 'optional'; user?: true; /** An ID and a secret the user made there for this app. */ client?: true }
  home?: string
  /** The address may lie in the user's own network, over plain http too. Only that exact address is reached. */
  near?: true
  /** What the user types is the name of a server and not a web address. */
  host?: true
  /** Not one of the app's own, but added by the user. */
  own?: OwnServer
  /** All addresses are fixed here, so an answer can't send a key anywhere else. */
  signIn?: SignIn
  actions: Record<string, Action>
  watch?: Watch[]
  /** The reading action that looks for words, given as `text`, for the search over all that is connected. */
  search?: string
  /** The harmless call that proves the connection. */
  test: { do: string; input: Record<string, string> }
}
const q = (s: string | undefined): string => `“${(s ?? '').split('\n')[0]!.slice(0, 200)}”`
const reads = (says: string, fields: Field[], needs: Field[] = fields): Action => ({ says, fields, needs })
const GOOGLE = (scope: string): SignIn => ({ how: 'browser', begin: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke', site: 'accounts.google.com', issuer: 'https://accounts.google.com', scope, more: { access_type: 'offline', prompt: 'consent' } })
/** A client the user registers as a public one: no secret, only the proof of this one sign-in. There is no address at which a key could be given back. */
const MICROSOFT = (scope: string): SignIn => ({ how: 'browser', begin: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token', site: 'login.microsoftonline.com', back: 'localhost', scope: `offline_access ${scope}`, more: { prompt: 'select_account' } })
const NEW = (id: string, name: string, action: string, input: Record<string, string> = {}): Watch => ({ id, name, action, input })
const TIME = (i: Told): string => `${i.start ?? 'an open time'}${i.end ? ` to ${i.end}` : ''}`

/**
 * The services the app knows, with descriptions by hand. The lists of the services themselves would take up to 38,000 tokens for a single one.
 * Addresses for signing in were read in the public descriptions of Notion and Google on 28 December 2026, those of Microsoft on 30 December. Money is moved by none, and none will be added that does.
 */
const TABLE: readonly Service[] = [
  {
    id: 'youtube', tool: 'youtube', name: 'YouTube', group: 'reading', what: 'Finds videos and tells about them.', thing: 'video', way: 'key', test: { do: 'search_videos', input: { text: 'music' } },
    actions: { search_videos: reads('Search videos', ['text']), about_video: reads('Read the description, length and views of a video', ['item']) },
  },
  {
    id: 'zotero', search: 'search_sources', watch: [NEW('new-source', 'a new source', 'search_sources')], tool: 'zotero', name: 'Zotero', group: 'reading', what: 'Your collection of sources: find them, read about them, add one.', thing: 'source', way: 'key', test: { do: 'search_sources', input: {} },
    actions: {
      search_sources: reads('Search your sources', ['text'], []), read_source: reads('Read about a source', ['item']),
      add_source: { says: 'Add a source', fields: ['title', 'text'], needs: ['title'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Adds ${q(i.title)} to your Zotero library.`, did: (i) => `Added ${q(i.title)} to Zotero.` } },
    },
  },
  {
    id: 'forgejo', search: 'list_issues', watch: [NEW('new-issue', 'a new issue assigned to you', 'list_issues')], tool: 'forgejo', name: 'Forgejo or Gitea', group: 'code', what: 'Your projects, issues and pull requests on a Forgejo or Gitea server.', thing: 'entry', way: 'key', asks: { address: 'needed' }, test: { do: 'list_projects', input: {} },
    actions: {
      list_projects: reads('See your projects', []), list_issues: reads('See issues', ['item', 'text'], []), read_issue: reads('Read an issue and its comments', ['item']), list_pull_requests: reads('See the open pull requests', ['item']),
      create_issue: { says: 'Open an issue', fields: ['item', 'title', 'text'], needs: ['item', 'title'], step: { deed: 'send', wants: 'send', asks: true, seen: 'Everybody who can see the project', what: (i) => `Opens the issue ${q(i.title)} in ${q(i.item)}.`, did: (i) => `Opened the issue ${q(i.title)}.` } },
      comment: { says: 'Write a comment', fields: ['item', 'text'], step: { deed: 'send', wants: 'reply', asks: true, seen: 'Everybody who can see the issue', what: (i) => `Writes a comment on the issue ${q(i.item)}.`, did: (i) => `Wrote a comment on the issue ${q(i.item)}.` } },
    },
  },
  {
    id: 'miniflux', search: 'search_entries', watch: [NEW('new-entry', 'a new entry in your feeds', 'list_unread')], tool: 'miniflux', name: 'Miniflux', group: 'reading', what: 'Your news feeds: what is unread, search, mark as read.', thing: 'entry', way: 'key', asks: { address: 'needed' }, test: { do: 'list_unread', input: {} },
    actions: {
      list_unread: reads('See what is unread', []), search_entries: reads('Search your feeds', ['text']), read_entry: reads('Read an entry', ['item']),
      mark_read: { says: 'Mark an entry as read', fields: ['item'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Marks ${q(i.item)} as read.`, did: (i) => `Marked ${q(i.item)} as read.` } },
    },
  },
  {
    id: 'ntfy', tool: 'ntfy', name: 'ntfy', group: 'phone', what: 'Sends a message to your phone, and reads nothing.', thing: 'message', way: 'key', asks: { address: 'optional' }, home: 'https://ntfy.sh', test: { do: 'check', input: {} },
    actions: {
      check: reads('See whether the server answers', []),
      send: { says: 'Send a message to your phone', fields: ['title', 'text'], needs: ['text'], step: { deed: 'send', wants: 'send', asks: true, seen: 'Whoever knows the topic', what: (i) => `Sends ${q(i.text)} to your topic.`, did: () => 'Sent the message.' } },
    },
  },
  {
    id: 'mail', search: 'search_mail', watch: [NEW('new-mail', 'a new mail', 'list_mail')], tool: 'mail', name: 'Mail', group: 'mail', what: 'Your mail at any provider: read it, search it, and send after a yes.', thing: 'mail', way: 'key', asks: { address: 'needed', user: true }, host: true, test: { do: 'list_mail', input: {} },
    actions: {
      list_mail: reads('See your newest mail', []), search_mail: reads('Search your mail', ['text']), read_mail: reads('Read a mail', ['item']), prepare_reply: reads('Get ready to answer a mail', ['item']),
      send_mail: { says: 'Send a mail', fields: ['to', 'title', 'text'], step: { deed: 'send', wants: 'send', asks: true, final: true, seen: 'Whoever it is sent to', what: (i) => `Sends the mail ${q(i.title)} to ${i.to}.`, did: (i) => `Sent the mail ${q(i.title)} to ${i.to}.` } },
    },
  },
  {
    id: 'vikunja', search: 'list_tasks', watch: [NEW('new-task', 'a new task', 'list_tasks', { sort: 'created' })], tool: 'vikunja', name: 'Vikunja', group: 'tasks', what: 'Your tasks on Vikunja: see them, add one, tick one off.', thing: 'entry', way: 'key', asks: { address: 'needed' }, near: true, test: { do: 'list_projects', input: {} },
    actions: {
      list_tasks: reads('See what is to do', ['text'], []), list_projects: reads('See your projects', []),
      add_task: { says: 'Add a task', fields: ['item', 'title', 'text'], needs: ['item', 'title'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Adds the task ${q(i.title)} to ${q(i.item)}.`, did: (i) => `Added the task ${q(i.title)}.` } },
      tick_off: { says: 'Tick a task off', fields: ['item'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Ticks off the task ${q(i.item)}.`, did: (i) => `Ticked off ${q(i.item)}.` } },
    },
  },
  {
    id: 'paperless', search: 'search_documents', watch: [NEW('new-document', 'a new document', 'list_documents')], tool: 'paperless', name: 'Paperless', group: 'files', what: 'Your documents in Paperless-ngx: find them and read them, nothing more.', thing: 'document', way: 'key', asks: { address: 'needed' }, near: true, test: { do: 'list_documents', input: {} },
    actions: { list_documents: reads('See the newest documents', []), search_documents: reads('Search your documents', ['text']), read_document: reads('Read the text of a document', ['item']) },
  },
  {
    id: 'matrix', watch: [NEW('new-message', 'a new message', 'list_recent', { others: '1' })], tool: 'matrix', name: 'Matrix', group: 'phone', what: 'Your chat rooms on Matrix: read them, and write after a yes, unless encrypted.', thing: 'room', way: 'key', asks: { address: 'needed' }, test: { do: 'list_rooms', input: {} },
    actions: {
      list_rooms: reads('See your rooms', []), list_recent: reads('See the newest messages', []), read_room: reads('Read the messages of a room', ['item']),
      send_message: { says: 'Write a message', fields: ['item', 'text'], step: { deed: 'send', wants: 'send', asks: true, seen: 'Everybody in the room', what: (i) => `Writes into the room ${q(i.item)}.`, did: (i) => `Wrote into ${q(i.item)}.` } },
    },
  },
  {
    id: 'caldav', tool: 'calendar_server', name: 'Calendar server', group: 'mail', what: 'Your appointments on your own calendar server (CalDAV): see them, add one.', thing: 'appointment', way: 'key', asks: { address: 'needed', user: true }, test: { do: 'list_events', input: {} },
    actions: {
      list_events: reads('See your appointments', ['start', 'end'], []),
      add_event: { says: 'Add an appointment', fields: ['title', 'start', 'end', 'text'], needs: ['title', 'start'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Adds ${q(i.title)}, ${TIME(i)}, to your calendar.`, did: (i) => `Added ${q(i.title)}, ${TIME(i)}.` } },
    },
  },
  {
    id: 'wallabag', watch: [NEW('new-article', 'a new saved article', 'list_articles')], tool: 'wallabag', name: 'Wallabag', group: 'reading', what: 'Your saved articles in Wallabag: list them, read one, add one.', thing: 'article', way: 'key', asks: { address: 'needed', user: true, client: true }, test: { do: 'list_articles', input: {} },
    actions: {
      list_articles: reads('See your newest saved articles', []), read_article: reads('Read a saved article', ['item']),
      add_article: { says: 'Save an article', fields: ['text'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Saves the page ${q(i.text)} to Wallabag.`, did: (i) => `Saved ${q(i.text)}.` } },
    },
  },
  {
    // Fixed to this computer, so it may be near: there is no address to type.
    id: 'joplin', search: 'search_notes', tool: 'joplin', name: 'Joplin', group: 'notes', what: 'Your notes in Joplin on this computer: find, read, add one.', thing: 'note', way: 'key', near: true, test: { do: 'search_notes', input: { text: 'a' } },
    actions: {
      search_notes: reads('Search your notes', ['text']), read_note: reads('Read a note', ['item']),
      add_note: { says: 'Add a note', fields: ['title', 'text'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Adds the note ${q(i.title)} to Joplin.`, did: (i) => `Added the note ${q(i.title)}.` } },
    },
  },
  {
    id: 'calendar-link', search: 'search_events', tool: 'calendar_link', name: 'Calendar by address', group: 'mail', what: 'Your appointments: only read, from the secret address of any calendar.', thing: 'appointment', way: 'key', test: { do: 'list_events', input: {} },
    actions: { list_events: reads('See your appointments', ['start', 'end'], []), search_events: reads('Search appointments', ['text']) },
  },
  {
    id: 'home-assistant', search: 'list_states', watch: [{ id: 'changed', name: 'a changed state', action: 'list_on_off', input: {}, changes: true }], tool: 'home_assistant', name: 'Home Assistant', group: 'home', what: 'Your smart home: what is on, how warm it is, and switching lights and plugs.', thing: 'thing', way: 'key', asks: { address: 'needed' }, near: true, test: { do: 'list_states', input: {} },
    actions: {
      list_states: reads('See your devices and sensors', ['text'], []), list_on_off: reads('See what is on, open or at home', []), read_state: reads('Read all about one of them', ['item']),
      turn_on: { says: 'Switch something on', fields: ['item'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Switches ${q(i.item)} on.`, did: (i) => `Switched ${q(i.item)} on.` } },
      turn_off: { says: 'Switch something off', fields: ['item'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Switches ${q(i.item)} off.`, did: (i) => `Switched ${q(i.item)} off.` } },
    },
  },
  {
    id: 'gitlab', search: 'list_issues', watch: [NEW('new-issue', 'a new issue assigned to you', 'list_issues', { sort: 'created' }), NEW('failed-pipeline', 'a failed pipeline', 'list_failed_pipelines')], tool: 'gitlab', name: 'GitLab', group: 'code', what: 'Your projects, issues, merge requests and pipelines on GitLab.', thing: 'entry', way: 'key', asks: { address: 'optional' }, home: 'https://gitlab.com', test: { do: 'list_projects', input: {} },
    actions: {
      list_projects: reads('See your projects', ['text'], []), list_issues: reads('See issues', ['item', 'text'], []), read_issue: reads('Read an issue and its comments', ['item']),
      list_merge_requests: reads('See the open merge requests', ['item']), list_pipelines: reads('See how the pipelines went', ['item']), list_failed_pipelines: reads('See the pipelines that failed', []),
      create_issue: { says: 'Open an issue', fields: ['item', 'title', 'text'], needs: ['item', 'title'], step: { deed: 'send', wants: 'send', asks: true, seen: 'Everybody who can see the project', what: (i) => `Opens the issue ${q(i.title)} in ${q(i.item)}.`, did: (i) => `Opened the issue ${q(i.title)}.` } },
      comment: { says: 'Write a comment', fields: ['item', 'text'], step: { deed: 'send', wants: 'reply', asks: true, seen: 'Everybody who can see the issue', what: (i) => `Writes a comment on the issue ${q(i.item)}.`, did: (i) => `Wrote a comment on the issue ${q(i.item)}.` } },
    },
  },
  {
    id: 'nextcloud', watch: [NEW('new-file', 'a new file in the top folder', 'list_files', { all: '1' })], tool: 'nextcloud', name: 'Nextcloud', group: 'files', what: 'Your files and calendar on your Nextcloud.', thing: 'entry', way: 'key', asks: { address: 'needed', user: true }, test: { do: 'list_files', input: {} },
    actions: {
      list_files: reads('See the files of a folder', ['item'], []), read_file: reads('Read a text file', ['item']), list_events: reads('See your appointments', ['start', 'end'], []),
      add_file: { says: 'Put a new file', fields: ['title', 'text', 'item'], needs: ['title', 'text'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Puts the new file ${q(i.title)} into ${i.item ? q(i.item) : 'the top folder'}. Nothing is written over.`, did: (i) => `Put the file ${q(i.title)} there.` } },
      add_event: { says: 'Add an appointment', fields: ['title', 'start', 'end', 'text'], needs: ['title', 'start'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Adds ${q(i.title)}, ${TIME(i)}, to your calendar.`, did: (i) => `Added ${q(i.title)}, ${TIME(i)}.` } },
    },
  },
  {
    id: 'linear', search: 'list_issues', watch: [NEW('new-issue', 'a new issue assigned to you', 'list_issues', { sort: 'created' })], tool: 'linear', name: 'Linear', group: 'tasks', what: 'Your issues on Linear: see them, open one, write a comment.', thing: 'entry', way: 'key', test: { do: 'list_teams', input: {} },
    actions: {
      list_teams: reads('See your teams', []), list_issues: reads('See issues', ['text'], []), read_issue: reads('Read an issue and its comments', ['item']),
      create_issue: { says: 'Open an issue', fields: ['item', 'title', 'text'], needs: ['item', 'title'], step: { deed: 'send', wants: 'send', asks: true, seen: 'Everybody in the team', what: (i) => `Opens the issue ${q(i.title)} for the team ${q(i.item)}.`, did: (i) => `Opened the issue ${q(i.title)}.` } },
      comment: { says: 'Write a comment', fields: ['item', 'text'], step: { deed: 'send', wants: 'reply', asks: true, seen: 'Everybody who can see the issue', what: (i) => `Writes a comment on the issue ${q(i.item)}.`, did: (i) => `Wrote a comment on the issue ${q(i.item)}.` } },
    },
  },
  {
    id: 'notion', search: 'search_pages', tool: 'notion', name: 'Notion', group: 'notes', what: 'Your notes and pages.', thing: 'page', way: 'browser', test: { do: 'search_pages', input: { text: 'a' } },
    signIn: { how: 'browser', begin: 'https://mcp.notion.com/authorize', token: 'https://mcp.notion.com/token', register: 'https://mcp.notion.com/register', revoke: 'https://mcp.notion.com/token', site: 'mcp.notion.com', issuer: 'https://mcp.notion.com', resource: 'https://mcp.notion.com/mcp' },
    actions: {
      search_pages: reads('Search pages', ['text']), read_page: reads('Read a page', ['item']),
      create_page: { says: 'Make a page', fields: ['title', 'text', 'item'], needs: ['title'], step: { deed: 'change', wants: 'change', what: (i) => `Makes the page ${q(i.title)}${i.item ? ` under ${q(i.item)}` : ''}.`, did: (i) => `Made the page ${q(i.title)}.` } },
      add_to_page: { says: 'Add text to a page', fields: ['item', 'text'], step: { deed: 'change', wants: 'change', what: (i) => `Adds text to the page ${q(i.item)}.`, did: (i) => `Added text to the page ${q(i.item)}.` } },
      comment: { says: 'Write a comment', fields: ['item', 'text'], step: { deed: 'send', wants: 'reply', seen: 'Everybody who can open the page', what: (i) => `Writes a comment on the page ${q(i.item)}.`, did: (i) => `Wrote a comment on the page ${q(i.item)}.` } },
    },
  },
  {
    id: 'google-mail', search: 'search_mail', watch: [NEW('new-mail', 'a new mail', 'search_mail', { text: 'in:inbox' })], tool: 'google_mail', name: 'Google Mail', group: 'mail', what: 'Your mail.', thing: 'mail', way: 'own', signIn: GOOGLE('https://www.googleapis.com/auth/gmail.modify'), test: { do: 'search_mail', input: { text: 'in:inbox' } },
    actions: {
      search_mail: reads('Search your mail', ['text']), read_mail: reads('Read a mail', ['item']), prepare_reply: reads('Get ready to answer a mail', ['item']),
      draft_reply: { says: 'Put an answer into the drafts', fields: ['item', 'text'], step: { deed: 'change', wants: 'change', what: (i) => `Puts an answer to the mail ${q(i.item)} into your drafts. It is not sent.`, did: (i) => `Wrote an answer to the mail ${q(i.item)} as a draft. It is not sent.` } },
      write_draft: { says: 'Write a draft', fields: ['to', 'title', 'text'], needs: ['text'], step: { deed: 'change', wants: 'change', what: (i) => `Puts a draft ${q(i.title)}${i.to ? ` to ${i.to}` : ''} into your mail. It is not sent.`, did: (i) => `Wrote the draft ${q(i.title)}. It is not sent.` } },
      send_mail: { says: 'Send a mail', fields: ['to', 'title', 'text'], step: { deed: 'send', wants: 'send', final: true, seen: 'Whoever it is sent to', what: (i) => `Sends the mail ${q(i.title)} to ${i.to}.`, did: (i) => `Sent the mail ${q(i.title)} to ${i.to}.` } },
      reply: { says: 'Answer a mail', fields: ['item', 'text'], step: { deed: 'send', wants: 'reply', final: true, seen: 'Whoever wrote the mail', what: (i) => `Sends an answer to the mail ${q(i.item)}.`, did: (i) => `Answered the mail ${q(i.item)}.` } },
      trash_mail: { says: 'Put a mail into the bin', fields: ['item'], step: { deed: 'delete', wants: 'delete', what: (i) => `Puts the mail ${q(i.item)} into the bin.`, did: (i) => `Put the mail ${q(i.item)} into the bin.` } },
    },
  },
  {
    id: 'google-calendar', search: 'search_events', tool: 'google_calendar', name: 'Google Calendar', group: 'mail', what: 'Your appointments.', thing: 'appointment', way: 'own', signIn: GOOGLE('https://www.googleapis.com/auth/calendar.events'), test: { do: 'list_events', input: {} },
    actions: {
      list_events: reads('See your appointments', ['start', 'end'], []), search_events: reads('Search appointments', ['text']), find_free_time: reads('Find free time', ['start', 'end']),
      create_event: { says: 'Add an appointment', fields: ['title', 'start', 'end', 'text', 'to'], needs: ['title', 'start'], step: { deed: 'change', wants: 'change', asks: true, what: (i) => `Adds ${q(i.title)}, ${TIME(i)}, to your calendar${i.to ? ` and invites ${i.to}` : ''}.`, did: (i) => `Added ${q(i.title)}, ${TIME(i)}${i.to ? `, and invited ${i.to}` : ''}.` } },
      change_event: { says: 'Move an appointment', fields: ['item', 'start', 'end', 'title'], needs: ['item'], step: { deed: 'change', wants: 'change', what: (i) => `Changes the appointment ${q(i.item)}${i.start ? ` to ${TIME(i)}` : ''}${i.title ? ` and calls it ${q(i.title)}` : ''}.`, did: (i) => `Changed the appointment ${q(i.item)}.` } },
      delete_event: { says: 'Delete an appointment', fields: ['item'], step: { deed: 'delete', wants: 'delete', what: (i) => `Deletes the appointment ${q(i.item)}.`, did: (i) => `Deleted the appointment ${q(i.item)}.` } },
    },
  },
  {
    id: 'google-files', search: 'search_files', watch: [NEW('new-file', 'a new file', 'list_recent')], tool: 'google_files', name: 'Google Drive', group: 'files', what: 'Your files in Google Drive.', thing: 'file', way: 'own', signIn: GOOGLE('https://www.googleapis.com/auth/drive'), test: { do: 'list_recent', input: {} },
    actions: {
      search_files: reads('Search files', ['text']), read_file: reads('Read a file', ['item']), list_recent: reads('See the newest files', []),
      create_file: { says: 'Make a file', fields: ['title', 'text'], step: { deed: 'change', wants: 'change', what: (i) => `Makes the file ${q(i.title)}.`, did: (i) => `Made the file ${q(i.title)}.` } },
      share_file: { says: 'Share a file', fields: ['item', 'to'], step: { deed: 'share', wants: 'share', what: (i) => `Lets ${i.to} read the file ${q(i.item)}.`, did: (i) => `Shared the file ${q(i.item)} with ${i.to}.` } },
      trash_file: { says: 'Put a file into the bin', fields: ['item'], step: { deed: 'delete', wants: 'delete', what: (i) => `Puts the file ${q(i.item)} into the bin.`, did: (i) => `Put the file ${q(i.item)} into the bin.` } },
    },
  },
]
/** The same as at Google: the same actions, words and steps. */
function outlook(of: string, id: string, tool: string, name: string, scope: string): Service {
  const google = TABLE.find((s) => s.id === of)!
  return { ...google, id, tool, name, signIn: MICROSOFT(scope) }
}
/** There the guests hear of a change or a deletion by themselves, and that can't be turned off. So it is asked every time, and says who sees it. */
function heard(s: Service): Service {
  const seen = (a: Action): Action => ({ ...a, step: { ...a.step!, asks: true, seen: 'Whoever was invited' } })
  return { ...s, actions: { ...s.actions, change_event: seen(s.actions['change_event']!), delete_event: seen(s.actions['delete_event']!) } }
}
export const SERVICES: readonly Service[] = [
  ...TABLE,
  outlook('google-mail', 'outlook-mail', 'outlook_mail', 'Outlook Mail', 'Mail.ReadWrite Mail.Send'),
  heard(outlook('google-calendar', 'outlook-calendar', 'outlook_calendar', 'Outlook Calendar', 'Calendars.ReadWrite')),
]
/** "a new mail in Google Mail", or null when that can't be watched. */
export const watchName = (service: string, what: string): string | null => { const s = SERVICES.find((x) => x.id === service), w = s?.watch?.find((x) => x.id === what); return s && w ? `${w.name} in ${s.name}` : null }
export const serviceWatch = (service: string, what: string): Watch | undefined => SERVICES.find((x) => x.id === service)?.watch?.find((x) => x.id === what)
/** All that can be watched, as service/what. */
export const WATCHABLE: readonly string[] = SERVICES.flatMap((s) => (s.watch ?? []).map((w) => `${s.id}/${w.id}`))
export const ofTool = (tool: string): Service | undefined => SERVICES.find((s) => s.tool === tool)
/** The tool that looks in all of them at once. */
export const FIND_TOOL = 'find_everywhere'
/** So many of the services of a chat must be able to search for it to be there. */
export const canFind = (all: readonly Service[]): boolean => all.filter((s) => s.search).length >= 2
export const SERVICE_TOOL_NAMES: readonly string[] = [...SERVICES.map((s) => s.tool), OWN_TOOL, FIND_TOOL]
/** The action a model meant: with brackets, other letters or lines between the words it still counts. A name that isn't in the table is never guessed. */
export function meantBy(s: Service, said: string): string | null {
  const name = said.trim().replace(/\([\s\S]*$/, '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  return Object.hasOwn(s.actions, name) ? name : null
}
export const listOf = (s: Service): string => Object.entries(s.actions).map(([n, a]) => `${n}(${a.fields.map((f) => (a.needs ?? a.fields).includes(f) ? f : `${f}?`).join(', ')})`).join(', ')
