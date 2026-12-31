import { create } from 'zustand'
import type { VoiceStatus } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt } from '../lib/store.ts'

/** What the voice module says about its models and settings. */
export const useVoice = create<{ status: VoiceStatus | null; /** A recording has the microphone. */ taken: boolean }>(() => ({ status: null, taken: false }))
client.on('voice', (status) => useVoice.setState({ status }))
export const refreshVoice = (): Promise<void> => attempt(async () => { useVoice.setState({ status: await client.ask('voice.status') }) }).then(() => {})
