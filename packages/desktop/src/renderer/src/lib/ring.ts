import { useTold } from './tell.ts'
import { EVERYWHERE, useShelf } from './shelf.ts'

let audio: AudioContext | undefined
async function ready(): Promise<void> {
  try {
    audio ??= new AudioContext()
    if (audio.state !== 'running') await audio.resume()
  } catch { /* Try again on the next gesture. */ }
}

function ring(): boolean {
  const { until } = useTold.getState().quiet
  if (until && Date.parse(until) > Date.now()) return true
  audio ??= new AudioContext()
  if (audio.state !== 'running') return false
  const start = audio.currentTime
  for (const [i, hz] of [440, 554].entries()) {
    const at = start + i * 0.16, note = audio.createOscillator(), gain = audio.createGain()
    note.frequency.value = hz
    gain.gain.setValueAtTime(0, at)
    gain.gain.linearRampToValueAtTime(0.055, at + 0.025)
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.19)
    note.connect(gain); gain.connect(audio.destination)
    note.start(at); note.stop(at + 0.2)
    note.onended = () => { note.disconnect(); gain.disconnect() }
  }
  return true
}

export function followRing(): void {
  const started = Date.now(), sounded = new Set<string>(), waiting = new Set<string>()
  let timer: ReturnType<typeof setTimeout> | undefined
  const check = (retry = false): void => {
    clearTimeout(timer)
    const now = Date.now()
    let next = Infinity
    for (const t of useShelf.getState()[EVERYWHERE] ?? []) {
      if (t.is.kind !== 'live' || t.is.live.kind !== 'countdown') continue
      const { scheduleId, until } = t.is.live, end = Date.parse(until)
      const key = `${scheduleId} ${until}`
      if (end <= started || sounded.has(key)) continue
      if (end <= now) {
        if (waiting.has(key) && !retry) continue
        try {
          if (ring()) { sounded.add(key); waiting.delete(key); continue }
        } catch { /* The sound could not play. */ }
        // A new sound needs a moment before it runs. Where it isn't allowed yet, this goes on with the first touch.
        if (!waiting.has(key)) { waiting.add(key); void ready().then(() => { if (audio?.state === 'running') check(true) }) }
      } else if (end < next) next = end
    }
    if (Number.isFinite(next)) timer = setTimeout(check, Math.min(next - now, 2_147_483_647))
  }
  const gesture = (): void => { void ready().then(() => check(true)) }
  addEventListener('pointerdown', gesture)
  addEventListener('keydown', gesture)
  document.addEventListener('visibilitychange', () => check())
  useShelf.subscribe(() => check())
  check()
}
