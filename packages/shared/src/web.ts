/** What the app finds on the web: numbered sources, cards that come from the tool and never from the model, and the services behind it. */

export interface WebPicture {
  /** For `web.picture`. The window never gets the address of the picture itself. */
  id: string
  /** In dots, when known. */
  width?: number
  height?: number
  title?: string
  /** The page it stands on. No picture without its page. */
  page: string
  /** The name of that site, such as commons.wikimedia.org. */
  site: string
  by?: string
  licence?: { name: string; address?: string }
}
/** A page the model may cite as [n]. Numbers run on through a whole session, and a page keeps its number. */
export interface WebSource {
  n: number
  title: string
  address: string
  site: string
  /** When the page was written, as 2026-12-26, if it says so. */
  date?: string
  by?: string
  /** A few words of the page that fit the question. */
  piece?: string
  picture?: WebPicture
}
export interface WebRecipe {
  /** Its source. */
  n: number
  name: string
  picture?: WebPicture
  /** From the start to the table. */
  minutes?: number
  /** As the page says it, such as "4 people". */
  serves?: string
  stars?: { value: number; of: number; count?: number }
  ingredients?: string[]
  by?: string
}
export interface WebPlace {
  name: string
  /** What it is, in a word or two, such as "museum". */
  what?: string
  address?: string
  lat: number
  lon: number
  /** The zoom at which the whole place is in view. */
  zoom: number
  pictures: WebPicture[]
  /** One line for each, such as "Monday to Friday 09:00 to 18:00". */
  hours?: string[]
  phone?: string
  website?: string
  about?: string
  /** The source of `about`. */
  n?: number
  /** The place on openstreetmap.org and on Google Maps. They open in the user's own browser. */
  links: { osm: string; google: string }
}
/** One thing out of a collection, such as a package, a paper or a book. */
export interface WebItem {
  /** Its source. */
  n: number
  what: 'repository' | 'package' | 'model' | 'image' | 'paper' | 'book' | 'podcast' | 'film' | 'art' | 'radio' | 'job' | 'launch' | 'version'
  title: string
  by?: string
  about?: string
  /** Short ones, such as "Version 6.2.3" and "MIT". */
  facts: string[]
  picture?: WebPicture
}
export interface WebVideo {
  /** Its source. */
  n: number
  title: string
  channel?: string
  picture?: WebPicture
  /** Its id at YouTube. The player is loaded only when the user presses play. */
  id: string
}
/** One day, by the clock of the place. Degrees are Celsius. */
export interface WebDay { /** As 2026-12-29. */ date: string; sky?: string; low: number; high: number; /** In mm. */ rain: number; /** The strongest, in km/h. */ wind: number }
export interface WebWeather { /** Its source. */ n: number; place: string; now: { sky?: string; degrees: number; wind: number }; days: WebDay[] }
export interface WebMoney { /** Its source. */ n: number; amount: number; from: string; to: { code: string; name: string; amount: number; rate: number }[]; /** The day of the rates. */ date: string }
export type WebCard =
  | { kind: 'recipes'; recipes: WebRecipe[] }
  | { kind: 'places'; places: WebPlace[] }
  | { kind: 'pictures'; pictures: WebPicture[] }
  | { kind: 'items'; items: WebItem[] }
  | { kind: 'videos'; videos: WebVideo[] }
  | { kind: 'weather'; weather: WebWeather }
  | { kind: 'money'; money: WebMoney }
  /** Pages worth opening, by their numbers in `sources`. */
  | { kind: 'links'; links: number[] }

/** What one call brought. */
export interface WebFound {
  sources: WebSource[]
  cards: WebCard[]
  /** Something the user should know, in one sentence, such as that a service is resting. */
  note?: string
  /** Only open sources were asked, because no search of the whole web is connected. The window offers to connect one. */
  open?: true
}

