/** Names of countries and currencies in a question, in the languages the app hears most. The lists come with Node, so nothing is kept by hand but nicknames. */
const LANGUAGES = ['en', 'fr', 'de', 'es', 'it', 'pt']
const flat = (s: string): string => s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[’']/g, ' ').replace(/\s+/g, ' ').trim()
/** Only names that are written the same way in the question count, the longest first. */
interface Names { by: Map<string, string>; find: RegExp }
function names(all: Iterable<readonly [string, string]>): Names {
  const by = new Map<string, string>()
  for (const [name, code] of all) { const n = flat(name); if ((n.length > 2 || n === 'uk') && !by.has(n)) by.set(n, code) }
  return { by, find: new RegExp(`(?<![\\p{L}\\p{N}])(?:${[...by.keys()].sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?![\\p{L}\\p{N}])`, 'gu') }
}
let countries: Names | undefined, currencies: Names | undefined
const NICK: [string, string][] = [['usa', 'US'], ['america', 'US'], ['uk', 'GB'], ['britain', 'GB'], ['great britain', 'GB'], ['england', 'GB'], ['holland', 'NL'], ['turkey', 'TR'], ['czech republic', 'CZ'], ['ivory coast', 'CI'], ['south korea', 'KR'], ['uae', 'AE'], ['hong kong', 'HK']]
function regions(): Names {
  const say = LANGUAGES.map((l) => new Intl.DisplayNames([l], { type: 'region', fallback: 'none' })), all: [string, string][] = [...NICK], A = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ']
  // Codes that stand for no country, and old ones, which `Intl.Locale` turns into the new ones.
  for (const code of A.flatMap((a) => A.map((b) => a + b))) {
    if (/^(?:E[UZ]|UN|X.|Z[Z]|Q[M-Z]|A[A])$/.test(code) || new Intl.Locale(`und-${code}`).region !== code) continue
    for (const s of say) { const n = s.of(code); if (n) all.push([n, code]) }
  }
  return names(all)
}
/** The countries of a question by their two letters, in their order, and the question without them. */
export function countriesIn(question: string): { codes: string[]; rest: string } {
  const { by, find } = countries ??= regions(), q = flat(question)
  return { codes: [...new Set([...q.matchAll(find)].map((m) => by.get(m[0])!))], rest: q.replace(find, ' ').replace(/\s+/g, ' ').trim() }
}

const PLAIN: [string, string][] = [
  ['euro', 'EUR'], ['euros', 'EUR'], ['dollar', 'USD'], ['dollars', 'USD'], ['us dollar', 'USD'], ['us dollars', 'USD'], ['american dollars', 'USD'], ['bucks', 'USD'], ['pound', 'GBP'], ['pounds', 'GBP'], ['sterling', 'GBP'], ['pfund', 'GBP'], ['livres sterling', 'GBP'], ['yen', 'JPY'], ['yuan', 'CNY'], ['renminbi', 'CNY'], ['rupees', 'INR'], ['francs', 'CHF'], ['franken', 'CHF'], ['rubles', 'RUB'], ['roubles', 'RUB'], ['rubel', 'RUB'], ['zloty', 'PLN'], ['forint', 'HUF'], ['shekel', 'ILS'], ['shekels', 'ILS'], ['baht', 'THB'], ['reais', 'BRL'],
  ['dinars tunisiens', 'TND'], ['dirhams marocains', 'MAD'], ['dinars algeriens', 'DZD'],
]
/** In small letters only those nobody means otherwise: "all", "top" and "try" are codes too. */
const SMALL = ['usd', 'eur', 'gbp', 'jpy', 'chf', 'cny', 'aud', 'nzd', 'tnd', 'dzd', 'inr', 'sek', 'nok', 'dkk', 'pln', 'huf', 'czk', 'brl', 'krw', 'aed', 'sar', 'egp', 'ils', 'zar', 'btc']
const SIGNS: Record<string, string> = { '€': 'EUR', $: 'USD', '£': 'GBP', '¥': 'JPY', '₹': 'INR', '₩': 'KRW', '₽': 'RUB', '₺': 'TRY', '₪': 'ILS' }
function moneys(): Names {
  const all: [string, string][] = [...PLAIN]
  for (const l of LANGUAGES) { const say = new Intl.DisplayNames([l], { type: 'currency', fallback: 'none' }); for (const code of Intl.supportedValuesOf('currency')) { const n = say.of(code); if (n && !/\(/.test(n)) { all.push([n, code]); if (l === 'en') all.push([`${n}s`, code]) } } }
  return names(all)
}
/** "1,000.50", "1.000,50" and "1 000" as a number. */
export function amountOf(s: string): number {
  const t = s.replace(/\s/g, ''), last = Math.max(t.lastIndexOf(','), t.lastIndexOf('.')), both = t.includes(',') && t.includes('.'), sign = t[last]
  if (last < 0) return Number(t)
  // One sign with three digits behind it, or the same sign again, only makes a large number readable.
  if (!both && (t.length - last === 4 || t.indexOf(sign!) !== last) && !t.startsWith('0')) return Number(t.replace(/[.,]/g, ''))
  return Number(`${t.slice(0, last).replace(/[.,]/g, '')}.${t.slice(last + 1)}`)
}
/** What somebody wants to know about money: how much of which, in which others. null when no currency is named. */
export function moneyIn(question: string): { amount: number; from: string; to: string[] } | null {
  const { by, find } = currencies ??= moneys(), codes = new Set(Intl.supportedValuesOf('currency')), q = question.normalize('NFKD').replace(/\p{M}+/gu, ''), low = q.toLowerCase().replace(/[’']/g, ' ')
  const seen = [
    ...[...low.matchAll(find)].map((m) => ({ code: by.get(m[0])!, at: m.index, end: m.index + m[0].length })),
    ...[...q.matchAll(/(?<![\p{L}])[A-Z]{3}(?![\p{L}])/gu)].filter((m) => codes.has(m[0])).map((m) => ({ code: m[0], at: m.index, end: m.index + 3 })),
    ...[...low.matchAll(/(?<![\p{L}])[a-z]{3}(?![\p{L}])/gu)].filter((m) => SMALL.includes(m[0]) && codes.has(m[0].toUpperCase())).map((m) => ({ code: m[0].toUpperCase(), at: m.index, end: m.index + 3 })),
    ...[...q.matchAll(/[€$£¥₹₩₽₺₪]/g)].map((m) => ({ code: SIGNS[m[0]]!, at: m.index, end: m.index + 1 })),
  ].sort((a, b) => a.at - b.at)
  if (!seen.length) return null
  // The number stands right beside what it counts: "100 euros", "€100".
  const n = [...q.matchAll(/\d(?:[\d.,]|\s(?=\d{3}(?!\d)))*/g)].map((m) => { const raw = m[0].replace(/[.,]+$/, ''); return { raw, at: m.index, end: m.index + raw.length } }), pairs = n.flatMap((x) => seen.map((s) => ({ x, s, far: s.at >= x.end ? s.at - x.end : x.at >= s.end ? x.at - s.end : 0 }))).filter((p) => p.far < 4).sort((a, b) => a.far - b.far)
  const amount = pairs[0] ? amountOf(pairs[0].x.raw) : 1, from = pairs[0]?.s.code ?? seen[0]!.code, to = [...new Set(seen.map((s) => s.code))].filter((c) => c !== from)
  return { amount: amount > 0 && amount < 1e15 ? amount : 1, from, to: (to.length ? to : ['EUR', 'USD', 'GBP'].filter((c) => c !== from)).slice(0, 5) }
}
export const moneyName = (code: string): string => new Intl.DisplayNames(['en'], { type: 'currency' }).of(code) ?? code
