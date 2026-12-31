import { guess } from './guess.ts'
import { number, ordinal, whole, year } from './numbers.ts'

/** How a word sounds. With several entries it depends on the place in the sentence. Made by misaki, Apache 2.0. */
export type Entry = string | Record<string, string | null>
export interface Lists { checked: Record<string, Entry>; larger: Record<string, Entry> }

/** Names and words of today that are in neither list, and whose letters lead to something wrong. */
const OWN: Record<string, string> = {
  readme: 'ɹˈidmˌi', python: 'pˈIθˌɑn', ollama: 'Olˈɑmə', kokoro: 'kˈOkəɹˌO', peruere: 'pˌɛɹuˈɛɹA', github: 'ɡˈɪthˌʌb', gitlab: 'ɡˈɪtlˌæb', google: 'ɡˈuɡᵊl', android: 'ˈændɹˌYd', iphone: 'ˈIfˌOn', ipad: 'ˈIpˌæd', wifi: 'wˈIfˌI', json: 'ʤˈAsˌɑn', yaml: 'jˈæməl',
  typescript: 'tˈIpskɹˌɪpt', javascript: 'ʤˈɑvəskɹˌɪpt', qwen: 'kwˈɛn', nvidia: 'ɛnvˈɪdiə', chatbot: 'ʧˈætbˌɑt', kubernetes: 'kˌubəɹnˈɛtiz', nginx: 'ˈɛnʤən ˈɛks', linux: 'lˈɪnəks', ubuntu: 'ubˈuntu', excel: 'ɪksˈɛl', postgres: 'pˈOstɡɹˌɛs', sqlite: 'sˈikwəl lˌIt',
  claude: 'klˈɔd', gemma: 'ʤˈɛmə', mistral: 'mˈɪstɹəl', llama: 'lˈɑmə', reddit: 'ɹˈɛdɪt', spotify: 'spˈɑɾəfˌI', netflix: 'nˈɛtflˌɪks', tiktok: 'tˈɪktˌɑk', whatsapp: 'wˈʌtsˌæp', cafe: 'kæfˈA', café: 'kæfˈA', emoji: 'ɪmˈOʤi', async: 'ˈAsˌɪŋk', regex: 'ɹˈɛʤˌɛks',
}
/** Written short, spoken long. A number stands before the units. */
const SHORT: Record<string, string> = { 'e.g.': 'for example', 'i.e.': 'that is', 'etc.': 'et cetera', 'vs.': 'versus', vs: 'versus', 'approx.': 'approximately', 'mr.': 'mister', 'mrs.': 'missus', 'dr.': 'doctor', 'st.': 'saint', 'no.': 'number' }
const UNITS: Record<string, [one: string, many: string]> = {
  '%': ['percent', 'percent'], kb: ['kilobyte', 'kilobytes'], mb: ['megabyte', 'megabytes'], gb: ['gigabyte', 'gigabytes'], tb: ['terabyte', 'terabytes'], ms: ['millisecond', 'milliseconds'], s: ['second', 'seconds'], sec: ['second', 'seconds'], min: ['minute', 'minutes'], h: ['hour', 'hours'],
  mm: ['millimeter', 'millimeters'], cm: ['centimeter', 'centimeters'], m: ['meter', 'meters'], km: ['kilometer', 'kilometers'], g: ['gram', 'grams'], kg: ['kilogram', 'kilograms'], mg: ['milligram', 'milligrams'], ml: ['milliliter', 'milliliters'], l: ['liter', 'liters'],
  'km/h': ['kilometer per hour', 'kilometers per hour'], mph: ['mile per hour', 'miles per hour'], '°c': ['degree celsius', 'degrees celsius'], '°f': ['degree fahrenheit', 'degrees fahrenheit'], '°': ['degree', 'degrees'], ghz: ['gigahertz', 'gigahertz'], mhz: ['megahertz', 'megahertz'], hz: ['hertz', 'hertz'], w: ['watt', 'watts'], kw: ['kilowatt', 'kilowatts'], kwh: ['kilowatt hour', 'kilowatt hours'], x: ['times', 'times'],
}
const MONEY: Record<string, [one: string, many: string, part: string]> = { $: ['dollar', 'dollars', 'cents'], '€': ['euro', 'euros', 'cents'], '£': ['pound', 'pounds', 'pence'] }
const SIGNS: Record<string, string> = { '&': 'and', '+': 'plus', '=': 'equals', '@': 'at', '#': 'number', '%': 'percent', '<': 'less than', '>': 'greater than', '×': 'times', '÷': 'divided by', '±': 'plus or minus', '≈': 'about', '→': 'to', '/': 'slash', '°': 'degrees' }
const NUM = String.raw`\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?`
const ACTS = new Set('to i you we they can could will would should must may might do does did don\'t can\'t won\'t not please let\'s who and'.split(' '))
const DONE = new Set('have has had having i\'ve you\'ve we\'ve they\'ve was were been be is are being already just'.split(' '))
const VOWEL = /^[ˈˌ]?[AIOWYaiuæɑɔəɛɜɪʊʌᵻ]/

