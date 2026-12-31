/**
 * The window in another language. The texts stand in English in the code, and a step while the window is built puts `t` around them.
 * In English nothing is looked up. A change of language loads the window anew, so nothing here changes while it runs.
 */
import { createElement, Fragment, type ReactNode } from 'react'

export type Language = 'en' | 'de' | 'fr'

/** Each language in a file of its own. Only the chosen one is read. */
const FILES: Record<Exclude<Language, 'en'>, () => Promise<{ default: Record<string, string> }>> = { de: () => import('../../../../words/de.json'), fr: () => import('../../../../words/fr.json') }
/** What the core says. It always speaks English, so the window looks its sentences up when it shows them. */
const SAID: typeof FILES = { de: () => import('../../../../words/said.de.json'), fr: () => import('../../../../words/said.fr.json') }
const LOCALES: Record<Language, string> = { en: 'en-US', de: 'de-DE', fr: 'fr-FR' }
/** The window remembers it for its next start, because the texts are needed before the core has answered. */
const KEPT = 'language'

let chosen: Language = 'en', words: Record<string, string> = {}, sayings: Record<string, string> = {}
export const lang = (): string => LOCALES[chosen]
export const tongue = (): Language => chosen
/** For numbers and dates. English keeps what stands in the code, which is mostly what Windows is set to. */
export const local = <T>(was?: T): T | string | undefined => (chosen === 'en' ? was : LOCALES[chosen])

export async function loadWords(language: string | null): Promise<void> {
  if (language !== 'de' && language !== 'fr') return
  try { [words, sayings] = (await Promise.all([FILES[language](), SAID[language]()])).map((f) => f.default) as [typeof words, typeof sayings]; chosen = language; globalThis.document?.documentElement.setAttribute('lang', language) } catch { /* English is better than no window. */ }
}
/** The setting changed: the window is loaded anew, once. When the place for it is broken, it isn't tried again and again. */
export function followLanguage(language: string | undefined): void {
  if (!language || language === (localStorage.getItem(KEPT) ?? 'en')) return
  const { state } = history as { state: { language?: string } | null }
  if (language === state?.language) return
  localStorage.setItem(KEPT, language)
  history.replaceState({ ...state, language }, '')
  location.reload()
}
/** `{0}` is a value. `{0|one|many}` picks by the number in it, and each side may hold values too. */
const picked = (text: string, values: readonly unknown[]): string => text.replace(/\{(\d+)\|((?:[^|{}]|\{\d+\})*)\|((?:[^|{}]|\{\d+\})*)\}/g, (all, n: string, one: string, many: string) => (Number(n) >= values.length ? all : Number(values[Number(n)]) === 1 ? one : many))
export const put = (text: string, values: readonly unknown[]): string => picked(text, values).replace(/\{(\d+)\}/g, (all, n: string) => (Number(n) >= values.length ? all : String(values[Number(n)])))
export function t(key: string, ...values: unknown[]): string {
  const text = chosen === 'en' ? key : words[key] || key
  return values.length ? put(text, values) : text
}
/** The same with parts of the page among the words, such as a link in the middle of a sentence. */
export function parts(key: string, ...values: ReactNode[]): ReactNode {
  const text = picked(chosen === 'en' ? key : words[key] || key, values), used = new Set<string>()
  return createElement(Fragment, null, ...text.split(/(\{\d+\})/).map((s, i) => {
    const n = /^\{(\d+)\}$/.exec(s)?.[1]
    if (n === undefined || Number(n) >= values.length) return s
    // Each part keeps its name, so it stays the same part when the words around it change.
    const name = used.has(n) ? `${n} ${i}` : n
    used.add(n)
    return createElement(Fragment, { key: name }, values[Number(n)])
  }))
}

/** A sentence of the core with places in it, as something to find it by. */
interface Shape { is: RegExp; order: number[]; text: string; /** It begins with a value, so looking for it takes longer. */ open: boolean }
let shapes: Shape[] | null = null
const found = new Map<string, string>()
const letters = (s: string): number => s.replace(/\{\d+\}|[^\p{L}]/gu, '').length
/** The longest first, because it says the most. */
const shaped = (all: Record<string, string>): Shape[] => Object.keys(all).filter((k) => all[k] && /\{\d+\}/.test(k)).sort((a, b) => letters(b) - letters(a)).map((k) => ({
  is: new RegExp(`^${k.split(/\{\d+\}/).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]+?)')}$`, 'u'), order: [...k.matchAll(/\{(\d+)\}/g)].map((m) => Number(m[1])), text: all[k]!, open: k.startsWith('{'),
}))
function saying(text: string, deep = 0): string | null {
  if (Object.hasOwn(sayings, text)) return sayings[text] || null
  for (const s of (shapes ??= shaped(sayings))) {
    const m = s.open && text.length > 300 ? null : s.is.exec(text)
    if (!m) continue
    // What stands in a place can be a sentence of the core as well, such as the reason after a colon.
    const values: string[] = []
    s.order.forEach((n, i) => { values[n] = (deep < 2 && saying(m[i + 1]!, deep + 1)) || m[i + 1]! })
    return put(s.text, values)
  }
  return null
}
/** Longer than this is no sentence of the core, but what a model wrote or a program printed. */
const LONG = 800
/**
 * What the core says, in the language of the window. Something it doesn't know stays as it is, so it may stand around anything that is shown.
 * Several sentences in a row are looked up one by one, and only all of them together are changed.
 */
export function said<T>(it: T): T {
  if (chosen === 'en' || typeof it !== 'string' || !it || it.length > LONG) return it
  let is = found.get(it)
  if (is === undefined) {
    is = saying(it) ?? ''
    if (!is) { const all = it.split(/(?<=[.?!]) (?=\p{Lu})/u).map((s) => saying(s)); is = all.length > 1 && all.every(Boolean) ? all.join(' ') : it }
    if (found.size > 2_000) found.clear()
    found.set(it, is)
  }
  return is as T & string
}
/** Only for a test: a language without its files. */
export function speak(language: Language, all: Record<string, string> = {}): void { chosen = language; sayings = all; shapes = null; found.clear() }

// Every file with texts imports this one first, so it waits here: also texts made when a file loads are in the right language.
// In English nothing waits.
const kept = typeof localStorage === 'undefined' ? null : localStorage.getItem(KEPT)
if (kept === 'de' || kept === 'fr') await loadWords(kept)
