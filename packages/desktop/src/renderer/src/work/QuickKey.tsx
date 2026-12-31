import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { NewsItem } from '@app/shared'
import { attempt, openSession } from '../lib/store.ts'
import { goTo } from '../lib/tell.ts'
import './marks.css'

const PLACE = 'quick-key', SAYS: Record<string, string> = { Control: 'Ctrl', Super: navigator.userAgent.includes('Windows') ? 'Windows' : 'Super' }
const keyWords = (key: string): string => key.split('+').map((k) => SAYS[k] ?? k).join(' + ')
/** Sets the key again after a start, and shows chats that were begun in the small window. Called once. */
export function followQuick(): void {
  // What is pressed on a bot on the screen opens here.
  window.bridge.perch?.onGo((where, botId) => goTo(where as NewsItem['go'], botId))
  const q = window.bridge.quick
  if (!q) return
  q.onOpen((id) => void attempt(() => openSession(id)))
  const key = localStorage.getItem(PLACE)
  if (key) void q.key(key).catch(() => {})
}
const WORDS = 'words-key', GLANCE = 'glance-key'
/** The same for better words in any program. Called once. */
export function followWords(): void { const key = localStorage.getItem(WORDS); if (key) void window.bridge.rewrite?.setKey(key).catch(() => {}); const look = localStorage.getItem(GLANCE); if (look) void window.bridge.glance?.setKey(look).catch(() => {}) }
export const WordsKey = (): ReactNode => <KeyField label="Key for better words" place={WORDS} set={window.bridge.rewrite?.setKey} />
export const GlanceKey = (): ReactNode => <KeyField label="Key to ask about the screen" place={GLANCE} set={window.bridge.glance?.setKey} />
/** The key for the quick question: off at first. */
export const QuickKey = (): ReactNode => <KeyField label="Key for a quick question" place={PLACE} set={window.bridge.quick?.key} />
/** A key that works in every program: a click, then the keys themselves. For a row of the settings. `usual` is there until the user says otherwise, and an empty place means it is off. */
export function KeyField({ label, place, set, usual }: { label: string; place: string; set: ((key: string | null) => Promise<string>) | undefined; usual?: string }): ReactNode {
  const [key, setKey] = useState(() => localStorage.getItem(place) ?? usual ?? null), [hears, setHears] = useState(false), [problem, setProblem] = useState('')
  // Another program may have taken it since.
  useEffect(() => { if (set && key) void set(key).then(setProblem, () => {}) }, [])
  if (!set) return null
  const put = (next: string | null): void => void set(next).then((wrong) => { setProblem(wrong); if (wrong) return; setKey(next); setHears(false); if (next || usual) localStorage.setItem(place, next ?? ''); else localStorage.removeItem(place) }).catch(() => setProblem('This key could not be set.'))
  const hear = (e: KeyboardEvent): void => {
    if (!hears) return
    if (e.key === 'Escape' || e.key === 'Tab') { setHears(false); return }
    e.preventDefault(); e.stopPropagation()
    if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) return
    const last = e.code === 'Space' ? 'Space' : /^F\d+$/.test(e.key) ? e.key : /^[a-z0-9]$/i.test(e.key) ? e.key.toUpperCase() : /^Digit\d$/.test(e.code) ? e.code.slice(5) : ''
    if (last) put([...(e.ctrlKey ? ['Control'] : []), ...(e.altKey ? ['Alt'] : []), ...(e.shiftKey ? ['Shift'] : []), ...(e.metaKey ? ['Super'] : []), last].join('+'))
  }
  return (
    <span className="quick-key">
      <button type="button" className="field" aria-label={label} onClick={() => { setHears(true); setProblem('') }} onKeyDown={hear} onBlur={() => setHears(false)}>{hears ? 'Press the keys' : key ? keyWords(key) : 'Choose a key'}</button>
      {key && <button type="button" className="link" onClick={() => put(null)}>Turn off</button>}
      {problem && <small role="alert">{problem}</small>}
    </span>
  )
}
