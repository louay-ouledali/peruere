/** What the app keeps about a model on this computer, for the user to read. */
export const CARD_AREAS = ['speed', 'memory', 'heat', 'thinking', 'tools', 'safety', 'quality'] as const
export type CardArea = (typeof CARD_AREAS)[number]
export interface CardLine { area: CardArea; /** 0 to 100. null: nothing is known. */ score: number | null; sure: 'nothing' | 'little' | 'well'; /** One plain sentence for the user. */ says: string }
export interface CardTest {
  modelId: string
  area: CardArea
  done: number
  of: number
  waiting?: true
  /** The sections that come after this one. */
  next: CardArea[]
}
export interface CardState {
  cards: ModelCard[]
  test: CardTest | null
  /** Why the last test ended early, in a sentence. */
  problem: string | null
}
export interface ModelCard { modelId: string; /** The last thing that counted. */ at: string | null; lines: CardLine[] }
