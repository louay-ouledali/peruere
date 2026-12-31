import { z } from 'zod'
import type { VoiceApi } from '@app/shared'

const id = z.string().min(1).max(300)
const model = z.strictObject({ model: id })
const nothing = z.undefined().or(z.null()).or(z.strictObject({}))
export const voiceSchemas: Record<keyof VoiceApi, z.ZodType> = {
  'voice.status': nothing,
  'voice.sounds': z.strictObject({ on: z.boolean() }),
  'voice.set': z.strictObject({ model: id, language: z.string().max(20), microphone: z.string().min(1).max(500).nullable(), where: z.enum(['processor', 'card']), words: z.string().max(1_000), sounds: z.boolean() }).partial(),
  'voice.download': model, 'voice.pause': model, 'voice.remove': model,
  'voice.start': z.strictObject({ id, sessionId: id.optional(), hints: z.array(z.string().max(200)).max(20).optional() }),
  'voice.sound': z.strictObject({ id, sound: z.string().max(4_000_000) }),
  'voice.finish': z.strictObject({ id }),
  'voice.rewrite': z.strictObject({ id, sessionId: id, way: z.enum(['clean', 'prompt']), text: z.string().min(1).max(200_000) }),
  'voice.stop': z.strictObject({ id }),
}
