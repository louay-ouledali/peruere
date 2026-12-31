import type { AppEvent } from '@app/shared'
import { fold } from './search.ts'

/** About 600 tokens. */
export const ROOM_FOR_WISHES = 1_800
/** Longer than this and it isn't a rule any more, but a text. */
const LONGEST = 400
/** What is longer was hardly written by hand. Of that only the first and the last lines count. */
const LONG = 1_500

// All of these are compared without accents and in small letters.
const FROM_NOW = /\b(from now on|from here on|going forward|in (the )?future|ab jetzt|ab sofort|von nun an|kunftig|in zukunft|desormais|dorenavant|a partir de maintenant|a l'avenir|a partir de ahora|de ahora en adelante|en adelante)\b/
const EVER = /\b(always|never|every time|each time|no longer|any ?more|immer|niemals|nie|nicht mehr|jedes mal|toujours|jamais|chaque fois|siempre|nunca|jamas|cada vez)\b/
const EMPTY = /\b(never ?mind|as always|like always|not always|wie immer|nicht immer|comme toujours|pas toujours|como siempre|no siempre)\b/
const FORBID = new RegExp(`^(?:(?:please|and|but|so|also|ok|bitte|und|aber|et|mais|s'il (?:te|vous) plait|por favor|y|pero)[, ]+)*(?:${[
  "(?:don't|do not|dont) (?!know|think|understand|worry|remember|care|see|get|have|want|like|need|mind)", 'stop \\w+ing', 'no more ', 'avoid ', 'you (?:must|should|may|can) (?:not )?.*',
  'keine? ', 'keinen ', '\\w+ (?:mir |mich |das |es |bitte )*(?:nicht|keine?n?) ', 'du (?:sollst|darfst|kannst) ', 'hor(?:e)? auf ',
  "ne \\w+(?:-\\w+)? (?:pas|plus|jamais) ", "n'\\w+ (?:pas|plus|jamais) ", 'pas de ', 'arrete(?:z)? de ', 'tu (?:dois|peux) ',
  'no (?:me |te |le |lo |la |uses|escribas|hagas|pongas|digas|respondas|contestes|cambies|toques|borres)', 'deja de ', 'puedes ', 'debes ',
].join('|')})`)
/** "You can …" is a rule only when it takes one back. */
const MAY = /^(?:\W*\w+[, ]+)?(?:you (?:may|can)|du (?:darfst|kannst)|tu peux|puedes) /, AGAIN = /\b(again|wieder|de nouveau|a nouveau|otra vez|de nuevo)\b/
/** "It never works" tells something. "I want you to always …" and "answers must never …" ask for something. */
const TELLS = /^(?:it|its|it's|this|that|he|she|they|we|there|the|my|our|his|her|i|es|das|er|sie|wir|ich|der|die|mein\w*|unser\w*|il|elle|ca|c'est|on|je|le|la|les|mon|ma|mes|el|ella|los|las|mi|mis|eso|esto|yo|se)\b/
const ASKS = /\b(should|must|has to|have to|needs? to|(?:i|we)(?:'d)?(?: always| never)? (?:want|need|like|prefer|expect|hate)|soll(?:en|st)?|muss(?:en|t)?|darf(?:st)?|durfen|ich (?:will|mochte|mag|brauche)|doit|doivent|faut|je (?:veux|voudrais|prefere|souhaite)|deben?|tienen? que|quiero|prefiero)\b/
const HEADS = /\b(rules?|wishes|regeln?|wunsche|regles?|reglas?)\b/

const plain = (t: string): string => fold(t).replace(/[\u2019\u02bc`]/g, "'").replace(/\s+/g, ' ').trim()
function asks(sentence: string): boolean {
  const p = plain(sentence)
  if (p.length < 6 || EMPTY.test(p)) return false
  if (FROM_NOW.test(p)) return true
  if (/\?\W*$/.test(p)) return false
  if (MAY.test(p)) return AGAIN.test(p)
  if (FORBID.test(p)) return true
  return EVER.test(p) && (!TELLS.test(p) || ASKS.test(p))
}

/** The rules in one message, word for word. What was pasted is left out as far as that can be seen: code, quotes, and what follows "summarise this:". */
export function wishesIn(text: string): string[] {
  const own = text.replace(/```[\s\S]*?(?:```|$)/g, '\n').replace(/["\u201c\u201e\u00ab][^"\u201c\u201d\u00bb]{60,}["\u201d\u201c\u00bb]/g, '\n')
  let lines = own.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('>'))
  const from = lines.findIndex((l, i) => i < lines.length - 1 && /[:\uff1a]$/.test(l) && !HEADS.test(plain(l)) && !asks(l))
  if (from >= 0) lines = lines.slice(0, from)
  else if (text.length > LONG) lines = lines.length > 1 ? [lines[0]!, lines.at(-1)!].filter((l) => l.length <= LONGEST) : []
  const out: string[] = []
  // "From now on:" stands before a list, and then each line of it is a rule.
  let list = false
  for (const line of lines) {
    if (/[:\uff1a]$/.test(line)) { list = HEADS.test(plain(line)) || asks(line); continue }
    const item = /^(?:[-*\u2022]|\d+[.)])\s+/.exec(line), bare = item ? line.slice(item[0].length) : line
    if (list && item) { out.push(bare.slice(0, LONGEST)); continue }
    list = false
    for (const s of bare.split(/(?<=[.!?\u2026\u3002])\s+/)) if (s.length <= LONGEST && asks(s)) out.push(s.trim())
  }
  return out
}

/** What a rule is about, without the words that make it one. */
const about = (rule: string): Set<string> => new Set(plain(rule).replace(new RegExp(FROM_NOW, 'g'), ' ').replace(new RegExp(EVER, 'g'), ' ').split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !SMALL_WORDS.has(w)))
const SMALL_WORDS = new Set("don't dont do not please you can may must should again the to in and bitte du kannst darfst wieder nicht kein keine keinen und ne pas plus tu peux de no me puedes otra vez stop avoid on".split(' '))
function sameMatter(a: string, b: string): boolean {
  const x = about(a), y = about(b), both = [...x].filter((w) => y.has(w)).length, all = x.size + y.size - both
  return all > 0 && both / all > 0.75
}

/** All rules of the user in a session, the oldest first. When two are about the same, only the newer one stays. When there are too many, the oldest go. */
export function wishesOf(events: AppEvent[], room = ROOM_FOR_WISHES): string[] {
  const all = events.flatMap((e) => (e.type === 'message.user' && !e.by && !e.schedule ? wishesIn(e.text) : e.type === 'message.added' ? wishesIn(e.text) : e.type === 'session.begun' ? e.rules ?? [] : []))
  const kept: string[] = []
  let left = room
  for (const r of all.toReversed()) {
    if (kept.some((k) => sameMatter(k, r))) continue
    if ((left -= r.length + 3) < 0) break
    kept.unshift(r)
  }
  return kept
}
/** How they stand behind the notes. */
export const wishesText = (rules: string[]): string => (rules.length ? `\n\nMy rules, in my own words, the newest last. They still count. When two of them clash, the later one counts, and what I say after this counts more than all of them:\n${rules.map((r) => `- ${r}`).join('\n')}` : '')
