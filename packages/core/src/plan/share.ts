import type { Haste, PlanTask } from '@app/shared'

/** Measured on this computer, not guessed: tokens in each second, and the seconds it takes to load. */
export interface Speed { read: number; write: number; load: number }
export interface ShareInput {
  tasks: PlanTask[]
  /** The places of tasks that can't be begun: done, skipped, failed, or waiting for the user. */
  closed: ReadonlySet<number>
  /** The places of tasks others may build on. */
  clear: ReadonlySet<number>
  /** null: never measured. Then nobody can say that a change pays. */
  strong: Speed | null
  light: Speed | null
  /** The memory of the light one, in tokens. */
  window: number
  /** What the files of a task take, in tokens. null when one of them can't be read. */
  size: (task: PlanTask) => number | null
  /** It was measured often enough that the light one can do this kind of task. Its own word is no measurement. */
  proven: (task: PlanTask) => boolean
  /** What the strong one reads again when it comes back. */
  again: number
  /** Gentle never changes the model by itself. */
  haste: Haste
}
export interface Share { /** The places of the tasks the light one does now, in order. Empty: the strong one simply goes on. */ light: number[]; /** Seconds this saves after both changes, as far as the numbers tell. */ saves: number }

/** Instructions and tools, and what a task of this size usually writes. */
const START = 7_000, WRITES = 1_500
/** Files, and what the work itself adds to them, have to fit. */
const ROOM = 0.5
/** A change has to save this many times what it costs, because the numbers are only near the truth. */
const CLEARLY = 2

const seconds = (s: Speed, files: number): number => (START + files) / s.read + WRITES / s.write
const real = (s: Speed | null): s is Speed => !!s && [s.read, s.write].every((n) => Number.isFinite(n) && n > 0) && Number.isFinite(s.load) && s.load >= 0

/**
 * Which tasks the light one does before the strong one goes on. Only one of the two fits into the memory, so each change costs loading and reading.
 * It gets a task only with proof: measured for this kind, small enough, with a check that code can run, and with nothing open before it. What the user chose for a task counts more than the proof, but not more than the order.
 */
export function shareOut(o: ShareInput): Share {
  const none: Share = { light: [], saves: 0 }, { strong, light } = o
  if (o.window <= 0) return none
  const ready = o.tasks.filter((t) => !t.done && !o.closed.has(t.n) && t.who !== 'strong' && t.after.every((n) => o.clear.has(n)))
  const sized = ready.flatMap((t) => { const files = o.size(t); return files === null ? [] : [{ t, files }] }).filter((x) => START + x.files <= o.window * ROOM)
  const wished = sized.filter((x) => x.t.who === 'light'), own = o.haste === 'gentle' || !real(strong) || !real(light) ? [] : sized.filter((x) => x.t.who === null && x.t.check?.kind === 'command' && o.proven(x.t) && seconds(light, x.files) < seconds(strong, x.files))
  if (!wished.length && !own.length) return none
  const list = [...wished, ...own].sort((a, b) => a.t.n - b.t.n), places = (all: typeof list): number[] => all.map((x) => x.t.n)
  if (!real(strong) || !real(light)) return { light: places(wished), saves: 0 }
  const won = (all: typeof list): number => all.reduce((n, x) => n + seconds(strong, x.files) - seconds(light, x.files), 0), cost = light.load + strong.load + o.again / strong.read
  // When the user sends the light one anyway, both changes happen anyway, and the others come along for free.
  if (wished.length) return { light: places(list), saves: Math.round(won(list) - cost) }
  return won(own) >= cost * CLEARLY ? { light: places(own), saves: Math.round(won(own) - cost) } : none
}
