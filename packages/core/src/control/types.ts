import type { Item } from './outline.ts'

/** What the app knows about a thing before it uses it. The permission gate looks at this. */
export interface Thing {
  n: number
  kind: string
  name: string
  /** What may never be filled in by the AI. */
  secret?: 'password' | 'card' | 'code'
  search?: boolean
  /** Text of several lines, where Enter is only a new line. */
  long?: boolean
  /** Where a link goes. */
  link?: string
  /** The address of the picture this is, or that stands inside a link. The browser names it, not the page. */
  source?: string
  /** What the page or window asks, when this is an answer to a question of it. */
  question?: string
}
/** A page in the AI's browser or a window of a program. */
export interface Spot {
  readonly id: string
  readonly what: 'page' | 'window'
  title(): string
  /** The site or the program: what a permission is given for. */
  owner(): Owner
  read(): Promise<Item[]>
  /** As of the last read. */
  thing(n: number): Thing | null
  /** Does it, after making sure that it is still the same thing. */
  press(thing: Thing, double?: boolean): Promise<string | void>
  type(thing: Thing, text: string, enter: boolean): Promise<string | void>
  keys(keys: string): Promise<string | void>
  scroll(direction: 'up' | 'down', thing?: Thing): Promise<string | void>
  picture(): Promise<Picture>
  /** What is at this place of the picture, from 0 to 1000 in both directions. null when nobody can say. */
  at(x: number, y: number): Promise<Thing | null>
  pressAt(x: number, y: number, double?: boolean): Promise<string | void>
}
export interface Owner {
  kind: 'site' | 'program'
  /** Host name, or the name of the program's file. */
  id: string
  /** What the user calls it. */
  name: string
  /** It is off limits, with the reason. */
  closed?: string
  /** Part of this computer or the home network, which deserves a word of its own. */
  local?: boolean
}
export interface Picture { type: 'image/png' | 'image/jpeg'; data: Buffer }

/** The step can't be done. The sentence goes to the model and the user. */
export class Trouble extends Error { override name = 'Trouble' }
