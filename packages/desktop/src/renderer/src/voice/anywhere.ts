import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { useApp } from '../lib/store.ts'
import { record, screenHints, type Recorder } from './recorder.ts'
import { refreshVoice, useVoice } from './state.ts'

/** The key from the start, until the user chooses another one or turns it off. */
export const DICTATE = { place: 'dictate-key', usual: 'Control+Alt+D' }
/** What is spoken after this long is written down by itself. */
const LONGEST = 10 * 60_000
let now: { id: string; recorder: Recorder; timer: ReturnType<typeof setTimeout> } | null = null, starting = false, again = false
/** Dictation in any program: the key comes from Windows, this page listens, and the words go to where the cursor is. Called once. */
export function followDictation(): void {
  const d = window.bridge.dictate
  if (!d) return
  const start = async (): Promise<void> => {
    // The key once more, before it listens at all: it is not wanted any more.
    if (starting) { again = true; return }
    if (now) return
    starting = true; again = false
    const id = crypto.randomUUID()
    try {
      await refreshVoice()
      const { status, taken } = useVoice.getState()
      if (!status?.models.some((m) => m.id === status.settings.model && m.state === 'ready')) throw new Error('Dictation needs its model first. It is under Voice in the settings.')
      if (taken) throw new Error('The microphone is in use in the app right now.')
      // In the app itself the words need a place too.
      if (document.hasFocus() && !document.activeElement?.matches('input, textarea, [contenteditable=true]')) document.querySelector<HTMLTextAreaElement>('.composer textarea')?.focus()
      const sessionId = document.hasFocus() ? useApp.getState().open : null
      await client.ask('voice.start', { id, ...(sessionId ? { sessionId } : {}), ...(document.hasFocus() ? { hints: screenHints() } : {}) })
      const recorder = await record(status.settings.microphone, (sound, loud) => { d.loud(Math.min(1, loud * 9)); client.ask('voice.sound', { id, sound }).catch(() => {}) }, () => void finish())
      now = { id, recorder, timer: setTimeout(() => void finish(), LONGEST) }
      d.now({ state: 'listening' })
      if (again) drop()
    } catch (e) { void client.ask('voice.stop', { id }).catch(() => {}); d.now({ state: 'idle', problem: wrong(e) }) } finally { starting = false }
  }
  const finish = async (): Promise<void> => {
    const it = now
    if (!it) return
    now = null; clearTimeout(it.timer); d.now({ state: 'writing' })
    try {
      await it.recorder.end()
      const { text } = await client.ask('voice.finish', { id: it.id })
      if (text.trim()) d.put(`${text.trim()} `); else d.now({ state: 'idle', problem: 'No words were heard.' })
    } catch (e) { void client.ask('voice.stop', { id: it.id }).catch(() => {}); d.now({ state: 'idle', problem: wrong(e) }) }
  }
  const drop = (): void => { if (!now) return; now.recorder.drop(); clearTimeout(now.timer); void client.ask('voice.stop', { id: now.id }).catch(() => {}); now = null; d.now({ state: 'idle' }) }
  d.onPress((what) => { if (what === 'start') void start(); else if (what === 'finish') void finish(); else drop() })
  const key = localStorage.getItem(DICTATE.place) ?? DICTATE.usual
  if (key) void d.key(key).catch(() => {})
}
