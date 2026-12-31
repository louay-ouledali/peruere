/** `off`: not connected. `ended`: the user has to sign in again. `away`: it didn't answer the last time. */
export type ServiceState = 'off' | 'on' | 'ended' | 'away'
export type ServiceGroup = 'mail' | 'tasks' | 'notes' | 'files' | 'code' | 'home' | 'reading' | 'phone'
export interface AccountService {
  id: string
  name: string
  /** What the AI could do there, in one short sentence to the user. */
  what: string
  /** Mail and calendars are `mail`. Not there for a server the user added. */
  group?: ServiceGroup
  state: ServiceState
  /** `key`: the user pastes one. `browser`: they sign in on the page of the service. `own`: the same, with a client the user made there for themselves. */
  way: 'key' | 'browser' | 'own' | 'none'
  /** With a `key`: what else the user types. An address, needed or only for a place of their own, and their name there. */
  asks?: { address?: 'needed' | 'optional'; user?: true; client?: true }
  /** A server the user added. What it says it can do, and what the user made of that: `asks` before each use, or `reads` without a question. */
  own?: { site: string; actions: { name: string; about: string; use: 'off' | 'asks' | 'reads' }[] }
  /** What it can read, and what it can change there. In plain words, from the app's own table. */
  reads: string[]
  writes: string[]
  /** What an assistant can be woken by there. `id` goes into `begins.what`, `name` reads after "When there is". */
  watch?: { id: string; name: string }[]
  /** What the user made at the service for themselves is here already, so signing in is enough. */
  client?: true
  /** The page where the user says yes, while the app waits for it. */
  signing?: { address: string; until: number }
  /** Why it didn't work the last time. */
  trouble?: string
}
/** At most so many in one chat, or a small model gets lost and the instructions too long. */
export const MOST_SERVICES = 8
export interface ServicesApi {
  /** A server that speaks the Model Context Protocol. When it has a page to sign in, that page stands in the answer. */
  'services.add': { in: { name: string; address: string; key?: string }; out: AccountService[] }
  /** The actions of such a server the AI may use, at most eight. */
  'services.pick': { in: { service: string; actions: { name: string; reads: boolean }[] }; out: AccountService[] }
  'services.list': { in: void; out: AccountService[] }
  /**
   * What is new, in one short line for each service that is on and can say it, such as "3 unread" or "Next: Dentist, 15:00".
   * Ask only when somebody looks at the page. It takes a few seconds at most and is kept for five minutes. `github` is one of the ids when signed in there.
   */
  'services.glance': { in: void; out: { id: string; text: string }[] }
  /** Asks one harmless question with this key. Only when an answer comes back it is saved. */
  'services.key': { in: { service: string; key: string; address?: string; user?: string; client?: string; secret?: string }; out: AccountService[] }
  /** Gives back the page to open. The rest happens by itself. */
  'services.signIn': { in: { service: string; client?: string; secret?: string }; out: AccountService[] }
  'services.stop': { in: void; out: AccountService[] }
  /** Forgets the key and tells the service. */
  'services.leave': { in: { service: string }; out: AccountService[] }
  /** Puts a letter the user has in front of them into their own mail as a draft. Nothing is sent, and only the user can ask for it. */
  'services.draft': { in: { to?: string; subject: string; text: string; /** The mail it answers. */ answers?: { service: string; item: string } }; out: void }
  /** Puts a plan or a text the user has in front of them into one of their own services: an appointment, a page or a file. Only the user can ask for it. `start` and `end` are for the calendar, as 2026-12-29 or 2026-12-29 14:00. */
  'services.keep': { in: { service: 'google-calendar' | 'outlook-calendar' | 'google-files' | 'notion'; title: string; text: string; start?: string; end?: string }; out: void }
  /** One harmless question. */
  'services.test': { in: { service: string }; out: AccountService[] }
}
export interface ServicesPush { services: AccountService[] }

/** How the user registers a client for Outlook at Microsoft. Read on their pages on 30 December 2026. */
export const OUTLOOK_STEPS: readonly { title: string; text: string; page?: string }[] = [
  { title: 'Register at Microsoft', text: 'Sign in, open “App registrations” and choose “New registration”. Any name will do.', page: 'https://entra.microsoft.com/' },
  { title: 'Say which accounts', text: 'Under “Supported account types” choose “Any Entra ID Tenant + Personal Microsoft accounts”, then “Register”.' },
  { title: 'Add the way back', text: 'Under “Authentication” add the platform “Mobile and desktop applications” with the redirect URI http://localhost/signed-in' },
  { title: 'Copy the ID', text: 'On “Overview” copy the “Application (client) ID” into the field below. No secret is needed.' },
]