/** Writes out numbers, units, money, times and signs, so that only words and pauses are left. */
export function spell(text: string): string {
  const many = (n: string, [one, more]: readonly [string, string, ...string[]]): string => `${number(n)} ${/^1(?:\.0+)?$/.test(n) ? one : more}`
  return text
    .normalize('NFC').replace(/[\u2018\u2019\u02bc]/g, '\'').replace(/[\u201c\u201d]/g, '"').replace(/\u2026|\.{3,}/g, '… ').replace(/\s+/g, ' ')
    .replace(/(^|\s)(e\.g\.|i\.e\.|etc\.|approx\.|vs\.?|mr\.|mrs\.|dr\.|no\.(?= ?\d))(?=\s|,|$)/gi, (_, s: string, w: string) => s + SHORT[w.toLowerCase()]!)
    .replace(new RegExp(String.raw`([$€£])\s?(${NUM})(?:\s?(thousand|million|billion|trillion|k|m|bn)\b)?`, 'gi'), (_, sign: string, n: string, big?: string) => {
      const [one, more, part] = MONEY[sign]!, size = big && ({ k: 'thousand', m: 'million', bn: 'billion' }[big.toLowerCase()] ?? big.toLowerCase())
      if (size) return `${number(n)} ${size} ${more}`
      const [front, back] = n.split('.')
      return back?.length === 2 && back !== '00' ? `${front === '0' ? '' : `${number(front!)} ${front === '1' ? one : more} and `}${whole(String(Number(back)))} ${back === '01' && part === 'cents' ? 'cent' : part}` : many(back === '00' ? front! : n, [one, more])
    })
    .replace(new RegExp(String.raw`(${NUM})\s?€`, 'g'), (_, n: string) => many(n, ['euro', 'euros']))
    .replace(/\b([01]?\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?(?:\s?([ap])(?:m\b|\.m\.))?/gi, (_, h: string, m: string, half?: string) => `${whole(String(Number(h)))}${m === '00' ? (half ? '' : ' o\'clock') : m[0] === '0' ? ` oh ${whole(m[1]!)}` : ` ${whole(m)}`}${half ? ` ${half.toUpperCase()}M` : ''}`)
    .replace(/(?<![\d.,\w])(1[1-9]|20)\d\d(s?)(?!\p{L}|\s?(?:%|°|[kmgt]b\b|[kmc]?m\b|kg\b|ms\b))(?!\d|[.,]\d)/giu, (y: string, _h: string, s: string) => (s ? `${year(y.slice(0, 4))}s`.replace(/ys$/, 'ies') : year(y)))
    .replace(/\b(\d{1,4})(st|nd|rd|th)\b/gi, (_, n: string) => ordinal(n))
    .replace(/\bv?(\d+(?:\.\d+){2,})\b/gi, (_, v: string) => v.split('.').map((p) => whole(p)).join(' point '))
    .replace(new RegExp(String.raw`(${NUM})\s?(?:-|\u2013|\u2014)\s?(?=\d)`, 'g'), '$1 to ')
    .replace(new RegExp(String.raw`(?<![\w.])([-\u2212]?(?:${NUM}))\s?(km\/h|°\s?[cf]|kwh|[kmgt]b|[mg]?hz|ms|sec|min|mph|[mck]m|[mk]g|ml|kw|[%°])(?![\p{L}\d])`, 'giu'), (_, n: string, u: string) => many(n, UNITS[u.toLowerCase().replace(' ', '')]!))
    .replace(new RegExp(String.raw`(?<![\w.])([-\u2212]?(?:${NUM}))\s?(s|h|m|g|l|W|x)(?![\p{L}\d'])`, 'gu'), (_, n: string, u: string) => many(n, UNITS[u.toLowerCase()]!))
    // Names of devices are read in pairs: RTX 5070.
    .replace(/(?<=\b[A-Z]{2,4}[ -]?)[1-9]\d[1-9]\d(?![\d.,]\d)/g, (n) => ` ${year(n)}`)
    .replace(new RegExp(String.raw`(?<![\w.])[-\u2212](?=\d)`, 'g'), 'minus ')
    .replace(new RegExp(NUM, 'g'), (n) => ` ${number(n)} `)
    // A dot, a slash or an underline inside a name: notes.txt, and/or, my_file.
    .replace(/(?<=\p{L})\.(?=\p{L}{2,}\b)(?!\p{L}+\.\p{L}\b)/gu, ' dot ').replace(/(?<=\p{L})_+(?=\p{L})/gu, ' ').replace(/\b(and|he|she|his)\/(or|she|he|her)\b/gi, '$1 or $2')
    .replace(/[&+=@#%<>×÷±≈→/°]/g, (s) => ` ${SIGNS[s]!} `).replace(/\band or or\b/gi, 'and or')
    .replace(/\s(?:-+|\u2013|\u2014)\s|\s?\u2014\s?|--+/g, ', ').replace(/[*_`~^|\\[\]{}•·]/g, ' ').replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f\u200d]/gu, ' ').replace(/\s+/g, ' ').replace(/ (?=[.,!?;:])/g, '').trim()
}

/** From words to sounds. */
export class Sounds {
  #lists: Lists
  #british: boolean
  constructor(lists: Lists, british = false) { this.#lists = lists; this.#british = british }

  /** The sounds of a text, with its pauses. */
  of(text: string): string {
    const parts = spell(text).match(/\p{L}+(?:'\p{L}+)*'?(?:\.\p{L}(?:\.|\b))*|[.,!?;:…"()]/gu) ?? []
    // From the end to the beginning: how "the" and "to" sound depends on what follows.
    let out = '', next = ''
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i]!
      if (!/\p{L}/u.test(p)) { out = (/["()]/.test(p) ? '' : p) + (out && !/^[ .,!?;:…]/.test(out) ? ' ' : '') + out; if (/[.,!?;:…]/.test(p)) next = ''; continue }
      const word = this.#word(p, { next, before: (parts[i - 1] ?? '').toLowerCase(), after: (parts[i + 1] ?? '').toLowerCase(), shouted: parts.every((x) => x === x.toUpperCase()) && parts.length > 3 })
      out = word + (out && !/^[ .,!?;:…]/.test(out) ? ' ' : '') + out
      next = word
    }
    return out.replace(/ {2,}/g, ' ').trim()
  }

  #word(word: string, at: { next: string; before: string; after: string; shouted: boolean }): string {
    const low = word.toLowerCase(), vowel = VOWEL.test(at.next)
    if (low === 'the') return vowel ? 'ði' : 'ðə'
    if (low === 'to') return at.next === '' ? 'tu' : vowel ? 'tʊ' : 'tə'
    if (word === 'a' || (word === 'A' && at.next)) return 'ɐ'
    if (low === 'an') return 'ɐn'
    if (word === 'I') return 'ˌI'
    if (low === 'used') return at.after === 'to' && !/^(is|are|was|were|be|been|being|get|got)$/.test(at.before) ? 'jˈust' : 'jˈuzd'
    if (/^\p{L}(\.\p{L})+\.?$/u.test(word)) return this.#letters(word.replace(/\./g, ''))
    const own = Object.hasOwn(OWN, low) ? OWN[low]! : null
    if (own && !this.#british) return own
    // Capitals only: a word such as NASA when the list has it, else letter by letter. In a shouted sentence they are ordinary words.
    if (word.length > 1 && word === word.toUpperCase() && !at.shouted) {
      const e = this.#lists.checked[word]
      if (typeof e === 'string') return e
      if (word.length <= 5 && (e !== undefined || word.length <= 3 || this.#listed(low, at) === null) && !(low in this.#lists.checked && word.length > 3)) return this.#letters(word)
    }
    // GPUs, PDFs
    if (/^\p{Lu}{2,5}'?s$/u.test(word)) return plural(this.#word(word.replace(/'?s$/, ''), at))
    // txt, md: nobody can say these.
    if (word.length > 1 && !/[aeiouy]/.test(low.normalize('NFD')) && !(low in this.#lists.checked)) return this.#letters(word)
    const known = this.#known(word, at) ?? this.#known(low, at)
    if (known) return known
    // camelCase
    const humps = word.match(/\p{Lu}+(?!\p{Ll})|\p{Lu}?\p{Ll}+/gu) ?? []
    if (humps.length > 1 && humps.every((h) => h.length > 1)) return humps.map((h) => this.#word(h, at)).join(' ')
    return this.#joined(low, at) ?? own ?? guess(low)
  }
  #letters(word: string): string {
    const all = [...word.toUpperCase()].map((c) => { const e = this.#lists.checked[c]; return typeof e === 'string' ? e : guess(c) })
    return all.map((s, i) => (i === all.length - 1 ? s : s.replace('ˈ', 'ˌ'))).join('')
  }
  #listed(word: string, at: { next: string; before: string }): string | null {
    const has = (l: Record<string, Entry>, w: string): Entry | undefined => (Object.hasOwn(l, w) ? l[w] : undefined)
    const e = has(this.#lists.checked, word) ?? has(this.#lists.checked, word[0]!.toUpperCase() + word.slice(1)) ?? has(this.#lists.larger, word) ?? has(this.#lists.larger, word[0]!.toUpperCase() + word.slice(1))
    if (e === undefined || typeof e === 'string') return e ?? null
    if (e.VBD && DONE.has(at.before)) return e.VBD
    if (e.VERB && ACTS.has(at.before)) return e.VERB
    return (at.next === '' ? e.None : null) ?? e.DEFAULT ?? null
  }
  /** The word itself, or a known one with an ending. */
  #known(word: string, at: { next: string; before: string }): string | null {
    const own = (w: string): string | null => {
      if (this.#british) return this.#listed(w, at)
      return Object.hasOwn(OWN, w.toLowerCase()) ? OWN[w.toLowerCase()]! : this.#listed(w, at)
    }
    const straight = own(word)
    if (straight) return straight
    const try_ = (ending: RegExp, stems: string[], add: (s: string) => string): string | null => { if (ending.test(word)) for (const x of stems) { const s = x.length > 1 ? own(x) : null; if (s) return add(s) } return null }
    const cut = (n: number): string => word.slice(0, -n)
    return try_(/'s$|s'$/, [cut(2), cut(1)], plural)
      ?? try_(/[^s]s$/, [cut(1), ...(word.endsWith('es') ? [cut(2)] : []), ...(word.endsWith('ies') ? [`${cut(3)}y`] : [])], plural)
      ?? try_(/ed$/, [cut(1), cut(2), ...(word.endsWith('ied') ? [`${cut(3)}y`] : []), ...(/(.)\1ed$/.test(word) ? [cut(3)] : [])], past)
      ?? try_(/ing$/, [cut(3), `${cut(3)}e`, ...(/(.)\1ing$/.test(word) ? [cut(4)] : [])], (s) => (/[AIOWYaiuæɑɔəɛɜɪʊʌɹ]t$/.test(s) ? `${s.slice(0, -1)}ɾ` : s) + 'ɪŋ')
      ?? try_(/ly$/, [cut(2)], (s) => `${s}li`)
      ?? try_(/^(un|re)./, [word.slice(2)], (s) => (word.startsWith('un') ? 'ˌʌn' : 'ɹˌi') + s)
      ?? try_(/er$/, [cut(1), cut(2)], (s) => `${s}əɹ`)
  }
  /** Two known words written as one: "lighthouse". */
  #joined(word: string, at: { next: string; before: string }): string | null {
    if (word.length < 7) return null
    for (let i = word.length - 3; i >= 3; i--) { const a = this.#listed(word.slice(0, i), at), b = this.#listed(word.slice(i), at); if (a?.includes('ˈ') && b?.includes('ˈ')) return a + b.replace('ˈ', 'ˌ') }
    return null
  }
}
const plural = (s: string): string => s + (/[ptkfθ]$/.test(s) ? 's' : /[szʃʒʧʤ]$/.test(s) ? 'ᵻz' : 'z')
const past = (s: string): string => (/[pkfθʃsʧ]$/.test(s) ? `${s}t` : /[AIOWYaiuæɑɔəɛɜɪʊʌɹ]t$/.test(s) ? `${s.slice(0, -1)}ɾᵻd` : /[td]$/.test(s) ? `${s}ᵻd` : `${s}d`)
