import { create } from 'zustand'
import type { TalkSettings, TalkStatus } from '@app/shared'
import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { attempt, notify, useApp, ways } from '../lib/store.ts'
import { screenHints } from '../voice/recorder.ts'
import { voiceCue } from '../voice/cue.ts'
import { useVoice } from '../voice/state.ts'
import { openTalkSound, type TalkSound } from './sound.ts'

export interface Live {
  id: string
  sessionId: string
  /** What was understood last, and the sentence that is being spoken. */
  heard: string
  says: string
  muted: boolean
}
interface State { status: TalkStatus | null; live: Live | null; /** The talk fills the window. Else it goes on in a small line at the top. */ big: boolean }
export const useTalk = create<State>(() => ({ status: null, live: null, big: false }))
const set = useTalk.setState

let sound: TalkSound | null = null
const QUIET = { voice: 0, person: 0 }
/** For the animation, asked in every frame. */
export const loud = (): { voice: number; person: number } => sound?.loud() ?? QUIET
const change = (id: string, to: Partial<Live>): void => set((s) => (s.live?.id === id ? { live: { ...s.live, ...to } } : s))

client.on('talk', (status) => set({ status }))
client.on('talk.heard', ({ id, text }) => change(id, { heard: text, says: '' }))
client.on('talk.quiet', ({ id }) => change(id, { says: '' }))
client.on('talk.over', ({ id, why, botId }) => { const live = useTalk.getState().live; if (live?.id !== id) return; drop(); notify(why); if (botId) void attempt(() => talkWith(botId, live.sessionId)) })
/** The user asked for somebody else in the talk. It goes on with them in a chat of its own, with the same model unless they have one, so nothing has to load. */
async function talkWith(botId: string, before: string): Promise<void> {
  const { bots, sessions } = useApp.getState(), own = bots.find((b) => b.id === botId)?.modelId, modelId = own ? null : sessions.find((s) => s.id === before)?.modelId
  const { id } = await client.ask('sessions.create', { kind: 'chat', botId, ...(modelId ? { modelId } : {}) })
  await ways.open(id)
  await startTalk(id)
}

// Without the service nobody listens any more. It ends the talk by itself when no sound comes.
useApp.subscribe((now, before) => { if (before.connected && !now.connected && useTalk.getState().live) { drop(); notify('The connection was lost, so the talk ended.') } })

export async function refreshTalk(): Promise<void> { const status = await attempt(() => client.ask('talk.status')); if (status) set({ status }) }
export const saveTalk = (to: Partial<TalkSettings>): void => void attempt(async () => set({ status: await client.ask('talk.set', to) }))

export async function startTalk(sessionId: string, /** By its name. */ called = false): Promise<void> {
  if (useTalk.getState().live) { set({ big: true }); return }
  const id = crypto.randomUUID(), here = (): boolean => useTalk.getState().live?.id === id
  set({ live: { id, sessionId, heard: '', says: '', muted: false }, big: true })
  try {
    // Each sentence is said when the one before was played, so a voice chosen meanwhile speaks the next one.
    await client.ask('talk.start', { id, sessionId, voiceChanges: true, hints: screenHints(), ...(called ? { called } : {}) })
    if (!here()) return
    await voiceCue('talk', useVoice.getState().status?.settings.sounds !== false).catch(() => {})
    if (!here()) return
    const opened = await openTalkSound({
      id, microphone: useVoice.getState().status?.settings.microphone ?? null,
      onLost: () => { notify('The microphone was disconnected, so the talk ended.'); endTalk() }, onPiece: (p) => { if (p) change(id, { says: p.text }) },
    })
    // Ended while the microphone was being opened.
    if (here()) { sound = opened; ways.awake(true) } else opened.end()
  } catch (e) { if (here()) { notify(wrong(e)); endTalk() } }
}
function drop(): void { sound?.end(); sound = null; ways.awake(false); set({ live: null, big: false }) }
export function endTalk(): void {
  const live = useTalk.getState().live
  drop()
  if (live) void client.ask('talk.end', { id: live.id }).catch(() => {})
}
export function muteTalk(): void {
  const live = useTalk.getState().live
  if (!live) return
  const muted = !live.muted
  sound?.mute(muted)
  change(live.id, { muted })
  void attempt(() => client.ask('talk.mute', { id: live.id, muted }))
}
export function hush(): void { const live = useTalk.getState().live; if (live) void attempt(() => client.ask('talk.hush', { id: live.id })) }
export const showTalk = (big: boolean): void => set({ big })
