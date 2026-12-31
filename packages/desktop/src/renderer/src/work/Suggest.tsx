import { useEffect, useId, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { FIRST_BOT, nextBlank, type Bot, type Named, type Prompt, type SessionKind, type Skill } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp, withBot } from '../lib/store.ts'
import { BotFace } from '../ui/BotFace.tsx'
import './suggest.css'

/** One line of the list. `put` takes the place of what was typed to find it. */
interface Hit { key: string; name: string; note?: string; put: string; /** Somebody to talk to: the words go, and this happens. */ call?: Bot }
/** What stands before the cursor and asks for a list. */
interface Asked { sign: '/' | '@'; words: string; from: number; to: number }
const MOST = 8

function askedAt(text: string, caret: number): Asked | null {
  const before = text.slice(0, caret), slash = /^\/([^\n/]{0,40})$/.exec(before)
  if (slash) return { sign: '/', words: slash[1]!, from: 0, to: caret }
  // In the middle of a word it is a mail address.
  const name = /(?:^|[\s(])@([^\s@]{0,80})$/.exec(before)
  return name ? { sign: '@', words: name[1]!, from: caret - name[1]!.length - 1, to: caret } : null
}
const fits = (name: string, words: string): number => { const n = name.toLowerCase(), w = words.trim().toLowerCase(); return !w ? 1 : n.startsWith(w) ? 3 : n.split(/\s+/).some((x) => x.startsWith(w)) ? 2 : w.split(/\s+/).every((x) => n.includes(x)) ? 1 : 0 }

/** Somebody else goes on with this chat, or begins the new one. */
export function handTo(b: Bot, sessionId: string | undefined, kind: SessionKind): void {
  if (sessionId) void attempt(() => client.ask('sessions.update', { id: sessionId, botId: b.id }))
  else withBot(b.id === FIRST_BOT ? null : b, kind, useApp.getState().start.folder)
}

/** The prompts, kept fresh. */
export function usePrompts(): Prompt[] {
  const [all, setAll] = useState<Prompt[]>([]), connected = useApp((s) => s.connected)
  useEffect(() => { if (!connected) return; let on = true; const off = client.on('prompts', setAll); client.ask('prompts.list', undefined).then((p) => { if (on) setAll(p) }, () => {}); return () => { on = false; off() } }, [connected])
  return all
}

/**
 * Lists for a message field: "/" at the beginning brings prompts and skills, "@" files, folders and names of the project. They only write into the field, and the user sends it.
 * Put `list` right above the field, `field` onto it, and call `onKeyDown` first: when it gives true, it has taken the key.
 */
export function useSuggest({ sessionId, kind, text, area, write }: { sessionId: string | undefined; kind: SessionKind; text: string; area: RefObject<HTMLTextAreaElement | null>; write: (text: string) => void }): {
  list: ReactNode; field: Record<string, unknown>; onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => boolean
} {
  const id = useId(), prompts = usePrompts(), [skills, setSkills] = useState<Skill[]>([]), [brought, setBrought] = useState<Prompt[]>([]), [named, setNamed] = useState<Named[]>([]), [caret, setCaret] = useState(0), [at, setAt] = useState(0), [shut, setShut] = useState<string | null>(null)
  const asked = askedAt(text, Math.min(caret, text.length)), sign = asked?.sign ?? null
  // The text can also change from outside, such as by the voice.
  useEffect(() => { setCaret(area.current?.selectionStart ?? text.length) }, [text, area])
  useEffect(() => { if (sign !== '/') return; let on = true; client.ask('skills.list', sessionId ? { sessionId } : {}).then((s) => { if (on) setSkills(s.filter((x) => x.on)) }, () => { if (on) setSkills([]) }); return () => { on = false } }, [sign, sessionId])
  useEffect(() => { if (sign !== '/' || !sessionId || kind !== 'work') { setBrought([]); return } let on = true; client.ask('project.prompts', { sessionId }).then((p) => { if (on) setBrought(p) }, () => { if (on) setBrought([]) }); return () => { on = false } }, [sign, sessionId, kind])
  const words = asked?.words ?? '', here = useApp((s) => (sessionId ? s.sessions.find((x) => x.id === sessionId)?.botId : s.start.botId)) ?? FIRST_BOT, bots = useApp((s) => s.bots), callable = bots.filter((b) => b.on && b.id !== here && (!!sessionId || kind === 'chat' || b.tools.includes('work')))
  useEffect(() => {
    if (sign !== '@' || !sessionId) { setNamed([]); return }
    let on = true
    const t = setTimeout(() => { client.ask('project.names', { sessionId, words }).then((n) => { if (on) setNamed(n) }, () => { if (on) setNamed([]) }) }, 80)
    return () => { on = false; clearTimeout(t) }
  }, [sign, words, sessionId])
  useEffect(() => { setAt(0) }, [asked?.words, sign])
  useEffect(() => { if (!sign) setShut(null) }, [sign])
  const hits: Hit[] = !asked || shut === asked.sign ? [] : asked.sign === '@' ? [...callable.filter((b) => fits(b.name, asked.words) > (asked.words ? 1 : 0)).map((b): Hit => ({ key: `bot ${b.id}`, name: b.name, note: b.line, put: '', call: b })), ...named.map((n) => ({ key: `${n.kind} ${n.in ?? ''} ${n.name}`, name: n.name.slice(n.name.lastIndexOf('/') + 1), note: n.in ? `in ${n.in}` : n.name.includes('/') ? n.name.slice(0, n.name.lastIndexOf('/')) : n.kind === 'folder' ? 'folder' : '', put: `${n.in ? `\`${n.name}\` in \`${n.in}\`` : `\`${n.name}${n.kind === 'folder' ? '/' : ''}\``} ` }))].slice(0, MOST) : [
    ...prompts.filter((p) => !p.work || kind === 'work').map((p) => ({ key: p.id, name: p.name, put: p.text, n: fits(p.name, asked.words) })),
    ...brought.map((p) => ({ key: p.id, name: p.name, note: 'From this project', put: p.text, n: fits(p.name, asked.words) })),
    ...skills.map((s) => ({ key: `skill ${s.from} ${s.id}`, name: s.name, note: s.about, put: `Use the skill "${s.name}" for this: `, n: fits(s.name, asked.words) })),
  ].filter((h) => h.n > 0).sort((a, b) => b.n - a.n).slice(0, MOST)
  const now = Math.min(at, hits.length - 1)
  const select = (from: number, to: number): void => { requestAnimationFrame(() => { const a = area.current; if (!a) return; a.focus(); a.setSelectionRange(from, to); setCaret(to) }) }
  const take = (h: Hit): void => {
    if (!asked) return
    // In a chat that has begun, the name stands before what the bot is told. A new chat begins with it.
    if (h.call && sessionId) { const rest = `${text.slice(0, asked.from)}${text.slice(asked.to)}`.trim(), next = `@${h.call.name} ${rest}`; write(next); select(next.length, next.length); return }
    if (h.call) { write(text.slice(0, asked.from) + text.slice(asked.to)); select(asked.from, asked.from); handTo(h.call, sessionId, kind); return }
    const next = text.slice(0, asked.from) + h.put + text.slice(asked.to), end = asked.from + h.put.length, blank = asked.sign === '/' ? nextBlank(h.put, 0) : null
    write(next)
    if (blank) select(asked.from + blank.at, asked.from + blank.end); else select(end, end)
  }
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return false
    if (hits.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAt((now + (e.key === 'ArrowDown' ? 1 : hits.length - 1)) % hits.length); return true }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { e.preventDefault(); take(hits[now]!); return true }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setShut(sign); return true }
    }
    // From one blank to the next, as in a form. Without blanks the key does what it always does.
    if (e.key === 'Tab' && !e.shiftKey) { const b = nextBlank(text, e.currentTarget.selectionEnd); if (b) { e.preventDefault(); select(b.at, b.end); return true } }
    return false
  }
  return {
    onKeyDown,
    field: { onSelect: (e: { currentTarget: HTMLTextAreaElement }) => setCaret(e.currentTarget.selectionStart), 'aria-autocomplete': 'list', ...(hits.length ? { 'aria-controls': id, 'aria-activedescendant': `${id}-${now}` } : {}) },
    list: hits.length > 0 && <div className="suggest" id={id} role="listbox" aria-label={sign === '@' ? 'Bots, files and names of the project' : 'Prompts and skills'}>
      {hits.map((h, i) => <button key={h.key} id={`${id}-${i}`} type="button" role="option" tabIndex={-1} aria-selected={i === now} onPointerDown={(e) => e.preventDefault()} onPointerMove={() => { if (i !== now) setAt(i) }} onClick={() => take(h)}{...(h.call ? { className: 'of-bot' } : {})}>{h.call && <BotFace of={h.call} size={24} />}<b>{h.name}</b>{h.note && <small>{h.note}</small>}</button>)}
    </div>,
  }
}
