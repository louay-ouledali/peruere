/** The chat needs this much, the side needs this much, and between them is the line. */
const CHAT_LEAST = 480, SIDE_LEAST = 360
/** In a window narrower than this there is only one of both at a time. */
const BOTH_FROM = 1_100
export const isNarrow = (window: number, room: number): boolean => window < BOTH_FROM || room < CHAT_LEAST + SIDE_LEAST
/** The width that fits, whatever was wished for. */
export const fitting = (wish: number, room: number): number => Math.round(Math.max(SIDE_LEAST, Math.min(wish, room - CHAT_LEAST)))

/** Whether the side opens because the AI does something there: only in the chat that is on the screen, and not after the user closed it. */
export const opensBySelf = (o: { was: number; now: number; works: string | null; open: string | null; closed: boolean }): boolean => o.now > o.was && !!o.works && o.works === o.open && !o.closed

/** The Markdown file of the folder a link in another one leads to. null for everything else. The service looks at it once more. */
export function linkedPlan(from: string, href: string | undefined): string | null {
  if (!href || /^([a-z][a-z+.-]*:|[/\\#])/i.test(href)) return null
  let name: string
  try { name = decodeURIComponent(href.replace(/[?#].*$/, '')) } catch { return null }
  if (!/\.(md|markdown)$/i.test(name)) return null
  const out = from.split('/').slice(0, -1)
  for (const p of name.split('/')) { if (p === '..') { if (!out.length) return null; out.pop() } else if (p && p !== '.') out.push(p) }
  return out.join('/')
}
