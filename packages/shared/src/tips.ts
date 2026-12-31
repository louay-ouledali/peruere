/** The tips under a new chat: one sentence, at most two buttons, and a way to put one away for good. */

/** Where "Have a look" leads. Exactly one of these is set. */
export interface TipLook {
  /** A page, and the part of it. */
  screen?: string; deep?: string
  /** A row of the settings, by its title: it opens with that row in view. */
  setting?: string
  /** A new chat of this kind. */
  chat?: 'chat' | 'work' | 'research' | 'unkept'
  /** Something the window does itself. */
  act?: 'rehearse' | 'keys' | 'bell' | 'who' | 'ask-mine'
}
/** What "Get it" fetches. */
export interface TipGet { what: 'model' | 'speech' | 'picture'; id: string; bytes: number }
export interface Tip { id: string; name: string; text: string; look: TipLook; get?: TipGet }

/** What only the window knows. */
export interface TipAsk {
  /** Features it has seen used on this computer. */
  used: string[]
  /** A key can still be chosen for these: the system can do it and none is set. */
  keys: { glance: boolean; words: boolean }
  /** The bell is silenced for now. */
  quiet: boolean
  /** News of a new model. They come before the tips. */
  news?: { id: string; name: string; text: string; repo: string }[]
}
export interface TipsApi {
  /** The tip for a new chat. Every call may give another one. null: nothing to say, or tips are off. */
  'tips.next': { in: TipAsk; out: Tip | null }
  'tips.away': { in: { id: string }; out: void }
}
