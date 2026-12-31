import type { DayEvent } from '@app/shared'

/** One thing a service brought: a mail, a page, an appointment, a video. */
export interface Item { id: string; title: string; by?: string; date?: string; text?: string; address?: string }
export interface Brought { items?: Item[]; text?: string; /** The app's own words to the model, which stand before the mark of words of others. */ say?: string }
/**
 * The way to one service. Everything else in this folder knows only this, so the library for the real protocol comes behind it in one file.
 * `Gone` means that the sign-in is over. Any other error means that the service can't be asked right now.
 */
export interface Line {
  connect(signal: AbortSignal): Promise<void>
  call(action: string, input: Readonly<Record<string, string>>, signal: AbortSignal): Promise<Brought>
  close(): Promise<void>
  /** Every appointment between two moments, for the page of the day. Only a calendar has it. */
  dates?(from: number, to: number, signal: AbortSignal): Promise<DayEvent[]>
  /** What is new there, in one short line for the user, with one small read. null: nothing. Never what a mail or a task says. */
  glance?(signal: AbortSignal): Promise<string | null>
  /** What has to be kept in place of what the user typed, such as a token in place of a password. */
  keeps?: string
}
/** Asked before each use, because a key from signing in is renewed now and then. */
export type Key = () => Promise<string>
export type OpenLine = (service: string, key: Key) => Line | null
export class Gone extends Error {}
/** The service understood, and said no. The words are for the model. */
export class SaidNo extends Error {}
