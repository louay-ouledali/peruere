import { ANSWER_TOKENS, CONTEXT_STEPS, secondsFor, thinkRoom, WAIT_LIMIT_S, type Effort, type Fit, type LockCell, type LockGrid, type Patience, type Think, type ThinkSeconds } from '@app/shared'
import { wait, windowSize } from '../util/text.ts'

const EFFORT_NAME: Record<Effort, string> = { off: 'Quick', short: 'Brief', low: 'Balanced', high: 'Thorough', max: 'Longest' }

/** What this model, and the user, allow a thought at the most. */
interface Own { think?: Think; seconds?: ThinkSeconds }
const roomOf = (effort: Effort, o: Own, write: number): number => thinkRoom(effort, { think: o.think, seconds: secondsFor(effort, o.seconds), write })

/** The longest wait for a first answer: read a full window, think as much as allowed, then write. */
function longestWait(effort: Effort, contextTokens: number, speed: { read: number; write: number }, o: Own = {}): number {
  const writes = roomOf(effort, o, speed.write) + ANSWER_TOKENS
  return Math.max(0, contextTokens - writes) / speed.read + writes / speed.write
}

/**
 * Which efforts and window sizes work together on this computer.
 * Overload opens what is only slow. What can't work at all stays locked, with the reason.
 */
export function lockGrid(input: { modelId: string; efforts: Effort[]; contextMax: number; patience: Patience; overload: boolean; think?: Think; seconds?: ThinkSeconds; fitAt: (contextTokens: number) => Fit }): LockGrid {
  const { modelId, efforts, patience, overload, think, seconds: most } = input, own = { think, seconds: most }
  const contexts: number[] = CONTEXT_STEPS.filter((c) => c <= input.contextMax)
  if (contexts.length === 0) contexts.push(CONTEXT_STEPS[0])
  const fits = new Map(contexts.map((c) => [c, input.fitAt(c)]))
  const limit = WAIT_LIMIT_S[patience]
  const cells: LockCell[] = []
  for (const effort of efforts) {
    for (const contextTokens of contexts) {
      const fit = fits.get(contextTokens)!
      if (fit.placement === 'none') {
        const largest = contexts.findLast((c) => fits.get(c)!.placement !== 'none')
        cells.push({ effort, contextTokens, state: 'no-memory', seconds: null, reason: largest ? `A ${windowSize(contextTokens)} window needs more memory than this computer has. The largest that fits is ${windowSize(largest)}.` : 'This model needs more memory than this computer has. Choose a smaller one in the store.' })
        continue
      }
      const seconds = longestWait(effort, contextTokens, fit.speed, own)
      if (roomOf(effort, own, fit.speed.write) + ANSWER_TOKENS > contextTokens * 0.75) {
        cells.push({ effort, contextTokens, state: 'no-room', seconds: null, reason: `With ${EFFORT_NAME[effort]}, the thinking alone can fill a ${windowSize(contextTokens)} window. Choose a larger window or a quicker step.` })
        continue
      }
      if (seconds > limit && !overload) {
        cells.push({ effort, contextTokens, state: 'slow', seconds, reason: `A first answer could take ${wait(seconds)} with a full window. ${wayOut(effort, contextTokens)}` })
        continue
      }
      cells.push({ effort, contextTokens, state: 'open', seconds, reason: '' })
    }
  }
  return { ...(think ? { think } : {}), modelId, patience, overload, efforts, contexts, cells }

  function wayOut(effort: Effort, contextTokens: number): string {
    const ok = (e: Effort, c: number): boolean => { const f = fits.get(c)!; return f.placement !== 'none' && longestWait(e, c, f.speed, own) <= limit && roomOf(e, own, f.speed.write) + ANSWER_TOKENS <= c * 0.75 }
    const smaller = contexts.findLast((c) => c < contextTokens && ok(effort, c))
    const calmer = efforts.findLast((e) => efforts.indexOf(e) < efforts.indexOf(effort) && ok(e, contextTokens))
    const ways = [smaller && `a ${windowSize(smaller)} window`, calmer && EFFORT_NAME[calmer]].filter(Boolean)
    return ways.length ? `Choose ${ways.join(' or ')}, or turn on “Go past the limits” under Computer.` : 'Accept longer waits, or turn on “Go past the limits”, both under Computer.'
  }
}
