// Runs next to the sound card's clock. Gathers a fifth of a second, or less for a talk, and hands it over as 16 bit numbers, with its loudness.
const RATE = 16_000
const TAPS = 2 * Math.ceil(32 * Math.max(1, sampleRate / RATE)) + 1
const PHASES = 64

// A fractional-delay low-pass FIR at the input rate. Its history spans worklet blocks.
function filters(rate) {
  const cutoff = 0.42 * Math.min(1, RATE / rate)
  return Array.from({ length: PHASES + 1 }, (_, phase) => {
    const kernel = new Float32Array(TAPS)
    let sum = 0
    for (let i = 0; i < TAPS; i++) {
      const t = i - (TAPS - 1) / 2 + phase / PHASES
      const x = 2 * Math.PI * cutoff * t
      const window = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (TAPS - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (TAPS - 1))
      kernel[i] = 2 * cutoff * (x === 0 ? 1 : Math.sin(x) / x) * window
      sum += kernel[i]
    }
    return kernel.map((v) => v / sum)
  })
}

class Tap extends AudioWorkletProcessor {
  constructor({ processorOptions }) {
    super()
    this.box = new Int16Array(processorOptions?.size ?? RATE / 5)
    this.kernels = sampleRate === RATE ? null : filters(sampleRate)
    this.history = new Float32Array(TAPS * 2)
    this.head = 0
    this.clock = 0
    this.at = 0
    this.open = true
    this.port.onmessage = () => {
      if (this.kernels) for (let i = 0; i < (TAPS - 1) / 2; i++) this.sample(0)
      if (this.at) this.give()
      this.open = false
      this.port.postMessage(null)
    }
  }
  give() {
    const sound = this.box.slice(0, this.at)
    let sum = 0
    for (const v of sound) sum += v * v
    this.at = 0
    this.port.postMessage({ sound, loud: Math.sqrt(sum / Math.max(1, sound.length)) / 32768 }, [sound.buffer])
  }
  process([input]) {
    const heard = input[0]
    if (heard && this.open) for (const v of heard) this.sample(v)
    return this.open
  }

  sample(value) {
    if (!this.kernels) { this.put(value); return }
    this.head = (this.head + TAPS - 1) % TAPS
    this.history[this.head] = this.history[this.head + TAPS] = value
    this.clock += RATE
    while (this.clock >= sampleRate) {
      this.clock -= sampleRate
      const kernel = this.kernels[Math.round(this.clock * PHASES / RATE)]
      let sample = 0
      for (let i = 0; i < TAPS; i++) sample += this.history[this.head + i] * kernel[i]
      this.put(sample)
    }
  }

  put(value) {
    this.box[this.at++] = Math.max(-1, Math.min(1, value)) * 32767
    if (this.at === this.box.length) this.give()
  }
}
registerProcessor('tap', Tap)
