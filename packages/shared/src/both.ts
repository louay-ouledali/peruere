/** One question to two models. Both answers lie side by side, and only the one the user takes becomes part of the chat. */
export interface BothSide {
  state: 'waiting' | 'working' | 'done' | 'failed' | 'stopped'
  text: string
  why?: string
  seconds?: number
  /** The window shows the name only when asked to: it must not decide. */
  modelId: string
  name: string
}
export interface Both { sessionId: string; text: string; sides: [BothSide, BothSide] }
export interface BothApi {
  /** Which models can be asked here, or why none can. */
  'both.offer': { in: { sessionId: string }; out: { models: { modelId: string; name: string; /** Its answer comes from another computer. */ away?: true }[] } | { problem: string } }
  'both.ask': { in: { sessionId: string; text: string; models: [string, string] }; out: Both }
  'both.get': { in: { sessionId: string }; out: Both | null }
  'both.stop': { in: { sessionId: string }; out: void }
  /** The question and this answer go into the chat. The other one is gone. */
  'both.take': { in: { sessionId: string; side: 0 | 1 }; out: void }
  /** Neither. Nothing stays of it. */
  'both.drop': { in: { sessionId: string }; out: void }
}
export interface BothPush { both: { sessionId: string; both: Both | null } }
