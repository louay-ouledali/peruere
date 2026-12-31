import { create } from 'zustand'
import type { AskItem, NewsItem, QuietTime } from '@app/shared'
import { client } from './client.ts'
import { attempt, go, openSession, useApp } from './store.ts'

/** What the service keeps of everything worth telling, and which of it stands on the screen as a card right now. */
export const useTold = create<{ items: NewsItem[] | null; quiet: QuietTime; cards: NewsItem[]; open: boolean }>(() => ({ items: null, quiet: { until: null, lets: 'nothing' }, cards: [], open: false }))
/** What nobody has looked at yet, and questions that still wait. */
export const freshOf = (items: NewsItem[] | null): NewsItem[] => (items ?? []).filter((n) => !n.gone && (!n.seen || n.kind === 'asks'))
/** These stay until somebody did something about them. The rest goes by itself, and can be found in the list. */
export const STAYS: ReadonlySet<NewsItem['kind']> = new Set(['reminder', 'asks'])

export function openNews(n: NewsItem): void {
  putAway(n.id)
  useTold.setState({ open: false })
  void client.ask('news.seen', { ids: [n.id] }).catch(() => {})
  goTo(n.go, n.botId)
}
/** The place in the app that news, or something ready of a bot, points to. */
export function goTo({ to, id }: NewsItem['go'], botId?: string | null): void {
  if (to === 'chat' || to === 'research') { if (id) void attempt(() => openSession(id)); else useTold.setState({ open: true }) }
  else if (to === 'followed') go('bots', botId && id ? `${botId}/f/${id}` : botId ?? null)
  else if (to === 'bot') go('bots', id ?? null)
  else go(to)
}
export const putAway = (id: string): void => useTold.setState(({ cards }) => ({ cards: cards.filter((c) => c.id !== id) }))
export const setQuiet = (until: string | null, lets?: QuietTime['lets']): Promise<unknown> => attempt(async () => useTold.setState({ quiet: await client.ask('quiet.set', { until, ...(lets ? { lets } : {}) }) }))

/** Outside of the window Windows tells it, in the same words. */
function toWindows(n: NewsItem): void {
  const x = new Notification(n.title, { body: n.says, tag: n.id, requireInteraction: n.kind === 'reminder' })
  x.onclick = () => { window.focus(); openNews(n) }
}
function took(items: NewsItem[]): void {
  const { items: had, quiet } = useTold.getState(), known = new Set((had ?? []).map((n) => n.id)), by = new Map([...(had ?? []), ...items].map((n) => [n.id, n]))
  const all = [...by.values()].filter((n) => !n.gone).sort((a, b) => (a.at < b.at ? 1 : -1)), fresh = items.filter((n) => !known.has(n.id) && !n.gone && !n.seen && !n.held)
  // Whatever was seen or needs nothing any more leaves the screen too.
  useTold.setState(({ cards }) => ({ items: all, cards: [...(document.hasFocus() ? [...fresh].reverse() : []), ...cards.filter((c) => { const now = by.get(c.id); return now && !now.gone && (!now.seen || STAYS.has(now.kind)) })].slice(0, 20) }))
  if (typeof Notification === 'function' && !document.hasFocus() && !(quiet.until && Date.parse(quiet.until) > Date.now())) fresh.forEach(toWindows)
}
/** From the start of the window on: takes in what comes, and says which chat is being looked at. */
export function followNews(on: 'window' | 'phone' = 'window'): void {
  client.on('news', took)
  client.on('quiet', (quiet) => useTold.setState({ quiet }))
  let looks: string | null | undefined
  const tell = (): void => {
    const { screen, open, connected } = useApp.getState(), now = document.hasFocus() && screen === 'chat' ? open : null
    if (!connected) { looks = undefined; return }
    if (looks === undefined) { void client.ask('news.list', { most: 100 }).then((items) => useTold.setState({ items: items.filter((n) => !n.gone) }), () => {}); void client.ask('quiet.get').then((quiet) => useTold.setState({ quiet }), () => {}) }
    if (now === looks) return
    looks = now
    void client.ask('news.open', { sessionId: now, on }).catch(() => {})
  }
  useApp.subscribe(tell); addEventListener('focus', tell); addEventListener('blur', tell); tell()
}

/** The one question a chat waits with, when a press can answer it. */
export async function questionOf(sessionId: string): Promise<{ callId: string; q: AskItem } | null> {
  const all = await client.ask('sessions.messages', { id: sessionId }), call = all.at(-1)?.steps?.flatMap((s) => s.calls).find((c) => c.state === 'asking'), some = call?.tool === 'ask_user' ? (call.input as { questions?: AskItem[] }).questions ?? [] : []
  return call && some.length === 1 && !some[0]!.several ? { callId: call.id, q: some[0]! } : null
}
