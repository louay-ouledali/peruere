import type { AppEvent } from '@app/shared'
import { saysWrong } from '../auto/grade.ts'

export const BETTER_OPTION = 'Do you want me to find you a better option for this?'
const correction = /^\s*(?:more|less|too)\s+\S|\b(?:try again|still (?:wrong|off|missing|bad|too|not|doesn['’]t)|wrong|inaccurate|disappoint\w*|make it (?:better|more|less)|doesn['’]t (?:work|match|sound|look)|(?:this|that|it) (?:isn['’]t|wasn['’]t) (?:right|what I)|(?:don't|don’t|didn't|didn’t) like|I asked for)\b/i
const yes = /^\s*(?:yes(?:[,\s]+please)?|please do|go ahead|sure|oui|ja)[.!\s]*$|^\s*yes[,\s]+(?:please\s+)?(?:find|look|search|show)\b/i
export const isCorrection = (text: string): boolean => saysWrong(text) || correction.test(text)

/** Counts feedback on distinct delivered attempts. One offer can ever be made in a chat. */
export function feedback(events: readonly AppEvent[], userId: string): { offer: boolean; accepted: boolean; subject?: string } {
  let delivered = false, misses = 0, offered = false, waiting = false, subject = ''
  for (const event of events) {
    if (event.type === 'answer.failed') delivered = true
    if (event.type === 'answer.done') {
      delivered = true
      if (event.betterOption) { offered = true; waiting = true }
    }
    if (event.type !== 'message.user') continue
    const accepted = waiting && !event.by && !event.schedule && yes.test(event.text)
    waiting = false
    if (delivered) misses = isCorrection(event.text) ? misses + 1 : 0
    if (event.messageId === userId) return { accepted, offer: !offered && !event.by && !event.schedule && misses >= 2, ...(accepted ? { subject } : {}) }
    subject = event.text
    delivered = false
  }
  return { offer: false, accepted: false }
}
