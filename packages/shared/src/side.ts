/** One page in the browser beside the chat, as the window shows it. */
export interface SideTab { id: string; title: string; url: string; loading: boolean; back: boolean; forward: boolean; /** The small picture of its site, as data. */ sign?: string; /** The page waits for an answer to this. A `says` has nothing to choose. */ asks?: { kind: 'says' | 'asks'; text: string } }
/** What the user pointed at in a page beside the chat. All of it comes from the page. */
export interface Pointed { url: string; /** Where it stands in the page. */ path: string; /** Its beginning, with its words. */ html: string; width: number; height: number; /** The parts of the code that made it, the nearest first. */ parts: string[]; file?: string; /** A PNG as base64. */ picture?: string }
/** Words found in a page beside the chat: which place is shown, and how many there are. */
export interface SideFound { id: string; at: number; of: number }
export interface SidePages {
  tabs: SideTab[]
  /** The tab that is seen. */
  on: string | null
  /** Goes up when the AI opens or shows something there. */
  shown: number
}
/** Where the page lies in the window, in its own dots. */
export interface SidePlace { x: number; y: number; width: number; height: number }

/** What the service says to the window about that browser. `n` is the number of the line, `text` one message of the browser's own language. */
export type ToSide = { open: number } | { n: number; text: string } | { n: number; end: true } | { forget: number }
export type FromSide = { there: boolean } | { n: number; text: string } | { n: number; gone: true } | { forgot: number; why?: string }
