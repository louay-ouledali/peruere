import { plain } from './bye.ts'

/**
 * Whether the words stop where no sentence stops, because somebody is only thinking. Then the talk waits a little before it answers.
 * The sign at the end proves nothing: the ear writes a full stop or a question mark after half a sentence too. When in doubt it is finished, and nobody waits.
 */
/** Nothing ends with these. */
const NEVER = new Set('the an and or but because my your our their every um umm uh uhm erm than although unless whether und oder aber weil ein eine einen mein meine dein deine ahm et mais une mon euh avec'.split(' '))
/** A question or a part with one of these words may well end with a small word: "What is it about?" */
const ASKS = /\b(?:what|whats|which|who|whos|whom|where|wheres|whose)\b/
const SMALL = /\b(?:of|for|from|with|about|at|in|into|on|to)$/
/** The same small words where they do end a sentence: "turn it on", "kind of", "I don't want to". */
const ENDS = [
  /\b(?:turn|turned|switch|switched|put|log|logged|sign|signed|come|came|go|going|get|hold|move|carry|keep|plug|plugged|zoom|bring|try|let|is|are|and so)\b(?: \S+){0,3} (?:in|on)$/,
  /\b(?:kind|sort) of$/, /\b(?:dont|didnt|doesnt|wont|cant|not|never|if you|when you|if i|when i|you) (?:\S+ )?(?:want|need|have|like|going|used|able|supposed) to$/, /\bjust because$/,
]
/** One letter that is a name and no article: "plan A", "L.A." */
const LETTER = /\b(?:\p{L}|\p{N}+|plan|option|vitamin|grade|class|type|part|point|group|team|drive|letter|answer) a$/u
/** Something has to follow these. */
const NEEDS = [
  /(?<!\b(?:dont|didnt|not|never) )\b(?:find|show|give|send|bring|tell) me$/,
  /\b(?:can|could|would|will) you(?: (?:please|maybe|also|just|now))*(?: (?:find|show|give|tell|make|open|write|send|put|create|add))?$/,
  /^(?:(?:and|so|but|well|ok|okay|um|uh) )*(?:i (?:want|need|would like)|id like|(?:what|how) about|(?:what|where|who|how|why) (?:is|are|do|does|did|can|should))$/,
]

export function unfinished(text: string): boolean {
  const end = text.slice(-400).trim(), all = plain(end)
  // "Yes", "no" and "stop" want their answer at once.
  if (!all.includes(' ')) return false
  if (/(?:,|\.\.\.|…)$/.test(end)) return true
  const last = plain(end.split(/[.!?\n]+\s+/).at(-1)!)
  if (NEEDS.some((n) => n.test(last))) return true
  if (ENDS.some((e) => e.test(last))) return false
  const word = all.slice(all.lastIndexOf(' ') + 1)
  if (word === 'a') return !LETTER.test(all)
  return NEVER.has(word) || (SMALL.test(last) && !ASKS.test(last))
}
