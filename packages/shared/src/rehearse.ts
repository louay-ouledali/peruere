/** Practising a talk: the points of the slides, what was said of them, and how it was said. */
export interface RehearsalPoint { id: string; text: string; where: string; state: 'open' | 'said' | 'unsure'; /** The minute it was said in, from 1. */ at?: number }
export interface RehearsalEnd {
  missing: string[]
  /** Points told in another order than the slides have them. */
  order: string[]
  perMinute: number
  fillers: { word: string; count: number }[]
  seconds: number
  /** Where it can be told how long each slide took. */
  slides: { where: string; seconds: number }[]
  /** What a listener could ask. */
  questions: string[]
}
export interface Rehearsal {
  id: string
  title: string
  at: string
  /** How long it may take. */
  minutes?: number
  points: RehearsalPoint[]
  state: 'reads' | 'ready' | 'speaks' | 'looks' | 'done'
  said: string
  seconds: number
  end?: RehearsalEnd
  /** The last try with the same title. */
  before?: { missing: number; seconds: number; fillers: number }
  problem?: string
  /** The chat whose files it was made from. */
  from?: string
}
export interface RehearseApi {
  /** `files`: full paths or `chat:<fileId>`. */
  'rehearse.begin': { in: { files?: string[]; text?: string; minutes?: number; sessionId?: string }; out: Rehearsal }
  /** The words of the microphone as they come, and how long it has been speaking. */
  'rehearse.said': { in: { id: string; text: string; seconds: number }; out: void }
  'rehearse.end': { in: { id: string }; out: Rehearsal }
  /** The same talk once more, with the points that were found before. */
  'rehearse.again': { in: { id: string }; out: Rehearsal }
  'rehearse.list': { in: void; out: Rehearsal[] }
  'rehearse.remove': { in: { id: string }; out: void }
  'rehearse.stop': { in: { id: string }; out: void }
}
export interface RehearsePush { rehearse: Rehearsal }
