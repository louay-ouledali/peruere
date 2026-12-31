type Cue = 'talk' | 'dictate'

/** Let the cue finish leaving the speaker before opening microphone capture. */
export async function voiceCue(kind: Cue, enabled: boolean): Promise<void> {
  if (!enabled || typeof AudioContext === 'undefined') return
  const context = new AudioContext()
  try {
    let waiting: ReturnType<typeof setTimeout> | undefined
    try {
      await Promise.race([context.resume(), new Promise<void>((end) => { waiting = setTimeout(end, 400) })])
    } finally { clearTimeout(waiting) }
    if (context.state !== 'running') return
    const notes = kind === 'talk' ? [[440, 0, 0.15], [587, 0.16, 0.19]] : [[180, 0, 0.12]]
    const start = context.currentTime + 0.015
    await new Promise<void>((end) => {
      notes.forEach(([hz, offset, length], i) => {
        const tone = context.createOscillator(), gain = context.createGain()
        const at = start + offset!, until = at + length!
        tone.frequency.value = hz!
        gain.gain.setValueAtTime(0, at)
        gain.gain.linearRampToValueAtTime(0.1, at + 0.012)
        gain.gain.exponentialRampToValueAtTime(0.001, until - 0.005)
        gain.gain.linearRampToValueAtTime(0, until)
        tone.connect(gain).connect(context.destination)
        if (i === notes.length - 1) tone.onended = () => end()
        tone.start(at)
        tone.stop(until)
      })
    })
    await new Promise((end) => setTimeout(end, 45 + 1000 * (context.outputLatency || context.baseLatency || 0)))
  } finally { await context.close() }
}
