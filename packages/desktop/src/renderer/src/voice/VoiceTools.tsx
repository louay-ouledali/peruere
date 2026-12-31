import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { RewriteWay } from '@app/shared'
import { client } from '../lib/client.ts'
import { bytes, wrong } from '../lib/format.ts'
import { notify } from '../lib/store.ts'
import { isPressed } from '../lib/keys.ts'
import { Button } from '../ui/basics.tsx'
import { IconButton } from '../ui/Icons.tsx'
import type { Extra } from '../ui/More.tsx'
import { record, screenHints, type Recorder } from './recorder.ts'
import { Ribbon } from './Ribbon.tsx'
import { refreshVoice, useVoice } from './state.ts'
import { VoiceModelRow } from './VoiceSettings.tsx'
import './voice.css'

const LONGEST = 30 * 60
/** The keys for rewriting what stands in the box. Shown in the overview of the keys too. */
const REWRITE = { clean: 'Ctrl Shift L', prompt: 'Ctrl Shift P', swap: 'Ctrl Shift Z' } as const
export interface Box {
  /** Which message is being written. */
  draft: string
  text: string
  read: (draft: string) => string
  write: (draft: string, change: (text: string) => string) => void
  area: RefObject<HTMLTextAreaElement | null>
  /** The session whose model rewrites. Makes one for the first message. */
  sessionId?: string
  session: () => Promise<string | undefined>
  busy: boolean
  /** Spoken words stay as they are: the chat isn't kept, and rewriting them would leave a trace. */
  plain?: boolean
}
/** Both versions of a text that was rewritten. The one that isn't shown stays here, with every change made to it. */
interface Kept { original: string; fresh: string; shows: 'original' | 'fresh' }
type Talk = { state: 'listening'; id: string; draft: string; since: number } | { state: 'writing'; id: string; draft: string }

/** Adds spoken words to a text with one space around them. */
function put(text: string, words: string, at: number): string {
  const before = text.slice(0, at), after = text.slice(at)
  return before + (before && !/\s$/.test(before) ? ' ' : '') + words + (after && !/^[\s.,;:!?)]/.test(after) ? ' ' : '') + after
}

