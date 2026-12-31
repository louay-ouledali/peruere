/** Until it's right: the user says with a command what right means. The app runs it whenever the model says that it is done, and the model goes on until it passes. */
export interface Until {
  /** One command, or several lines that all have to pass. At least this or `asked` is given. */
  check?: string
  /** Right only when nothing the user asked for is missing. */
  asked?: true
  /** How often the app checks at most. */
  rounds: number
  minutes: number
}
export const UNTIL_LIMITS = { check: 2_000, rounds: 20, minutes: 480 } as const
export const UNTIL_USUAL = { rounds: 6, minutes: 60 } as const
/**
 * `right`: the check passed. `rounds`, `time`: a limit of the user was reached. `circles`: the same fault came twice in a row. `refused`: the check was not allowed.
 * `ended`: the answer ended before that for another reason. Without one of these it is still going on.
 */
export type UntilEnd = 'right' | 'rounds' | 'time' | 'circles' | 'refused' | 'ended'
export interface UntilState extends Until {
  /** How what was asked stood at the last look. */
  points?: { all: number; missing: number; unsure: number; /** The model gave no clear answer about some of what was asked. */ unread?: true }
  /** How often it was checked so far. */
  round: number
  end?: UntilEnd
  /** The last count, when the check says how many tests passed. */
  passed?: { passed: number; all: number }
  /** Tests and settings that were changed on the way. The check passes, but it may no longer say the same. */
  touched?: string[]
}
export interface ProjectCheck { command: string; kind: 'tests' | 'types' | 'build' | 'style' }
export interface UntilApi {
  /** What this project can check with, as far as its own files say so. */
  'project.checks': { in: { sessionId: string }; out: ProjectCheck[] }
}
/** One short sentence about how it stands, for under the answer. */
export function untilWords(u: UntilState): string {
  const n = u.round === 1 ? 'the first time' : `after ${u.round} checks`, count = u.passed ? ` ${u.passed.passed} of ${u.passed.all} tests pass.` : ''
  if (u.asked && u.points && (u.end === 'right' || (u.points.missing && u.end !== 'refused'))) {
    const p = u.points, left = `${p.missing} of ${p.all} asked for ${p.missing === 1 ? 'is' : 'are'} still missing.`
    if (u.end === 'right') return !p.all ? (p.unread ? 'The model gave no clear answer, so what you asked could not be checked. Look at it yourself.' : 'Nothing to check was found in what you asked.') : p.unread ? 'Nothing is missing for certain, but not all you asked could be read. Look at it yourself.' : p.unsure ? `Nothing is missing for certain, but look at ${p.unsure} of ${p.all} yourself.` : `Everything asked for is there.${u.check ? ' The check passed too.' : ''}`
    return u.end ? `Not right yet. ${left}` : `${left} It goes on.`
  }
  switch (u.end) {
    case 'right': return `The check passed ${n}.${u.touched?.length ? ` Look at this first, because it was changed too: ${u.touched.slice(0, 3).join(', ')}${u.touched.length > 3 ? ` and ${u.touched.length - 3} more` : ''}.` : ''}`
    case 'rounds': return `Not right yet. It stopped ${n}, as you set it.${count}`
    case 'time': return `Not right yet. The time you gave it is over.${count}`
    case 'circles': return `Not right yet. The same fault came twice in a row, so it stopped.${count}`
    case 'refused': return 'The check was not allowed, so nobody knows whether it is right.'
    case 'ended': return `Not right yet. It ended before the check passed.${count}`
    default: return u.round ? `Check ${u.round} of ${u.rounds} failed, it goes on.${count}` : 'The app checks when it says that it is done.'
  }
}
