import { create } from 'zustand'
import { TALK_RATE } from '@app/shared'
import { client } from '../lib/client.ts'
import { wrong } from '../lib/format.ts'
import { notify, useApp, ways } from '../lib/store.ts'
import { samples } from './sound.ts'
import { useTalk } from './state.ts'

/** The answer that is being read out. `says`: the voice is awake and speaks. */
export const useReading = create<{ on: string | null; says: boolean }>(() => ({ on: null, says: false }))
const set = useReading.setState
let end: (() => void) | null = null
export const stopReading = (): void => end?.()

/** Reads a written answer out. The next sentence is made while this one is heard, so there is no hole between them. */
export async function readAloud(sessionId: string, messageId: string): Promise<void> {
  stopReading()
  const context = new AudioContext()
  let here = true, free: () => void = () => {}
  const over = end = (): void => { if (!here) return; here = false; end = null; free(); void context.close(); ways.awake(false); set({ on: null, says: false }) }
  const ask = (n: number): Promise<{ sound: string } | null> => { const p = client.ask('talk.read', { sessionId, messageId, n }); p.catch(() => {}); return p }
  const play = (sound: string): Promise<void> => new Promise((ok) => {
    free = ok
    const x = samples(sound), buffer = context.createBuffer(1, Math.max(1, x.length), TALK_RATE.out), source = context.createBufferSource()
    buffer.copyToChannel(x, 0); source.buffer = buffer; source.connect(context.destination); source.onended = () => ok(); source.start()
  })
  set({ on: messageId, says: false }); ways.awake(true)
  try {
    for (let n = 0, next = ask(0); ;) {
      const piece = await next
      if (!here) return
      if (!piece) break
      next = ask(++n)
      set({ says: true })
      await play(piece.sound)
      if (!here) return
    }
    over()
  } catch (e) { if (here) { over(); notify(wrong(e)) } }
}
// In another chat its button is out of sight, and a talk needs the voice for itself.
useApp.subscribe((now, before) => { if (now.open !== before.open || (before.connected && !now.connected)) stopReading() })
useTalk.subscribe((s) => { if (s.live) stopReading() })