/** The microphone button, and the line above the row that says what is going on. */
export function useVoiceTools(box: Box): { line: ReactNode; button: ReactNode; sheet: ReactNode; extras: Extra[] } {
  const status = useVoice((s) => s.status)
  const [talk, setTalk] = useState<Talk | null>(null)
  const [working, setWorking] = useState<{ id: string; draft: string; way: RewriteWay } | null>(null)
  const [kept, setKept] = useState<Record<string, Kept>>({})
  const [offer, setOffer] = useState(false)
  const [now, setNow] = useState(0)
  const recorder = useRef<Recorder | null>(null)
  const starting = useRef(false)
  const gone = useRef(false)
  const loudness = useRef(0)
  const latest = useRef(box)
  latest.current = box
  const { draft, text } = box
  const have = kept[draft]

  useEffect(() => { void refreshVoice() }, [])
  // The message was sent or deleted, so nothing is left to go back to.
  useEffect(() => { if (!text) setKept(({ [draft]: _, ...others }) => others) }, [text, draft])
  const running = useRef<string[]>([])
  running.current = [talk?.id, working?.id].filter((x) => x !== undefined)
  useEffect(() => { gone.current = false; return () => { gone.current = true; recorder.current?.drop(); for (const id of running.current) void client.ask('voice.stop', { id }).catch(() => {}) } }, [])
  useEffect(() => {
    if (talk?.state !== 'listening') return
    const timer = setInterval(() => { setNow(Date.now()); if (Date.now() - talk.since > LONGEST * 1_000) void finish(talk) }, 500)
    return () => clearInterval(timer)
  }, [talk])

  const start = async (): Promise<void> => {
    if (!status || starting.current) return
    if (!status.models.some((m) => m.id === status.settings.model && m.state === 'ready')) return setOffer(!offer)
    starting.current = true
    const id = crypto.randomUUID()
    try {
      await client.ask('voice.start', { id, ...(box.sessionId ? { sessionId: box.sessionId } : {}), hints: screenHints() })
      const opened = await record(status.settings.microphone, (sound, loud) => {
        loudness.current = Math.min(1, loud * 9)
        // What went wrong comes again at the end, and only once.
        client.ask('voice.sound', { id, sound }).catch(() => {})
      }, () => { notify('The microphone was disconnected. What you said until then is being written down.'); void finish({ id, draft }) })
      // The chat was closed while the microphone was being opened.
      if (gone.current) { opened.drop(); throw new Error('Stopped.') }
      recorder.current = opened
      setNow(Date.now())
      setTalk({ state: 'listening', id, draft, since: Date.now() })
    } catch (e) { if (wrong(e) !== 'Stopped.') notify(wrong(e)); void client.ask('voice.stop', { id }).catch(() => {}) } finally { starting.current = false }
  }
  const finish = async ({ id, draft: into }: { id: string; draft: string }): Promise<void> => {
    const r = recorder.current
    if (!r) return
    recorder.current = null
    setTalk({ state: 'writing', id, draft: into })
    try {
      await r.end()
      const { text: words } = await client.ask('voice.finish', { id })
      if (!words) return notify('No words were heard. Check which microphone is chosen under Voice.')
      const { area, draft: shown } = latest.current
      const at = shown === into ? area.current?.selectionEnd : undefined
      latest.current.write(into, (t) => put(t, words, Math.min(at ?? t.length, t.length)))
      area.current?.focus()
    } catch (e) { if (wrong(e) !== 'Stopped.') notify(wrong(e)) } finally { setTalk((t) => (t?.id === id ? null : t)) }
  }
  const discard = (id: string): void => { recorder.current?.drop(); recorder.current = null; setTalk(null); void client.ask('voice.stop', { id }).catch(() => {}) }

  const rewrite = async (way: RewriteWay): Promise<void> => {
    const id = crypto.randomUUID()
    setWorking({ id, draft, way })
    try {
      const sessionId = await box.session()
      if (!sessionId) return
      // The first message of a new chat moves into the chat that was just made for it.
      if (sessionId !== draft) { box.write(sessionId, () => text); box.write(draft, () => '') }
      setWorking({ id, draft: sessionId, way })
      const { text: fresh } = await client.ask('voice.rewrite', { id, sessionId, way, text })
      const original = have?.shows === 'fresh' ? have.original : text
      const current = latest.current.read(sessionId)
      // Sent in the meantime: leave the empty box alone.
      if (!current) return
      // Changed in the meantime: the person's own words stay, and the new text waits one click away.
      const shows = current === text ? 'fresh' : 'original'
      if (shows === 'fresh') latest.current.write(sessionId, () => fresh)
      setKept((k) => ({ ...k, [sessionId]: { original, fresh, shows } }))
    } catch (e) { if (wrong(e) !== 'Stopped.') notify(wrong(e)) } finally { setWorking((w) => (w?.id === id ? null : w)) }
  }
  const swap = (): void => {
    if (!have) return
    const other = have.shows === 'fresh' ? 'original' : 'fresh'
    setKept((k) => ({ ...k, [draft]: { ...have, [have.shows]: text, shows: other } }))
    box.write(draft, () => have[other])
  }

  const seconds = talk?.state === 'listening' ? Math.max(0, Math.floor((now - talk.since) / 1_000)) : 0
  const here = working?.draft === draft
  /** Rewriting has no buttons of its own: it stands behind the plus, and each way has a key. */
  const can = !!text.trim() && !box.plain && !talk && !working && !box.busy
  const line = talk || here ? (
    <div className="voice-line">
      {talk?.state === 'listening' && <><Ribbon loud={loudness} /><span className="unseen" role="status">Listening</span><time>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</time><IconButton icon="close" look="small" tip="Discard" onClick={() => discard(talk.id)} /></>}
      {talk?.state === 'writing' && <><span role="status">Writing down what you said</span><IconButton icon="close" look="small" tip="Stop" onClick={() => discard(talk.id)} /></>}
      {!talk && here && <><span role="status">{working.way === 'clean' ? 'Cleaning up' : 'Making it a prompt'}</span><IconButton icon="close" look="small" tip="Stop" onClick={() => void client.ask('voice.stop', { id: working.id }).catch(() => {})} /></>}
    </div>
  ) : null
  const extras: Extra[] = can ? [
    { name: 'Clean up my words', icon: 'wrench', keys: REWRITE.clean, note: 'Takes out slips and fixes mistakes. Your words stay.', act: () => void rewrite('clean') },
    { name: 'Make it a prompt', icon: 'write', keys: REWRITE.prompt, note: 'Turns it into a clear request.', act: () => void rewrite('prompt') },
    ...(have ? [{ name: have.shows === 'fresh' ? 'Back to my words' : 'Show the new text', icon: 'back' as const, keys: REWRITE.swap, note: 'Both versions stay until you send one.', act: swap }] : []),
  ] : []
  const doing = useRef<(e: KeyboardEvent) => void>(() => {})
  doing.current = (e) => { const x = extras.find((o) => o.keys && isPressed(o.keys, e)); if (x && !e.defaultPrevented) { e.preventDefault(); x.act() } }
  useEffect(() => { const on = (e: KeyboardEvent): void => doing.current(e); addEventListener('keydown', on); return () => removeEventListener('keydown', on) }, [])
  const listening = talk?.state === 'listening'
  const button = (
    <button type="button" className={`voice-button above ${listening ? 'on' : ''}`} aria-pressed={listening} aria-label={listening ? 'Stop and write it down' : 'Speak'} data-tip={listening ? 'Stop and write it down' : 'Speak'} disabled={talk?.state === 'writing'} onClick={() => void (talk ? finish(talk) : start())}>
      {listening ? <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" /></svg>
        : <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></svg>}
    </button>
  )
  // Any model that is there will do: then the button only has to choose it.
  const model = status?.models.find((m) => m.id === status.settings.model)
  const sheet = (
    <AnimatePresence>
      {offer && model && (
        <motion.div className="sheet voice-offer" role="dialog" aria-label="Speak instead of typing" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.17 }}>
          <h3>{model.state === 'ready' ? 'Ready. Press the microphone and speak.' : 'Speak instead of typing'}</h3>
          {model.state !== 'ready' && <p>This needs a speech model, {bytes(model.bytes)}. It runs on this computer, so no recording ever leaves it.</p>}
          <VoiceModelRow model={model} chosen plain />
          <Button small look="quiet" onClick={() => setOffer(false)}>Close</Button>
        </motion.div>
      )}
    </AnimatePresence>
  )
  return { line, button, sheet, extras }
}
