import { BRAND } from '@app/shared'

/**
 * Whether somebody wants the talk to end. Code reads the words before any model does, so it always works. Only a turn that says nothing else counts:
 * "close the chat" ends it, "close the chat window in Chrome" is work for the model.
 */
export const plain = (t: string): string => t.normalize('NFKD').replace(/[\u0300-\u036f'’]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
const NAME = plain(BRAND.name)
/** Words around it that change nothing. */
const AROUND = new Set(`${NAME}|please|now|ok|okay|hey|hi|so|well|um|uh|and|then|alright|all right|thanks|thank you|can you|could you|will you|would you|you can|i want you to|i want to|lets|just|for now|for today|bitte|jetzt|danke|kannst du|merci|s il te plait|sil te plait|peux tu`.split('|'))
const TALK = '(?:talk|live talk|live|live mode|live session|session|call|conversation|voice chat|voice mode|voice session|chat|live chat)'
/** Who says this wants the microphone off, and it stays off. */
const MIC = [
  '(?:turn off|switch off|disable|mute) (?:the|my|your) (?:microphone|mic)', '(?:turn|switch) (?:the|my|your) (?:microphone|mic) off', 'close the (?:microphone|mic)', '(?:mach|schalte) das mikrofon aus', '(?:coupe|eteins) le micro',
]
const ENDS = new RegExp(`^(?:${[
  ...MIC,
  '(?:stop|quit) listening(?: to me)?', `(?:end|stop|close|quit|exit|leave|terminate) (?:(?:the|this|our) )?${TALK}`,
  'hang up',
  // The ear writes the name in many ways.
  `(?:good ?bye|bye)(?: (?:good ?bye|bye))?(?: (?:${NAME}|per\\p{L}*))?`, 'see you(?: later| soon| tomorrow)?', '(?:talk|speak) to you later',
  'hor auf zuzuhoren', '(?:beende|schliess|schliesse) (?:das|dieses) gesprach', 'gesprach beenden', '(?:auf wiedersehen|tschuss)',
  'arrete d ?ecouter', '(?:termine|arrete) la conversation', 'au revoir',
].join('|')})$`, 'u')

/** Whether somebody asks to talk with another one, and with which. Only a turn that says nothing else counts, and only a name that is there. */
const BEFORE = '(?:(?:please|hey|hi|ok|okay|now|so|and|well|then|bitte|jetzt) )*', AFTER = '(?: (?:please|now|next|next time|instead|then|bitte|jetzt|maintenant))*'
const WISHES = [
  '(?:(?:let me|may i|can i|could i|id like to|i would like to|i want to|i wanna|let us|lets) )?(?:talk|speak|chat) (?:to|with) (.+?)', '(?:switch|change) (?:over )?to (.+?)', '(?:get|give) me (.+?)',
  '(?:lass mich mit|ich mochte mit|ich will mit) (.+?) (?:reden|sprechen)', 'je (?:veux|voudrais) parler (?:a|avec) (.+?)',
].map((w) => new RegExp(`^${BEFORE}${w}${AFTER}$`, 'u'))
export function asksFor(text: string, names: string[]): string | null {
  if (text.length > 120) return null
  const said = plain(text), wish = WISHES.flatMap((w) => w.exec(said)?.[1] ?? [])
  return names.find((n) => wish.includes(plain(n))) ?? null
}
/** The words without what stands around them. */
function core(part: string): string {
  let words = part.split(' ').filter(Boolean)
  for (let again = true; again;) {
    again = false
    for (let n = Math.min(5, words.length); n > 0; n--) {
      if (AROUND.has(words.slice(0, n).join(' '))) { words = words.slice(n); again = true; break }
      if (AROUND.has(words.slice(-n).join(' '))) { words = words.slice(0, -n); again = true; break }
    }
  }
  return words.join(' ')
}
const partsOf = (text: string): string[] => (text.length > 120 ? [] : text.split(/[.,!?;:\n]+/).map((p) => core(plain(p))).filter(Boolean))
/** The end of the talk, and after it nothing waits for the name either. */
const OFF = new RegExp(`^(?:${MIC.join('|')})$`, 'u')
export const saysOff = (text: string): boolean => saysEnd(text) && partsOf(text).some((p) => OFF.test(p))
export function saysEnd(text: string): boolean {
  const parts = partsOf(text)
  return parts.length > 0 && parts.every((p) => ENDS.test(p))
}
