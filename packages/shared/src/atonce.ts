/** Easy requests the app answers itself, without a model. Only when the whole message is that one wish: in doubt null, and the model reads it. English only. */
import type { LiveValue } from './live.ts'
import { ACCENTS, GROUNDS } from './theme.ts'

export interface AtOnce {
  /** What it was, for the log and the tests. */
  kind: 'time' | 'date' | 'sum' | 'convert' | 'computer' | 'timer' | 'remind' | 'words' | 'theme' | 'quiet'
  /** The tool the app calls. Missing: the answer needs none. */
  tool?: { name: 'computer_now' | 'remind_me' | 'change_app'; input: Record<string, unknown> }
  /** The whole answer for the user, in the language of the request. `output`: what the tool gave back, '' without one. */
  says: (output: string) => string
}
interface Asked { now: Date; /** Something was said in this chat before. */ amid: boolean }

const LEAD = /^(?:(?:hey|hi|hello|ok|okay|so|well|please|pls|and|now|can you|could you|would you|will you|can u|i want you to|i would like you to|i'd like you to)\b[,!]?\s+)+/i
const TAIL = /(?:[,\s]+(?:please|pls|thanks|thank you|for me))+$/i

/** The message without the noise of speech. Null: more than one sentence, or too much to be a simple wish. */
function said(text: string): string | null {
  let s = text.replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
  if (s.length > 160) return null
  s = s.replace(/\b([ap])\.m\.?/gi, '$1m').replace(/(^|[\s,])(?:u+m+|u+h+m*|erm+|hmm+)\b[,.]?/gi, '$1').replace(/\s+/g, ' ').trim()
  s = s.replace(/[\s.?!]+$/, '')
  if (/[.?!;]\s+\S/.test(s)) return null
  return s.replace(LEAD, '').replace(TAIL, '').replace(LEAD, '').trim()
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const two = (n: number): string => String(n).padStart(2, '0')

const TIME = /^(?:(?:tell me |do you know )?what(?:'s| is) the (?:current )?time|what time is it|(?:tell me |do you know )what time it is|do you (?:have|know) the time|(?:tell|give) me the (?:current )?time|(?:the )?current time)(?: right now| now)?$/i
const DATE = /^(?:(?:tell me |do you know )?what(?:'s| is) (?:the date(?: today| of today)?|today's date|the day today)|what (?:date|day|day of the week) is (?:it(?: today)?|today)|(?:tell me |do you know )what (?:date|day) it is(?: today)?|(?:tell|give) me (?:today's date|the date(?: today)?)|today's date)$/i

// ---- numbers, kept as exact fractions ----
type Frac = { n: bigint; d: bigint }
const gcd = (a: bigint, b: bigint): bigint => { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a }
const frac = (n: bigint, d = 1n): Frac => { const g = gcd(n, d) || 1n, sign = d < 0n ? -1n : 1n; return { n: (sign * n) / g, d: (sign * d) / g } }
const decimal = (t: string): Frac => { const [whole, part = ''] = t.split('.'); return frac(BigInt(whole + part), 10n ** BigInt(part.length)) }
const add = (a: Frac, b: Frac): Frac => frac(a.n * b.d + b.n * a.d, a.d * b.d)
const sub = (a: Frac, b: Frac): Frac => add(a, { n: -b.n, d: b.d })
const mul = (a: Frac, b: Frac): Frac => frac(a.n * b.n, a.d * b.d)
const div = (a: Frac, b: Frac): Frac => frac(a.n * b.d, a.d * b.n)

/** As a decimal with at most `digits` significant digits. Null: too large to write that way. */
function written(x: Frac, digits: number): { text: string; exact: boolean } | null {
  if (x.n === 0n) return { text: '0', exact: true }
  const n = x.n < 0n ? -x.n : x.n, whole = n / x.d
  if (whole >= 10n ** 15n) return null
  let places: number
  if (whole > 0n) places = Math.max(0, digits - String(whole).length)
  else { let zeros = 0; while (n * 10n ** BigInt(zeros + 1) < x.d) zeros++; if (zeros > 20) return null; places = zeros + digits }
  const scale = 10n ** BigInt(places), rounded = (n * scale * 2n + x.d) / (x.d * 2n), exact = rounded * x.d === n * scale
  let text = String(rounded).padStart(places + 1, '0')
  if (places) text = `${text.slice(0, -places)}.${text.slice(-places)}`.replace(/\.?0+$/, '')
  return { text: `${x.n < 0n ? '-' : ''}${text}`, exact }
}

const WORDED: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
}
const NUMBER_WORD = Object.keys(WORDED).join('|')
/** "twenty five" is left to the model, so it is not read as two numbers. */
const digitsFor = (s: string): string => s.replace(new RegExp(`\\b(?:${NUMBER_WORD})\\b`, 'gi'), (w) => String(WORDED[w.toLowerCase()]))

// ---- sums ----
const SUM_ASKS = /^(?:what(?:'s| is)|how much is|calculate|compute|work out)\s+/i
const SIGNS: Record<string, string> = { '+': '+', '-': '−', '*': '×', '/': '÷', '@': '% of' }

function sum(s: string): AtOnce | null {
  const asked = SUM_ASKS.test(s)
  let t = s.replace(SUM_ASKS, '').replace(/\s*=\s*$/, '').toLowerCase().replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
  if (t.includes('@') || /(?<![\d.])0\d/.test(t) || /\d-\d+-\d/.test(t) || /\d\/\d+\/\d/.test(t) || /^(?:24\/7|9\/11|50\/50)$/.test(t)) return null
  // Without a question, "10-20", "4x4" and "24/12" are a range, a car and a date.
  if (!asked && /\d[-\/x]\d/.test(t)) return null
  t = digitsFor(t).replace(/\s*(?:%|\bper ?cent\b)\s*of\b/g, ' @ ').replace(/\bmultiplied by\b|\btimes\b|×|(?<=[\d)] ?)x(?= ?[\d(])/g, '*')
    .replace(/\bdivided by\b|÷/g, '/').replace(/\bplus\b/g, '+').replace(/\bminus\b|−/g, '-')
  const tokens = t.match(/\d+(?:\.\d+)?|[-+*/()@]|\S/g) ?? []
  if (tokens.length > 40) return null
  let at = 0, operators = 0, bad = false
  const shown: string[] = []
  const take = (): string => tokens[at++]!
  const value = (depth: number): Frac => {
    const token = tokens[at]
    if (depth > 8) bad = true
    else if (token === '-') { at++; shown.push('−'); const v = value(depth + 1); return { n: -v.n, d: v.d } }
    else if (token === '(') { at++; shown.push('('); const v = expression(depth + 1); if (tokens[at] === ')') { at++; shown.push(')') } else bad = true; return v }
    else if (token && /^\d/.test(token) && token.length <= 16) { at++; shown.push(token); return decimal(token) }
    bad = true
    return frac(0n)
  }
  const term = (depth: number): Frac => {
    let left = value(depth)
    while (!bad && ['*', '/', '@'].includes(tokens[at]!)) {
      const op = take(); operators++; shown.push(SIGNS[op]!)
      const right = value(depth)
      if (op === '/' && right.n === 0n) bad = true
      else left = op === '*' ? mul(left, right) : op === '/' ? div(left, right) : div(mul(left, right), frac(100n))
    }
    return left
  }
  const expression = (depth: number): Frac => {
    let left = term(depth)
    while (!bad && (tokens[at] === '+' || tokens[at] === '-')) {
      const op = take(); operators++; shown.push(SIGNS[op]!)
      left = op === '+' ? add(left, term(depth)) : sub(left, term(depth))
    }
    return left
  }
  const result = expression(0)
  if (bad || at !== tokens.length || !operators) return null
  const out = written(result, 12)
  if (!out || (result.d === 1n && out.text.replace('-', '').length > 12)) return null
  const line = shown.join(' ').replace(/\( /g, '(').replace(/ \)/g, ')').replace(/(^|[(×÷+−] )− /g, '$1−').replace(/^− /, '−').replace(/ % of/g, '% of')
  return { kind: 'sum', says: () => `${line} ${out.exact ? '=' : '≈'} ${out.text}` }
}

// ---- units ----
type Measure = 'length' | 'weight' | 'volume' | 'speed' | 'temperature'
/** How much of the base unit one is: metres, kilograms, litres, metres per second. */
interface Unit { kind: Measure; by: Frac; one: string; many: string; is: string }
const unit = (kind: Measure, by: string | Frac, one: string, many: string, is: string): Unit => ({ kind, by: typeof by === 'string' ? decimal(by) : by, one, many, is })
const UNITS: Unit[] = [
  unit('length', '0.001', 'mm', 'mm', 'mm|millimet(?:re|er)s?'), unit('length', '0.01', 'cm', 'cm', 'cm|centimet(?:re|er)s?'), unit('length', '1', 'm', 'm', 'm|met(?:re|er)s?'),
  unit('length', '1000', 'km', 'km', 'kms?|kilomet(?:re|er)s?'), unit('length', '0.0254', 'inch', 'inches', 'inch(?:es)?'), unit('length', '0.3048', 'foot', 'feet', 'ft|foot|feet'),
  unit('length', '0.9144', 'yard', 'yards', 'yards?|yd'), unit('length', '1609.344', 'mile', 'miles', 'miles?|mi'),
  unit('weight', '0.000001', 'mg', 'mg', 'mg|milligrams?'), unit('weight', '0.001', 'g', 'g', 'g|grams?'), unit('weight', '1', 'kg', 'kg', 'kgs?|kilos?|kilograms?'),
  unit('weight', '1000', 'tonne', 'tonnes', 'tonnes?|metric tons?'), unit('weight', '0.028349523125', 'ounce', 'ounces', 'oz|ounces?'), unit('weight', '0.45359237', 'pound', 'pounds', 'lbs?|pounds?'),
  unit('weight', '6.35029318', 'stone', 'stone', 'stones?'),
  unit('volume', '0.001', 'ml', 'ml', 'ml|millilit(?:re|er)s?'), unit('volume', '1', 'litre', 'litres', 'l|lit(?:re|er)s?'), unit('volume', '3.785411784', 'US gallon', 'US gallons', '(?:us )?gallons?'),
  unit('volume', '0.473176473', 'US pint', 'US pints', 'us pints?'), unit('volume', '0.2365882365', 'US cup', 'US cups', '(?:us )?cups?'),
  unit('speed', frac(5n, 18n), 'km/h', 'km/h', 'km/h|kmh|kph|kilomet(?:re|er)s (?:per|an) hour'), unit('speed', '0.44704', 'mph', 'mph', 'mph|miles (?:per|an) hour'),
  unit('speed', '1', 'm/s', 'm/s', 'm/s|met(?:re|er)s (?:per|a) second'), unit('speed', frac(1852n, 3600n), 'knot', 'knots', 'knots?'),
  unit('temperature', '1', '°C', '°C', '(?:°|degrees? )?(?:c|celsius|centigrade)'), unit('temperature', '1', '°F', '°F', '(?:°|degrees? )?(?:f|fahrenheit)'), unit('temperature', '1', 'K', 'K', 'kelvin'),
]
const UNIT = UNITS.map((u) => u.is).join('|')
const unitOf = (word: string): Unit => UNITS.find((u) => new RegExp(`^(?:${u.is})$`, 'i').test(word))!
const AMOUNT = '-?\\d+(?:\\.\\d+)?|an?'
const TO = new RegExp(`^(?:(?:convert|what(?:'s| is)|how much is) )?(${AMOUNT}) ?(${UNIT}) (?:in|to|into) (${UNIT})$`, 'i')
const HOW_MANY = new RegExp(`^how (?:many|much) (${UNIT}) (?:(?:(?:is|are)(?: there)? )?in |is |are )(${AMOUNT}) ?(${UNIT})$`, 'i')

function convert(s: string): AtOnce | null {
  const t = digitsFor(s).replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
  const to = TO.exec(t), many = to ? null : HOW_MANY.exec(t)
  if (!to && !many) return null
  const amount = to ? to[1]! : many![2]!, from = unitOf(to ? to[2]! : many![3]!), into = unitOf(to ? to[3]! : many![1]!)
  if (from === into || from.kind !== into.kind || amount.length > 15) return null
  if (amount.startsWith('-') && from.kind !== 'temperature') return null
  const x = /^an?$/i.test(amount) ? frac(1n) : amount.startsWith('-') ? sub(frac(0n), decimal(amount.slice(1))) : decimal(amount)
  let result: Frac
  if (from.kind === 'temperature') {
    const c = from.one === '°F' ? mul(sub(x, frac(32n)), frac(5n, 9n)) : from.one === 'K' ? sub(x, decimal('273.15')) : x
    result = into.one === '°F' ? add(mul(c, frac(9n, 5n)), frac(32n)) : into.one === 'K' ? add(c, decimal('273.15')) : c
  } else result = div(mul(x, from.by), into.by)
  // Six digits are plenty, but a large number keeps all that stand before the point.
  const size = result.n < 0n ? -result.n / result.d : result.n / result.d
  const out = written(result, Math.max(6, String(size).length)), start = written(x, 12)
  if (!out || !start) return null
  const name = (value: string, u: Unit): string => `${value}${u.one.startsWith('°') ? '' : ' '}${value === '1' ? u.one : u.many}`
  return { kind: 'convert', says: () => `${name(start.text, from)} ${out.exact ? '=' : '≈'} ${name(out.text, into)}` }
}

// ---- the computer ----
const MY = '(?:my |the )?', HOT = '(?:how (?:hot|warm) is|what(?:\'s| is) the temperature of|what temperature is)', BUSY = 'how (?:busy|loaded) is'
const CARD = '(?:graphics card|gpu|video card)', CPU = '(?:processor|cpu)', DISK = '(?:disk|disc|drive|hard drive|hard disk|ssd)'
const NOW = '(?: right now| now| at the moment| currently)?(?: (?:on|of|in) (?:my|this|the) (?:computer|laptop|pc))?(?: right now| now| at the moment)?'
const asks = (...forms: string[]): RegExp => new RegExp(`^(?:${forms.join('|')})${NOW}$`, 'i')
const COMPUTER: [LiveValue, RegExp][] = [
  ['card_heat', asks(`${HOT} ${MY}${CARD}`, `(?:what(?:'s| is) )?${MY}${CARD} temp(?:erature)?`)],
  ['card_use', asks(`${BUSY} ${MY}${CARD}`, `(?:what(?:'s| is) )?${MY}${CARD} (?:usage|load)`)],
  ['processor_heat', asks(`${HOT} ${MY}${CPU}`, `(?:what(?:'s| is) )?${MY}${CPU} temp(?:erature)?`)],
  ['processor_use', asks(`${BUSY} ${MY}${CPU}`, `(?:what(?:'s| is) )?${MY}${CPU} (?:usage|load)`)],
  ['ram', asks('how much (?:free )?ram (?:is free|is left|is used|is in use|do i have(?: free| left)?|have i got(?: free| left)?|am i using)', 'how much (?:of )?(?:my |the )ram is (?:free|used|in use)', `(?:what(?:'s| is) )?${MY}ram (?:usage|use)`, 'free ram')],
  ['disk', asks(`how full is ${MY}${DISK}`, `how much (?:free )?(?:disk|drive) space (?:is (?:free|left)|do i have(?: free| left)?|have i got(?: left)?)`, `how much (?:space|room) is (?:free|left) on ${MY}${DISK}`, `how much (?:space|room) do i have (?:free |left )?on ${MY}${DISK}`, '(?:free )?disk space')],
  ['battery', asks('(?:my )?battery(?: level| status)?', `how(?:'s| is) ${MY}battery(?: doing)?`, 'how much battery (?:is left|do i have(?: left)?|have i got(?: left)?)', `what(?:'s| is) ${MY}battery (?:at|level)`, 'how full is (?:my |the )?battery')],
]

const READ: [RegExp, (m: RegExpExecArray) => string][] = [
  [/^Graphics card: (\d+) °C$/, (m) => `The graphics card is at ${m[1]} °C.`],
  [/^Card load: (\d+)%$/, (m) => `The graphics card is ${m[1]}% busy.`],
  [/^Processor load: (\d+)%$/, (m) => `The processor is ${m[1]}% busy.`],
  [/^Processor temperature: (\d+) °C$/, (m) => `The processor is at ${m[1]} °C.`],
  // Whoever asks what is free and whoever asks what is used both find it here.
  [/^RAM: ([\d.]+) (\w+) of ([\d.]+) (\w+)$/, (m) => (m[2] === m[4] ? `${String(Math.round((Number(m[3]) - Number(m[1])) * 10) / 10)} ${m[4]} RAM is free, and ${m[1]} of ${m[3]} ${m[4]} is in use.` : `${m[1]} ${m[2]} of ${m[3]} ${m[4]} RAM is in use.`)],
  [/^Disk: (.+) left of (.+)$/, (m) => `The disk has ${m[1]} free of ${m[2]}.`],
  [/^Battery: (\d+)%$/, (m) => `The battery is at ${m[1]}%.`],
]
function reading(output: string): string {
  // The line that asks the model to offer a view beside the chat is not for the user.
  const lines = output.split('\n').filter((l) => !l.startsWith('If the user may want'))
  const read = lines.map((l) => { for (const [form, say] of READ) { const m = form.exec(l); if (m) return say(m) } return null })
  return read.every((r) => r !== null) ? read.join('\n') : lines.join('\n')
}
function computer(s: string): AtOnce | null {
  const found = COMPUTER.find(([, form]) => form.test(s))
  return found ? { kind: 'computer', tool: { name: 'computer_now', input: { what: [found[0]] } }, says: reading } : null
}

// ---- timers and reminders ----
const SPAN = `(\\d+(?:\\.\\d+)?|an?|half an|${NUMBER_WORD}) (seconds?|secs?|minutes?|mins?|hours?|hrs?)`
/** A length of time in minutes, as it was said. Null when it makes no sense. */
function minutes(amount: string, of: string): number | null {
  const a = amount.toLowerCase(), n = a === 'half an' ? 0.5 : a === 'a' || a === 'an' ? 1 : WORDED[a] ?? Number(a)
  const result = /^s/i.test(of) ? n / 60 : /^h/i.test(of) ? n * 60 : n
  return result >= 0.1 && result <= 10_080 ? result : null
}
const spoken = (amount: string, of: string): string => {
  const word = /^h/i.test(of) ? 'hour' : /^s/i.test(of) ? 'second' : 'minute', a = amount.toLowerCase()
  return a === 'half an' ? 'half an hour' : a === 'a' || a === 'an' ? `1 ${word}` : `${WORDED[a] ?? a} ${word}${(WORDED[a] ?? Number(a)) === 1 ? '' : 's'}`
}
const SET = '(?:(?:set|start|make|create)(?: me)? )?'
const TIMER_FOR = new RegExp(`^${SET}(?:an? )?timer (?:for|of) ${SPAN}$`, 'i')
const TIMER_OF = new RegExp(`^${SET}an? (\\d+(?:\\.\\d+)?|${NUMBER_WORD}) (second|minute|hour) timer$`, 'i')

/** `said`: the whole sentence that confirms it. Anything the tool says otherwise is passed on. */
const set = (output: string, sentence: string): string => (output.startsWith('Set: ') ? sentence : output)

function timer(s: string): AtOnce | null {
  const t = s.replace(/(\d)-(?=second|minute|hour)/gi, '$1 ')
  const m = TIMER_FOR.exec(t) ?? TIMER_OF.exec(t)
  const long = m && minutes(m[1]!, m[2]!)
  if (!m || !long) return null
  const length = spoken(m[1]!, m[2]!)
  return { kind: 'timer', tool: { name: 'remind_me', input: { text: `Timer: ${length}`, in_minutes: long } }, says: (o) => set(o, `Timer set for ${length}.`) }
}

const CLOCK = '(?:noon|\\d{1,2}(?:[:.]\\d{2})?(?: ?[ap]m)?(?: in the (?:morning|afternoon|evening)| at night)?)'
const WHEN = `(?:in ${SPAN}|(?:(today|tomorrow) )?at (${CLOCK})(?: (today|tomorrow))?)`
const WHEN_FIRST = new RegExp(`^(?:remind me ${WHEN},? (?:to|that|about) (.+)|${WHEN},? remind me (?:to|that|about) (.+))$`, 'i')
const WHEN_LAST = new RegExp(`^remind me (?:to|that|about) (.+?) ${WHEN}$`, 'i')

/** The time of day as 24 hours. Null when it could be morning or evening. */
function clock(t: string, tomorrow: boolean): string | null {
  if (/^noon$/i.test(t)) return '12:00'
  const m = /^(\d{1,2})(?:[:.](\d{2}))?(?: ?([ap]m))?(?: in the (morning|afternoon|evening)| (at night))?$/i.exec(t)!
  const [, h, min, half, part, night] = m
  let hour = Number(h)
  if (hour > 23 || Number(min ?? 0) > 59 || (half && (part || night))) return null
  const pm = half?.toLowerCase() === 'pm' || /afternoon|evening/i.test(part ?? '') || Boolean(night)
  const am = half?.toLowerCase() === 'am' || part?.toLowerCase() === 'morning'
  if (am || pm) {
    if (hour < 1 || hour > 12 || (night && (hour < 6 || hour > 11))) return null
    hour = (hour % 12) + (pm ? 12 : 0)
  } else if (hour >= 1 && hour <= 12 && !h!.startsWith('0') && !(tomorrow && min)) return null
  return `${two(hour)}:${min ?? '00'}`
}
/** What can't be in the words of one reminder: a second wish, another time, or something that only the chat knows. */
const NOT_ONE = /\b(?:and (?:also|then|remind|set|open|make|show|tell|change|switch|turn|start|search|create|send)|then|also remind|sometime|some time|later|soon|every|daily|weekly|tonight|today|tomorrow|next (?:week|month|year|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|on (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)|in (?:\d+|an?|half an) (?:seconds?|minutes?|mins?|hours?|days?|weeks?)|at (?:\d+|noon|midnight))\b/i
/** A second time in the words, however it is said: "call Sam and text Jo in twenty minutes" are two reminders. */
const ANOTHER = new RegExp(`\\b(?:in|after|for) ${SPAN}\\b|\\bat ${CLOCK}(?!\\w)|\\bat (?:${NUMBER_WORD})\\b`, 'i')
const UNNAMED = /^(?:it|that|this|them|something)$|\b(?:do|about|for) (?:it|that|this)$/i

function remind(s: string, now: Date): AtOnce | null {
  let span: string | undefined, of: string | undefined, day: string | undefined, at: string | undefined, what: string
  const first = WHEN_FIRST.exec(s)
  if (first) {
    const g = first.slice(1), start = g[5] !== undefined ? 0 : 6
    ;[span, of] = [g[start], g[start + 1]]; day = g[start + 2] ?? g[start + 4]; at = g[start + 3]; what = g[start + 5]!
    if (g[start + 2] && g[start + 4]) return null
  } else {
    const last = WHEN_LAST.exec(s)
    if (!last) return null
    const g = last.slice(1)
    what = g[0]!; [span, of] = [g[1], g[2]]; day = g[3] ?? g[5]; at = g[4]
    if (g[3] && g[5]) return null
  }
  if (NOT_ONE.test(what) || ANOTHER.test(what) || UNNAMED.test(what.trim()) || what.length > 300) return null
  const text = what.trim().replace(/^./, (c) => c.toUpperCase())
  let input: Record<string, unknown>, when: string
  if (span) {
    const long = minutes(span, of!)
    if (!long) return null
    input = { text, in_minutes: long }; when = `in ${spoken(span, of!)}`
  } else {
    const d = day?.toLowerCase(), time = clock(at!, d === 'tomorrow')
    // A time that has passed today is left to the model.
    if (!time || (d === 'today' && time <= `${two(now.getHours())}:${two(now.getMinutes())}`)) return null
    input = { text, time, ...(d ? { day: d } : {}) }
    when = `${d ? `${d} ` : ''}at ${time}`
  }
  return { kind: 'remind', tool: { name: 'remind_me', input }, says: (o) => set(o, `I'll remind you ${when}: ${text}`) }
}

// ---- the look and quiet time ----
/** What the change tool answers, turned to the user. What it could not do is passed on. */
const changed = (output: string, sentence: string): string => {
  if (!output.startsWith('Changed: ')) return output
  const held = / Tell the user: (.+)$/s.exec(output)?.[1]
  return held ? `${sentence} ${held}` : sentence
}
const change = (kind: AtOnce['kind'], key: string, value: string | number, sentence: string): AtOnce =>
  ({ kind, tool: { name: 'change_app', input: { changes: [{ key, value }] } }, says: (o) => changed(o, sentence) })

const DO = '(?:(?:make|set|change|switch|turn|use)(?: to)? )?'
const SIZE = '(largest|large|usual|small)'
const TEXT = '(?:text|words|font|letters)'
const SIZED = [
  new RegExp(`^${DO}(?:(?:the|a) )?${SIZE} ${TEXT}(?: size)?$`, 'i'),
  new RegExp(`^${DO}(?:the )?(?:${TEXT}(?: size)?|size of the ${TEXT}) (?:to )?${SIZE}$`, 'i'),
]
/** In the middle of a chat "use a light background" can be about a slide or a page they work on, so there it has to name the app. */
const NAMES_APP = /\b(?:app|app's|peruere|this window)\b/i
const OF_APP = /\s+(?:of|in|for) (?:the |this )?app\b|(?<=^|\s)(?:the |this )?app's\s+(?=background|text|font|words|letters)/gi
function words(whole: string, amid: boolean): AtOnce | null {
  if (amid && !NAMES_APP.test(whole)) return null
  const s = whole.replace(OF_APP, '').trim()
  const size = (SIZED[0]!.exec(s) ?? SIZED[1]!.exec(s))?.[1]?.toLowerCase()
  return size ? change('words', 'theme.words', size, `The text is ${size} now.`) : null
}

const PLAIN: Record<string, keyof typeof ACCENTS> = { red: 'crimson', blue: 'lapis', green: 'laurel', gold: 'gold', purple: 'tyrian', orange: 'ember', pink: 'rose', grey: 'ash', gray: 'ash' }
const COLOUR = `(${[...Object.keys(PLAIN), ...Object.keys(ACCENTS)].join('|')})`
const COLOURED = '(?:(?:the )?app(?:\'s)? (?:(?:accent |theme )?colou?r )?|(?:the )?(?:accent|theme|app)(?: colou?r)? |(?:the )?colou?r of the app )'
const ACCENT = [
  new RegExp(`^(?:make|turn|paint|colou?r) ${COLOURED}(?:to |into )?${COLOUR}$`, 'i'),
  new RegExp(`^(?:change|set|switch) ${COLOURED}to ${COLOUR}$`, 'i'),
  new RegExp(`^use ${COLOUR} as the (?:accent|theme|app) colou?r$`, 'i'),
]
/** "Make it blue" can be about something that was talked about. */
const IT = new RegExp(`^make it ${COLOUR}$`, 'i')
const GROUND = [
  new RegExp(`^${DO}(?:(?:a|the) )?(black|light) background$`, 'i'),
  new RegExp(`^(?:make|set|change|switch|turn) (?:the )?background (?:to )?(black|light)$`, 'i'),
]
function theme(s: string, amid: boolean): AtOnce | null {
  if (amid && !NAMES_APP.test(s)) return null
  const colour = (ACCENT.map((form) => form.exec(s)).find(Boolean) ?? (amid ? null : IT.exec(s)))?.[1]?.toLowerCase()
  if (colour) {
    const id = PLAIN[colour] ?? (colour as keyof typeof ACCENTS)
    return change('theme', 'theme.accent', id, `The colour of the app is ${ACCENTS[id].name} now.`)
  }
  const bare = s.replace(OF_APP, '').trim(), ground = (GROUND[0]!.exec(bare) ?? GROUND[1]!.exec(bare))?.[1]?.toLowerCase()
  if (!ground) return null
  const id = ground === 'light' ? 'marble' : 'black'
  return change('theme', 'theme.ground', id, `The background is ${GROUNDS[id].name} now.`)
}

const QUIET_ON = new RegExp(`^(?:(?:turn on |switch on |start |set |enable )?(?:do not disturb|quiet time)(?: mode)?(?: on)?|(?:do not|don't) disturb me) for ${SPAN}$`, 'i')
const QUIET_OFF = /^(?:(?:turn|switch) off (?:quiet time|do not disturb)|(?:turn|switch) (?:quiet time|do not disturb) off|(?:end|stop|disable|cancel) (?:quiet time|do not disturb)|(?:quiet time|do not disturb) off)$/i

function quiet(s: string): AtOnce | null {
  if (QUIET_OFF.test(s)) return change('quiet', 'quiet_time', 0, 'Quiet time is off.')
  const m = QUIET_ON.exec(s), long = m && minutes(m[1]!, m[2]!)
  if (!m || !long || !Number.isInteger(long)) return null
  return change('quiet', 'quiet_time', long, `Quiet time is on for ${spoken(m[1]!, m[2]!)}.`)
}

export function atOnce(text: string, o: Asked): AtOnce | null {
  const s = said(text)
  if (!s) return null
  const { now } = o
  if (TIME.test(s)) return { kind: 'time', says: () => `It is ${two(now.getHours())}:${two(now.getMinutes())}.` }
  if (DATE.test(s)) return { kind: 'date', says: () => `Today is ${DAYS[now.getDay()]}, ${now.getDate()} ${MONTHS[now.getMonth()]} ${now.getFullYear()}.` }
  return sum(s) ?? convert(s) ?? computer(s) ?? timer(s) ?? remind(s, now) ?? words(s, o.amid) ?? theme(s, o.amid) ?? quiet(s)
}
