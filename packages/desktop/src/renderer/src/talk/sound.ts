import { TALK_RATE, type TalkPiece } from '@app/shared'
import { client } from '../lib/client'
import { base64, reason } from '../voice/recorder'
import tap from '../voice/tap.js?url&no-inline'

export interface TalkSound {
  /** Loudness right now, 0 to 1, smoothed over about 60 ms. Cheap enough for every frame. */
  loud(): { voice: number; person: number }
  /** The piece that is being played, or null. */
  playing(): TalkPiece | null
  /** Closes the microphone's track for the service, not the talk. */
  mute(muted: boolean): void
  /** Lets go of microphone and speaker. */
  end(): void
}

/** 64 ms of sound at once: two pieces for the ear. */
const PIECE = 1_024
const FADE = 0.06

interface Queued { piece: TalkPiece; node: AudioBufferSourceNode; volume: GainNode; from: number; to: number }

/** The microphone and the voice of one talk. It sends what it hears, plays what comes back without gaps, and says what was heard to its end. */
export async function openTalkSound(o: { id: string; microphone: string | null; /** The microphone was unplugged. */ onLost: () => void; /** Another piece is being played, or none. */ onPiece: (p: TalkPiece | null) => void }): Promise<TalkSound> {
  // The browser takes the voice out of what the microphone hears. Otherwise the voice would cut itself off.
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { ...(o.microphone ? { deviceId: { ideal: o.microphone } } : {}), channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: false } }).catch((e: unknown) => { throw new Error(reason(e)) })
  const ear = new AudioContext(), mouth = new AudioContext({ sampleRate: TALK_RATE.out, latencyHint: 'interactive' })
  const offs: (() => void)[] = []
  let queue: Queued[] = [], told: TalkPiece | null = null, silent = -1, muted = false, over = false
  const end = (): void => {
    if (over) return
    over = true
    for (const off of offs) off()
    for (const t of stream.getTracks()) { t.onended = null; t.stop() }
    for (const q of queue) q.node.onended = null
    queue = []
    for (const c of [ear, mouth]) if (c.state !== 'closed') void c.close()
  }
  try {
    const hears = ear.createAnalyser(), speaks = mouth.createAnalyser()
    speaks.connect(mouth.destination)
    const now = (): TalkPiece | null => queue.find((q) => q.to > mouth.currentTime)?.piece ?? null
    const tell = (): void => { const p = queue[0]?.piece ?? null; if (p !== told) { told = p; o.onPiece(p) } }

    offs.push(client.on('talk.piece', (piece) => {
      // One that was cut off while it was on its way.
      if (over || piece.id !== o.id || piece.n <= silent) return
      const numbers = samples(piece.sound), sound = mouth.createBuffer(1, Math.max(1, numbers.length), TALK_RATE.out)
      sound.copyToChannel(numbers, 0)
      const node = mouth.createBufferSource(), volume = mouth.createGain(), from = Math.max(mouth.currentTime + 0.01, queue.at(-1)?.to ?? 0)
      node.buffer = sound
      node.connect(volume).connect(speaks)
      const mine: Queued = { piece, node, volume, from, to: from + sound.duration }
      node.onended = () => {
        if (!queue.includes(mine)) return
        queue = queue.filter((q) => q !== mine)
        tell()
        client.ask('talk.played', { id: o.id, n: piece.n }).catch(() => {}) // the talk may be over
      }
      node.start(from)
      queue.push(mine)
      tell()
    }), client.on('talk.quiet', ({ id, upTo }) => {
      if (over || id !== o.id) return
      silent = Math.max(silent, upTo)
      const at = mouth.currentTime
      for (const q of queue.filter((x) => x.piece.n <= upTo)) {
        if (q.from > at) { q.node.stop(); continue }
        q.volume.gain.setValueAtTime(1, at)
        q.volume.gain.linearRampToValueAtTime(0, at + FADE)
        q.node.stop(at + FADE)
      }
      queue = queue.filter((q) => q.piece.n > upTo)
      tell()
    }))

    await ear.audioWorklet.addModule(tap)
    if (over) throw new Error('This talk is over.')
    const node = new AudioWorkletNode(ear, 'tap', { numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit', processorOptions: { size: PIECE } })
    node.port.onmessage = ({ data }: MessageEvent<{ sound: Int16Array } | null>) => { if (data && !muted && !over) client.ask('talk.sound', { id: o.id, sound: base64(data.sound) }).catch(() => {}) } // the service tells when the talk is over
    const source = ear.createMediaStreamSource(stream)
    source.connect(node)
    source.connect(hears)
    await Promise.all([ear.resume(), mouth.resume()])
    for (const t of stream.getTracks()) t.onended = () => { if (!over) o.onLost() }

    const voice = meter(speaks), person = meter(hears)
    return {
      loud: () => (over ? { voice: 0, person: 0 } : { voice: voice(), person: muted ? 0 : person() }),
      playing: () => (over ? null : now()),
      mute: (m) => { muted = m; for (const t of stream.getTracks()) t.enabled = !m },
      end,
    }
  } catch (e) { end(); throw e }
}

/** Sound as the player wants it. */
export function samples(sound: string): Float32Array<ArrayBuffer> {
  const text = atob(sound), out = new Float32Array(text.length >> 1)
  for (let i = 0; i < out.length; i++) { const v = text.charCodeAt(2 * i) | (text.charCodeAt(2 * i + 1) << 8); out[i] = (v > 32_767 ? v - 65_536 : v) / 32_768 }
  return out
}
/** How loud it is for a person: very quiet is 0, a raised voice is 1. */
export function loudness(sound: Float32Array): number {
  let sum = 0
  for (const v of sound) sum += v * v
  return Math.max(0, Math.min(1, (10 * Math.log10(sum / Math.max(1, sound.length) + 1e-12) + 50) / 40))
}
function meter(from: AnalyserNode): () => number {
  from.fftSize = 512
  const box = new Float32Array(from.fftSize)
  let last = 0, at = performance.now()
  return () => {
    from.getFloatTimeDomainData(box)
    const t = performance.now(), share = 1 - Math.exp((at - t) / 60)
    at = t
    last += (loudness(box) - last) * share
    return last
  }
}
