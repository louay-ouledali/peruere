import { create } from 'zustand'
import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { beginSession, newChat, notify, useApp } from '../lib/store.ts'
import { record } from '../voice/recorder.ts'
import { useVoice } from '../voice/state.ts'
import { startTalk, useTalk } from './state.ts'

/** Below this share of the battery the microphone rests. */
const LOW = 0.3
interface Wait { /** The microphone is open and waits for the name. */ on: boolean; /** The user pressed stop. Only they turn it on again. */ stopped: boolean; low: boolean; /** The screen is locked, or the computer sleeps. */ away: boolean }
export const useWait = create<Wait>(() => ({ on: false, stopped: false, low: false, away: false }))
const set = useWait.setState

let open: { id: string; drop: () => void } | null = null
let line: Promise<void> = Promise.resolve()
/** Everything that has to be true for the microphone to be open. */
function wanted(): boolean {
  const { status, live } = useTalk.getState(), { stopped, low, away } = useWait.getState()
  return !!window.bridge.name && useApp.getState().connected && !!status && status.settings.byName && status.name.state === 'ready' && !status.missing.length && !status.now && !live && !useVoice.getState().taken && !stopped && !low && !away
}
function close(): void {
  const was = open
  open = null
  was?.drop()
  if (was) void client.ask('talk.wait.end', { id: was.id }).catch(() => {})
  set({ on: false })
  window.bridge.name?.sign(null)
}
async function begin(): Promise<void> {
  const id = crypto.randomUUID()
  await client.ask('talk.wait', { id })
  const r = await record(useVoice.getState().status?.settings.microphone ?? null, (sound) => { if (open?.id === id) client.ask('talk.wait.sound', { id, sound }).catch(() => {}) }, () => { rest('The microphone was disconnected, so nothing waits for the name any more.') }, true)
  open = { id, drop: r.drop }
  // Something may have changed while the microphone was being opened.
  if (!wanted()) return close()
  set({ on: true })
  window.bridge.name?.sign(useTalk.getState().status?.phrase ?? '')
}
/** Opens or closes the microphone, one step after the other. */
function look(): void {
  if (wanted() === !!open) return
  line = line.then(async () => { const want = wanted(); if (want === !!open) return; if (want) await begin(); else close() }).catch((e: unknown) => { rest(wrong(e)) })
}
/** It stops and says why. Trying again and again would only bring the same words. */
function rest(why: string): void { close(); set({ stopped: true }); notify(why) }
export const stopWaiting = (): void => set({ stopped: true })
export const waitAgain = (): void => set({ stopped: false })

client.on('talk.called', ({ id, problem }) => {
  if (open?.id !== id) return
  close()
  if (problem) { rest(problem); return }
  window.bridge.name?.called()
  void talkNow().catch((e: unknown) => notify(wrong(e)))
})
/** In the chat that is open, or in a new one when something is at work there. */
async function talkNow(): Promise<void> {
  const { screen, open: at, sessions } = useApp.getState(), here = screen === 'chat' ? sessions.find((s) => s.id === at) : undefined
  if (here?.modelId && here.state === 'idle') return startTalk(here.id, true)
  newChat({ kind: 'chat' })
  const made = await beginSession()
  if (made) await startTalk(made.id, true)
}

/** Once, when the window begins. */
export function watchForName(): void {
  const { name } = window.bridge
  if (!name) return
  for (const store of [useApp, useTalk, useVoice, useWait]) store.subscribe(look)
  name.onAway((away) => set({ away }))
  name.onStop(stopWaiting)
  interface Battery extends EventTarget { level: number; charging: boolean }
  void (navigator as Navigator & { getBattery?: () => Promise<Battery> }).getBattery?.().then((b) => {
    const see = (): void => set({ low: !b.charging && b.level < LOW })
    for (const e of ['levelchange', 'chargingchange']) b.addEventListener(e, see)
    see()
  }).catch(() => {})
  look()
}
