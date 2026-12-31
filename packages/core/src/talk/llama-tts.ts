import type { VoicePack } from '@app/shared'

/** Interface for a future local llama-tts integration. Its only synthesis operation takes a fixed speaker ID. */
export interface FixedTtsEngine {
  id: string
  open(files: ReadonlyMap<string, string>, signal?: AbortSignal): Promise<FixedTtsSession>
}

export interface FixedTtsSession {
  properties(signal?: AbortSignal): Promise<{
    frontend: string
    sampleRate: number
    fixedSpeakers: readonly string[]
  }>
  speak(text: string, speaker: string, signal?: AbortSignal): Promise<Int16Array>
  close(): Promise<void>
}

/** Soprano's fixed-speaker adapter. No production code constructs it. */
export class LlamaTts {
  #engine: FixedTtsEngine
  constructor(engine: FixedTtsEngine) { this.#engine = engine }

  async open(pack: VoicePack, files: ReadonlyMap<string, string>, signal?: AbortSignal) {
    if (pack.frontend !== 'llama-tts' || pack.engine.id !== this.#engine.id || !pack.speaker) throw new Error('This pack needs a fixed-speaker llama-tts engine.')
    const speaker = pack.speaker
    const components = new Map<string, string>()
    for (const { role } of pack.files) {
      const file = files.get(role)
      if (!file || components.has(role)) throw new Error(`The ${role} component is missing or ambiguous.`)
      components.set(role, file)
    }

    signal?.throwIfAborted()
    const session = await this.#engine.open(components, signal)
    try {
      const properties = await session.properties(signal)
      signal?.throwIfAborted()
      if (properties.frontend !== pack.frontend || properties.sampleRate !== pack.sampleRate || !properties.fixedSpeakers.includes(speaker)) {
        throw new Error('The engine does not expose this fixed speaker at the pack’s sample rate.')
      }
      return {
        sampleRate: properties.sampleRate,
        say: async (text: string, stop?: AbortSignal) => {
          stop?.throwIfAborted()
          const sound = await session.speak(text, speaker, stop)
          stop?.throwIfAborted()
          if (!sound.length) throw new Error('The engine returned no sound.')
          return sound
        },
        close: () => session.close(),
      }
    } catch (error) {
      await session.close()
      throw error
    }
  }
}
