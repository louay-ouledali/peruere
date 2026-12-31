// A file of its own, never written into the page as data: the page only runs scripts that came with the app.
import tap from './tap.js?url&no-inline'
import { voiceCue } from './cue.ts'
import { useVoice } from './state.ts'

export interface Recorder { /** Waits a moment, so the last word isn't cut, then lets go of the microphone. */ end(): Promise<void>; /** Lets go of it at once. */ drop(): void }

/** Listens to the microphone. The system's sound volume and other programs stay as they are. */
export async function record(microphone: string | null, onSound: (base64: string, loud: number) => void, onLost: () => void, /** It only waits for the name, and makes room for everything else. */ waits = false): Promise<Recorder> {
  const take = (taken: boolean): void => { if (!waits) useVoice.setState({ taken }) }
  take(true)
  if (!waits) await voiceCue('dictate', useVoice.getState().status?.settings.sounds !== false).catch(() => {})
  // "ideal": when the chosen one is unplugged, the usual one takes over.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { ...(microphone ? { deviceId: { ideal: microphone } } : {}), channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).catch((e: unknown) => { take(false); throw new Error(reason(e)) })
  const context = new AudioContext()
  const drop = (): void => { for (const t of stream.getTracks()) { t.onended = null; t.stop() } if (context.state !== 'closed') void context.close(); take(false) }
  try {
    await context.audioWorklet.addModule(tap)
    const node = new AudioWorkletNode(context, 'tap', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' })
    let last: () => void = () => {}
    const ended = new Promise<void>((r) => { last = r })
    node.port.onmessage = ({ data }: MessageEvent<{ sound: Int16Array; loud: number } | null>) => { if (data) onSound(base64(data.sound), data.loud); else last() }
    context.createMediaStreamSource(stream).connect(node)
    await context.resume()
    for (const t of stream.getTracks()) t.onended = onLost
    return { drop, end: async () => {
      await new Promise((r) => setTimeout(r, 320))
      node.port.postMessage(null)
      await Promise.race([ended, new Promise((r) => setTimeout(r, 1_000))])
      drop()
    } }
  } catch (e) { drop(); throw e }
}
/** Use labels already on screen, without inspecting other windows. */
export function screenHints(): string[] {
  return Array.from(document.querySelectorAll<HTMLElement>('h1, h2, [aria-current="page"]'))
    .filter((node) => node.getClientRects().length > 0)
    .map((node) => (node.getAttribute('aria-label') ?? node.textContent ?? '').trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 10)
}

export function base64(sound: Int16Array): string {
  let text = ''
  for (const b of new Uint8Array(sound.buffer, sound.byteOffset, sound.byteLength)) text += String.fromCharCode(b)
  return btoa(text)
}
export function reason(e: unknown): string {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError') return 'The app may not use the microphone. Allow it in the privacy settings of your computer.'
  if (name === 'NotFoundError') return 'No microphone was found.'
  if (name === 'NotReadableError') return 'The microphone can\'t be used right now. Another program may be using it.'
  return `The microphone could not be opened: ${e instanceof Error ? e.message : String(e)}`
}
