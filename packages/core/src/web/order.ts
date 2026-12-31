/** What moves a result up or down after the lists are one, by plain signs that can be read here. */

/** Pages that only copy others or are mostly there to sell, each with why. One sign takes away more than half of what a page counts. */
export const WEAK: readonly { why: string; address?: RegExp; title?: RegExp }[] = [
  { why: 'somebody is paid when something is bought through this link', address: /[?&](?:aff|aff_id|affid|affiliate|affiliate_id)=|[?&]tag=[\w-]+-2\d\b/i },
  { why: 'collects discount codes', address: /^https?:\/\/[^/]*(?:coupon|promo-?code|voucher)/i },
  { why: 'a list of links under a key word, not a page of its own', address: /^https?:\/\/[^/]+\/(?:tags?|label)\/[^/]+\/?$/i },
  { why: 'a ranking written to sell', title: /^(?:the )?(?:top \d+ best|\d+ best)\b/i },
  { why: 'a copy of a page, put through a translator', address: /^https?:\/\/[^/]*\.translate\.goog\//i },
  { why: 'copies the answers of Stack Overflow', address: /^https?:\/\/(?:www\.)?(?:stackoom\.com|exchangetuts\.com|newbedev\.com|ostack\.cn|code-examples\.net)\//i },
]
export const weak = (address: string, title: string): string | null => WEAK.find((w) => w.address?.test(address) || w.title?.test(title))?.why ?? null

/** Sites people call by one word. */
const CALLED = ['github', 'reddit', 'wikipedia', 'stackoverflow', 'youtube', 'gitlab', 'mdn', 'arxiv', 'npm', 'pypi', 'imdb', 'medium']
/** Whether the question asks for this very site: its address is written, or what everybody calls it, or "on" or "from" and its name. */
export function names(question: string, site: string): boolean {
  const q = question.toLowerCase(), host = site.toLowerCase(), parts = host.split('.'), name = parts.at(parts.length > 2 && parts.at(-2)!.length <= 3 ? -3 : -2) ?? host
  if (q.includes(host)) return true
  if (CALLED.includes(name) && new RegExp(`\\b${name === 'stackoverflow' ? 'stack ?overflow' : name}\\b`).test(q)) return true
  return name.length > 2 && new RegExp(`\\b(?:on|from|at|site)\\s+${name.replace(/[^a-z0-9-]/g, '')}\\b`).test(q)
}

const NEW = /\b(?:today|tonight|yesterday|this (?:week|month|year)|latest|newest|recent(?:ly)?|current(?:ly)?|right now|new version|versions?|releases?|released|prices?|cost(?:s)? now|news|heute|aktuell\w*|neueste\w*|preis|aujourd'?hui|cette semaine|derni[eè]re?s?|prix)\b/i
/** Whether what is asked about changes, so that the date of a page counts. */
export const wantsNew = (question: string): boolean => NEW.test(question)
/** What a page counts by its date, for such a question. Without one it goes below those that have one. */
export function byDate(date: string | undefined, now: number): number {
  const at = date ? Date.parse(date) : Number.NaN
  if (Number.isNaN(at)) return 0.4
  const days = (now - at) / 86_400_000
  return days <= 31 ? 1 : days <= 366 ? 0.85 : 0.7
}
