import type { EngineStatus, Meter } from '@app/shared'

/** The RAM of any computer is shown as this many strokes. */
export const STROKES = 32
/** How many of them are the model's and how many are everything else's. What is in use at all has at least one stroke. */
export function strokes(m: Pick<Meter, 'ramTotal' | 'ramFree' | 'engineRam'>): { own: number; other: number } {
  if (!(m.ramTotal > 0)) return { own: 0, other: 0 }
  const part = (n: number): number => (n <= 0 ? 0 : Math.max(1, Math.round((n / m.ramTotal) * STROKES)))
  const own = Math.min(STROKES, part(m.engineRam))
  return { own, other: Math.min(STROKES - own, part(m.ramTotal - m.ramFree - m.engineRam)) }
}
export function stateText(state: EngineStatus['state'], name: string): string {
  return { stopped: 'No model loaded', starting: `Loading ${name}`, ready: `${name} is loaded`, answering: `${name} is answering`, failed: 'The model stopped' }[state]
}