/** The player of a video without cookies before it plays, and the page of the video. An id that isn't one gives null. */
export const playerOf = (id: string): string | null => (/^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0` : null)
export const PLAYER_HOST = 'https://www.youtube-nocookie.com'
/** The id of a video in an address of YouTube. */
export function videoIn(address: string): string | null {
  try {
    const u = new URL(address), host = u.hostname.replace(/^(?:www|m|music)\./, ''), id = host === 'youtu.be' ? u.pathname.slice(1) : (host === 'youtube.com' || host === 'youtube-nocookie.com') ? (u.pathname === '/watch' ? u.searchParams.get('v') : /^\/(?:shorts|live|embed)\/([^/]+)/.exec(u.pathname)?.[1]) : null
    return ['http:', 'https:'].includes(u.protocol) && id && /^[\w-]{11}$/.test(id) ? id : null
  } catch { return null }
}
export const videoPlayer = (address: string): string | null => playerOf(videoIn(address) ?? '')

/** Has to be visible wherever a map is shown. */
export const MAP_CREDIT = { text: '© OpenStreetMap contributors', address: 'https://www.openstreetmap.org/copyright' } as const

export interface WebService {
  id: string
  name: string
  /** What it is asked for, in a few words. */
  what: string
  on: boolean
  /** `resting`: it refused or was too slow, so it is left alone until `until`. `needs`: a key or an address is missing. `unread`: nobody has read its terms yet, so it can't be turned on. */
  state: 'ready' | 'resting' | 'needs' | 'off' | 'unread'
  until?: string
  /** Why it rests, in a few words. */
  why?: string
  /** It searches the whole web. Those are only asked when the user connected them, the others are open sources and always there. */
  whole?: true
  needs?: 'key' | 'address'
  /** It works without a key and gives more with one. */
  takes?: 'key'
  /** Instead of a key it can go through a program on this computer. */
  local?: true
  hasKey?: boolean
  /** The user can sign in through the browser instead of pasting a key. `signed`: they did. */
  signIn?: 'code' | 'browser'
  signed?: true
  /** What it answers without an account, and whether the user chose that. */
  bare?: string
  bareOn?: true
  /** It waits for the user in the browser. With a code, that code stands on the page as well. */
  signing?: { address: string; code?: string; until: number }
  /** Why signing in didn't work, or that it has ended. */
  trouble?: string
  address?: string
}
/** What came of a test question. */
export interface WebTry {
  works: boolean
  /** How many pages it found. */
  found: number
  /** What is wrong and what helps, in one or two sentences. */
  problem?: string
  /** Where to sign in, in a browser. Only a page of the service itself. */
  signIn?: string
  status: WebStatus
}
/** Whether the user connected a search of the whole web. Without one the AI only knows open sources, which is too little for a research. */
export const wholeWeb = (s: Pick<WebStatus, 'services'>): boolean => s.services.some((x) => x.whole && (x.state === 'ready' || x.state === 'resting'))
export interface WebStatus {
  services: WebService[]
  /** What was read before and is kept on this computer, so the same question is answered at once. */
  kept: { pages: number; bytes: number; mostBytes: number }
}

export interface WebApi {
  /** null when it is no longer kept. Old pictures are not fetched again by themselves, because opening an old chat would tell the site. */
  'web.picture': { in: { id: string }; out: { type: string; data: string } | null }
  /** One square of a map, 256 dots wide. Without `load` only what is already on this computer, else null. Use `load` when the user asked to see it or moves the map. */
  'web.tile': { in: { z: number; x: number; y: number; load?: true }; out: { type: string; data: string } | null }
  'web.status': { in: void; out: WebStatus }
  /** An empty key takes the key away. */
  'web.set': { in: { service: string; on?: boolean; key?: string; address?: string }; out: WebStatus }
  /** Asks one test question, with what is given here or with what is saved. When it works, the service is saved and turned on. When it doesn't, nothing changes. */
  'web.try': { in: { service: string; key?: string; address?: string; /** Without an account, where the service allows that. */ bare?: true }; out: WebTry }
  /** Begins to sign in and comes back when the page is known. The key arrives by itself after the user said yes there. */
  'web.signIn': { in: { service: string }; out: WebStatus }
  'web.signIn.stop': { in: void; out: WebStatus }
  /** Throws away everything that was kept: pages, pictures and maps. */
  'web.empty': { in: void; out: WebStatus }
}
export interface WebPush {
  web: WebStatus
  /** The first good results of a call that is still running. Each one takes the place of the one before, and `tool.done` brings the last. */
  'web.found': { sessionId: string; callId: string; found: WebFound }
}
