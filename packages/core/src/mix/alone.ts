import type { Alone, AloneWhy } from '@app/shared'
import { Refused } from '../connector/wire.ts'
import { message } from '../util/text.ts'

/** The strong one gave nothing useful, without an error of its provider. */
export class Silent extends Error { override name = 'Silent' }

/** Why the strong one is out for this answer, in words for the user. */
export function aloneBecause(e: unknown): Alone {
  const r = e instanceof Refused ? e : null, why: AloneWhy = r?.limit === 'session' ? 'limit' : r?.limit === 'month' ? 'budget' : r?.status === 402 ? 'credits' : r?.status === 0 && !/stopped in the middle/.test(r.message) ? 'away' : 'failed'
  const said = message(e).trim().replace(/([^.!?])$/, '$1.')
  // The connector's own advice, to choose a model on this computer, is what happens now.
  const first = why === 'budget' ? 'Your budget for this month is used up.' : said
  return { why, text: `${first} So the light model went on alone. ${why === 'limit' || why === 'budget' ? 'The strong one is used again when you raise the limit.' : 'The strong one is asked again with your next message.'}` }
}
