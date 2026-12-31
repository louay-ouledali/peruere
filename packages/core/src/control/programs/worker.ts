import { setTimeout as sleep } from 'node:timers/promises'
import { Problem, windowsHands, type Hands } from './windows.ts'

/**
 * The process that touches windows. It is apart from the app, because a program that hangs can hold on to whoever asks it.
 * The app gives it a time limit, and starts a new one when it is over.
 */
export interface Order { id: number; what: Work | Real; args: unknown[] }
export interface Reply { id: number; value?: unknown; problem?: string; /** The user is using the mouse or the keyboard. */ busy?: true }
export type Work = 'list' | 'apps' | 'launch' | 'read' | 'press' | 'type' | 'scroll' | 'picture' | 'at' | 'forgive' | 'front' | 'active'
/** These move the one mouse or use the one keyboard, which belong to the user. */
export type Real = 'typeByHand' | 'shortcut' | 'clickThing' | 'clickAt' | 'wheel'
const REAL: ReadonlySet<string> = new Set<Real>(['typeByHand', 'shortcut', 'clickThing', 'clickAt', 'wheel'])
const WORK: ReadonlySet<string> = new Set<Work>(['list', 'apps', 'launch', 'read', 'press', 'type', 'scroll', 'picture', 'at', 'forgive', 'front', 'active'])

/** Waits for a moment in which the user does nothing. false when there is none. */
async function quiet(h: Hands): Promise<boolean> {
  // It moved since the last click of the app, and only just now: the user wants something.
  if (h.touched() && h.idle() < 8_000) return false
  h.forgive()
  for (let i = 0; i < 300 && h.idle() < 1_500; i++) await sleep(100)
  return h.idle() >= 1_500
}

const hands = windowsHands(Number(process.argv[2]) || 1)
let queue: Promise<unknown> = Promise.resolve()
process.on('message', (m: Order) => {
  queue = queue.then(async () => {
    const reply: Reply = { id: m.id }
    try {
      const h = await hands
      if (!WORK.has(m.what) && !REAL.has(m.what)) throw new Problem('Unknown order.')
      if (REAL.has(m.what) && !await quiet(h)) reply.busy = true
      else {
        const value = await (h[m.what] as (...a: unknown[]) => unknown).apply(h, m.args)
        reply.value = Buffer.isBuffer(value) ? value.toString('base64') : value
      }
    } catch (e) { reply.problem = e instanceof Problem ? e.message : `The window couldn't be used (${e instanceof Error ? e.message : String(e)}).` }
    process.send?.(reply)
  })
})
process.on('disconnect', () => process.exit(0))
