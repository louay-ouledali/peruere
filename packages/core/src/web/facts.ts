import { plain } from './entities.ts'

/** What a page says about itself in a form for programs (schema.org as JSON-LD). It is what the site claims, nothing more. */
export interface RecipeFacts { name: string; picture?: string; minutes?: number; serves?: string; stars?: { value: number; of: number; count?: number }; ingredients: string[]; steps: string[]; by?: string }
interface PlaceFacts { name: string; address?: string; hours?: string[]; phone?: string; website?: string }
export interface Facts {
  recipes: RecipeFacts[]
  places: PlaceFacts[]
  products: { name: string; price?: string; stars?: RecipeFacts['stars']; about?: string }[]
  questions: { ask: string; answer: string }[]
  article?: { title?: string; date?: string; /** When it was last changed. */ changed?: string; by?: string; picture?: string; /** The page itself says that it has to be paid. */ paid?: true }
}
type Thing = Record<string, unknown>
const isThing = (v: unknown): v is Thing => !!v && typeof v === 'object' && !Array.isArray(v)
const many = (v: unknown): unknown[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v])
/** Plain words out of whatever stands there. Some sites put HTML into it. */
function words(v: unknown, most = 500): string | undefined {
  const one = many(v)[0], raw = typeof one === 'string' || typeof one === 'number' ? String(one) : isThing(one) ? one['name'] ?? one['@value'] ?? one['text'] : undefined
  if (typeof raw !== 'string') return undefined
  const s = plain(plain(raw.slice(0, 20_000)).replace(/<[^<>]*>/g, ' ')).replace(/\s+/g, ' ').trim()
  return s ? (s.length > most ? `${s.slice(0, most - 1)}…` : s) : undefined
}
function picture(v: unknown): string | undefined {
  for (const p of many(v)) { const a = typeof p === 'string' ? p : isThing(p) ? p['url'] ?? p['contentUrl'] ?? p['@id'] : undefined; if (typeof a === 'string' && a) return a }
  return undefined
}
/** "PT1H30M" as 90. */
export function minutes(v: unknown): number | undefined {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(typeof v === 'string' ? v.trim() : '')
  const n = m ? Math.round(Number(m[1] ?? 0) * 1_440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) + Number(m[4] ?? 0) / 60) : 0
  return n > 0 && n < 100_000 ? n : undefined
}
function stars(v: unknown): RecipeFacts['stars'] {
  const r = many(v)[0]
  if (!isThing(r)) return undefined
  const num = (x: unknown): number => Number(String(many(x)[0] ?? '').replace(',', '.'))
  const value = num(r['ratingValue']), of = num(r['bestRating'] ?? 5) || 5, count = num(r['ratingCount'] ?? r['reviewCount'])
  return value > 0 && value <= of ? { value: Math.round(value * 10) / 10, of, ...(count > 0 ? { count: Math.round(count) } : {}) } : undefined
}
function steps(v: unknown, depth = 0): string[] {
  if (depth > 3) return []
  return many(v).flatMap((s) => (isThing(s) && s['itemListElement'] ? steps(s['itemListElement'], depth + 1) : [words(isThing(s) ? s['text'] ?? s['name'] : s, 1_500)])).filter((s): s is string => !!s).slice(0, 60)
}
const DAYS: Record<string, string> = { Mo: 'Monday', Tu: 'Tuesday', We: 'Wednesday', Th: 'Thursday', Fr: 'Friday', Sa: 'Saturday', Su: 'Sunday' }
function hours(t: Thing): string[] | undefined {
  const out = many(t['openingHoursSpecification']).flatMap((h) => {
    if (!isThing(h) || typeof h['opens'] !== 'string' || typeof h['closes'] !== 'string') return []
    const days = many(h['dayOfWeek']).map((d) => (typeof d === 'string' ? d.replace(/^.*\//, '') : '')).map((d) => DAYS[d] ?? d).filter(Boolean)
    return days.length ? [`${days.length > 2 ? `${days[0]} to ${days.at(-1)}` : days.join(' and ')} ${h['opens'].slice(0, 5)} to ${h['closes'].slice(0, 5)}`] : []
  })
  return out.length ? out.slice(0, 14) : undefined
}
const defined = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T

/** Reads the texts of all JSON-LD scripts of a page. What is broken is passed over. */
export function facts(scripts: string[]): Facts {
  const out: Facts = { recipes: [], places: [], products: [], questions: [] }
  const next: { v: unknown; depth: number }[] = []
  for (const s of scripts.slice(0, 40)) try { next.push({ v: JSON.parse(s.replace(/^\s*(?:<!--|\/\/\s*<!\[CDATA\[|<!\[CDATA\[)|(?:-->|\/\/\s*\]\]>|\]\]>)\s*$/g, '').replace(/[\u0000-\u001f]+/g, ' ')), depth: 0 }) } catch { /* broken by the site */ }
  for (let at = 0; at < next.length && at < 2_000; at++) {
    const { v, depth } = next[at]!
    if (Array.isArray(v)) { if (depth < 6) next.push(...v.slice(0, 300).map((x: unknown) => ({ v: x, depth: depth + 1 }))); continue }
    if (!isThing(v)) continue
    for (const k of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item', 'about']) if (v[k] && depth < 6 && typeof v[k] === 'object') next.push({ v: v[k], depth: depth + 1 })
    const types = many(v['@type']).filter((t): t is string => typeof t === 'string').map((t) => t.replace(/^.*[/:]/, ''))
    const is = (...names: string[]): boolean => types.some((t) => names.includes(t))
    const name = words(v['name'] ?? v['headline'], 200)
    if (is('Recipe') && name && out.recipes.length < 5) {
      const both = (minutes(v['prepTime']) ?? 0) + (minutes(v['cookTime']) ?? 0)
      const serves = words(many(v['recipeYield']).toSorted((a, b) => String(b).length - String(a).length), 60)
      out.recipes.push(defined({ name, picture: picture(v['image']), minutes: minutes(v['totalTime']) ?? (both || undefined), serves: serves && /^\d+$/.test(serves) ? `${serves} ${serves === '1' ? 'person' : 'people'}` : serves, stars: stars(v['aggregateRating']), ingredients: many(v['recipeIngredient'] ?? v['ingredients']).map((i) => words(i, 200)).filter((i): i is string => !!i).slice(0, 60), steps: steps(v['recipeInstructions']), by: words(v['author'], 100) }))
    } else if (is('Question') && name) {
      const answer = words(isThing(many(v['acceptedAnswer'])[0]) ? (many(v['acceptedAnswer'])[0] as Thing)['text'] : undefined, 1_500)
      if (answer && out.questions.length < 30) out.questions.push({ ask: name, answer })
    } else if (is('Product') && name && out.products.length < 10) {
      const offer = many(v['offers'])[0], price = isThing(offer) ? words(offer['price'] ?? offer['lowPrice'], 30) : undefined
      out.products.push(defined({ name, price: price && isThing(offer) ? [price, words(offer['priceCurrency'], 5)].filter(Boolean).join(' ') : undefined, stars: stars(v['aggregateRating']), about: words(v['description'], 600) }))
    } else if (is('Article', 'NewsArticle', 'BlogPosting', 'TechArticle', 'ReportageNewsArticle', 'ScholarlyArticle', 'WebPage')) {
      const a = defined({ title: name, date: day(words(v['datePublished'] ?? v['dateModified'], 40)), changed: day(words(v['dateModified'], 40)), by: words(v['author'], 100), picture: picture(v['image']), paid: /^false$/i.test(String(v['isAccessibleForFree'])) ? true as const : undefined })
      // The article itself knows more than the page around it.
      out.article = is('WebPage') ? { ...a, ...out.article } : { ...out.article, ...a }
    } else if (name && isThing(many(v['address'])[0]) && !is('Person', 'Organization', 'NewsMediaOrganization', 'JobPosting', 'WebSite')) {
      const a = many(v['address'])[0] as Thing
      if (out.places.length < 10) out.places.push(defined({ name, address: ['streetAddress', 'postalCode', 'addressLocality', 'addressCountry'].map((k) => words(a[k], 100)).filter(Boolean).join(', ') || undefined, hours: hours(v), phone: words(v['telephone'], 40), website: words(v['url'], 300) }))
    }
  }
  return out
}
/** The day as it was written. In world time it could be the day before. */
const written = (d: Date): string => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
/** Any usual way to write a date as 2026-12-26. Nothing when it is unclear. */
export function day(text: string | undefined): string | undefined {
  const m = /^(\d{4})-(\d{2})(?:-(\d{2}))?/.exec(text ?? '')
  const s = m ? `${m[1]}-${m[2]}-${m[3] ?? '01'}` : /[a-z]{3}/i.test(text ?? '') && /\b\d{4}\b/.test(text!) && !Number.isNaN(Date.parse(text!)) ? written(new Date(text!)) : undefined
  return s && s > '1990' && s < '2100' && !Number.isNaN(Date.parse(s)) ? s : undefined
}
