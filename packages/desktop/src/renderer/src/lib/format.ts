import type { Message } from '@app/shared'
import { said } from './lang.ts'

const GB = 2 ** 30
/** Counted like Windows and the box of a graphics card do, so 32 GB of RAM reads as 32 GB. */
export const bytes = (n: number): string => (n >= GB * 0.995 ? `${(n / GB).toFixed(n >= 9.95 * GB ? 0 : 1).replace(/\.0$/, '')} GB` : `${Math.max(n > 0 ? 1 : 0, Math.round(n / 2 ** 20))} MB`)
/** Installed RAM. The system keeps a little for itself, so 31.4 GB seen means 32 GB on the box. */
export function installed(n: number): string {
  const gb = n / GB, even = Math.ceil(gb / 2) * 2
  return gb / even > 0.94 ? `${even} GB` : bytes(n)
}
/** A token is about three quarters of a word. */
/** The figure and what it counts. A slow model writes less than two words in a second. */
export const pace = (tokensPerSecond: number): { n: number; per: 'second' | 'minute' } => { const w = tokensPerSecond * 0.75; return w >= 1.5 ? { n: Math.round(w), per: 'second' } : { n: Math.max(1, Math.round(w * 60)), per: 'minute' } }
export const words = (tokensPerSecond: number): string => { const { n, per } = pace(tokensPerSecond); return per === 'second' ? `${n} words per second` : `${n} words per minute` }
export const size = (tokens: number): string => (tokens >= 900_000 ? `${Math.round(tokens / 104_858) / 10}M` : `${Math.round(tokens / 1024)}K`)
/** A window in something people know. A page holds about 650 tokens. */
export const pages = (tokens: number): string => `about ${pageCount(tokens)} pages`
const roundTo = (n: number): number => (n >= 100 ? Math.round(n / 50) * 50 : n >= 20 ? Math.round(n / 10) * 10 : Math.round(n))
export function wait(s: number): string {
  if (s < 10) return 'a few seconds'
  if (s < 90) return `${Math.round(s / 10) * 10} seconds`
  const m = Math.round(s / 60)
  return m < 90 ? `${m} minutes` : `${Math.round(m / 60)} hours`
}
/** What programs say to each other, not to a person. */
const NET = /fetch failed|failed to fetch|socket hang up|other side closed|^terminated$|\bE(NOTFOUND|CONNRESET|CONNREFUSED|TIMEDOUT|AI_AGAIN)\b|operation was aborted|timed? ?out$/i
const CODE = /invalid url|is not a function|cannot read propert|is not defined|is not iterable|unexpected (token|end of json)|^\[\s*\{|^(type|syntax|range|reference)error/i
export function wrong(e: unknown): string {
  const words = e instanceof Error ? e.message : String(e), plain = NET.test(words) ? 'The internet could not be reached.' : CODE.test(words) ? 'That did not work.' : words
  if (plain !== words) console.warn(words)
  return said(plain)
}
export function when(iso: string): string {
  const d = new Date(iso), now = new Date()
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return d.toLocaleDateString([], { day: 'numeric', month: 'short' })
}
export const pageCount = (tokens: number): number => roundTo((tokens * 0.75) / 650)

/** Before the engine has counted, an estimate at about four letters per token. */
export const guess = (list: Message[], window: number): number => Math.round(list.reduce((n, m) => n + m.text.length + (m.role === 'user' ? (m.files ?? []).reduce((k, f) => k + (f.eyes ? 5_200 : Math.min(f.letters ?? 0, window * 0.6)), 0) : 0) + (m.steps?.reduce((k, s) => k + s.text.length + s.calls.reduce((o, c) => o + c.output.length, 0), 0) ?? 0), 0) / 4)
/** Said under an answer that was read aloud and cut off. The words stay in the chat, but the model was only told what was heard. */
export const cutWords = (m: { heard?: string }): string => (m.heard === undefined ? '' : m.heard ? ' You cut in, so the model only knows the part you heard.' : ' You cut in before it spoke, so the model doesn\'t know this answer.')
/** Said below an answer when the app ended a thought that took too long. */
export const hurriedWords = (s: { hurried?: true }): string => (s.hurried ? ' It thought for longer than you allow, so the app asked it for the answer.' : '')
