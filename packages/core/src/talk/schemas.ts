import { z } from 'zod'
import type { TalkApi } from '@app/shared'

const id = z.string().min(1).max(100), one = z.strictObject({ id }), speed = z.number().min(0.7).max(1.4)
const nothing = z.undefined().or(z.null()).or(z.strictObject({}))
const voice = z.strictObject({ id: z.string().min(1).max(220) })
const part = z.strictObject({ what: z.enum(['voice', 'turn', 'name']).optional() }).or(z.undefined()).or(z.null())
export const talkSchemas: Record<keyof TalkApi, z.ZodType> = {
  'talk.voices.list': nothing,
  'talk.voices.add': z.strictObject({ path: z.string().min(1).max(4_000), name: z.string().trim().min(1).max(40).regex(/^[^<>\p{C}]+$/u).optional(), language: z.enum(['en-US', 'en-GB']).optional(), gender: z.enum(['woman', 'man']).optional() }),
  'talk.voices.open': z.strictObject({ id: z.string().max(250) }),
  'talk.voices.search': z.strictObject({ text: z.string().trim().max(100) }),
  'talk.voices.get': voice, 'talk.voices.stop': voice, 'talk.voices.delete': voice, 'talk.voices.choose': voice, 'talk.voices.try': voice,
  'talk.status': nothing,
  'talk.set': z.strictObject({ speed, cutIn: z.boolean(), patience: z.number().int().min(400).max(2_000), quick: z.boolean(), byName: z.boolean(), phrase: z.string().trim().min(1).max(60).nullable() }).partial(),
  'talk.download': part, 'talk.pause': part, 'talk.remove': part,
  'talk.start': z.strictObject({ id, sessionId: z.string().min(1).max(300), called: z.boolean().optional(), voiceChanges: z.boolean().optional(), hints: z.array(z.string().max(200)).max(20).optional() }),
  'talk.wait': z.strictObject({ id }), 'talk.wait.sound': z.strictObject({ id, sound: z.string().max(100_000) }), 'talk.wait.end': z.strictObject({ id }),
  // Up to about ten seconds at once.
  'talk.sound': z.strictObject({ id, sound: z.string().max(450_000) }),
  'talk.played': z.strictObject({ id, n: z.number().int().min(0).max(1e9) }),
  'talk.hush': one,
  'talk.mute': z.strictObject({ id, muted: z.boolean() }),
  'talk.end': one,
  'talk.sample': z.strictObject({ speed }),
  'talk.read': z.strictObject({ sessionId: z.string().min(1).max(300), messageId: z.string().min(1).max(300), n: z.number().int().min(0).max(1e6) }),
}
