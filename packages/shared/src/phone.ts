import type { Half } from './mix.ts'
import type { ChatFile, Offer } from './files.ts'

/** A phone in the home network that runs the app. Off until the user turns it on. */

export interface PairedPhone { id: string; name: string; since: string; seen: string; /** It is connected right now. */ here: boolean }
export interface HomeAddress { address: string; /** What the system calls this connection. */ name: string }
export interface PhoneStatus {
  /** The user turned it on. */
  on: boolean
  /** It can be reached right now. */
  open: boolean
  /** Why it is on and still can't be reached. */
  why: string | null
  /** Where phones reach it. The code to scan carries it. */
  link: string | null
  /** Addresses of this computer in home networks. */
  addresses: HomeAddress[]
  /** What the code to scan tells the app, so it trusts this computer and no other. */
  pin: string | null
  pairing: { code: string; until: string } | null
  /** A phone that knew the code and waits for a yes. It shows the same number. */
  asking: { id: string; name: string; number: string } | null
  phones: PairedPhone[]
}
export interface PhoneApi {
  'phones.status': { in: void; out: PhoneStatus }
  'phones.open': { in: { address: string }; out: PhoneStatus }
  'phones.close': { in: void; out: PhoneStatus }
  'phones.pair': { in: void; out: PhoneStatus }
  'phones.pair.cancel': { in: void; out: PhoneStatus }
  'phones.admit': { in: { id: string; yes: boolean }; out: PhoneStatus }
  /** Its key stops working at once. */
  'phones.remove': { in: { id: string }; out: PhoneStatus }
  /** Messages from phones that haven't reached a model yet. */
  'phones.waiting': { in: void; out: WaitingMessage[] }
  'phones.go': { in: { id: string }; out: void }
  'phones.drop': { in: { id: string }; out: void }
}

/** A message from a phone that hasn't reached the model yet. */
export interface WaitingMessage { id: string; sessionId: string; text: string; files?: ChatFile[]; /** The half of the pair the user chose for it. */ to?: Half; at: string; /** Why it doesn't go by itself. The user sends or removes it. */ held: string | null }
/** Requests only a phone makes. */
export interface PocketApi {
  'pocket.waiting': { in: void; out: WaitingMessage[] }
  /** The phone chooses the id, so a message sent twice after a bad connection arrives once. */
  'pocket.send': { in: { id: string; sessionId: string; text: string; files?: string[]; to?: Half }; out: void }
  'pocket.offers': { in: void; out: Offer[] }
  /** The phone has this file, or doesn't want it. */
  'pocket.took': { in: { id: string }; out: void }
  'pocket.go': { in: { id: string }; out: void }
  'pocket.drop': { in: { id: string }; out: void }
  /** A chat, or a session where the user worked before: `from` is the last session there. */
  'pocket.new': { in: { from: string | null }; out: { id: string } }
  /** Words this app knows although older ones don't. Asked first on every line. */
  'pocket.knows': { in: { words: string[] }; out: void }
  /** A fresh number for one request the owner signs. */
  'pocket.number': { in: void; out: { number: string } }
  /** Folders on the computer, to choose one for a session. null: where to begin. */
  'pocket.folders': { in: { at: string | null }; out: { at: string | null; up: string | null; folders: { name: string; path: string }[] } }
  'pocket.leave': { in: void; out: void }
}
/** The owner's yes to exactly this request: `text` is its input as JSON, signed together with the number, the method and the computer. */
export interface OwnerProof { number: string; text: string; by: string }
export interface PhonePush { phones: PhoneStatus; waiting: WaitingMessage[] }
