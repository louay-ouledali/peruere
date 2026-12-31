import type { WebSocket } from 'ws'
import type { z } from 'zod'
import type { ServerFrame, Topic } from '@app/shared'
import { message } from '../util/text.ts'

/** The owner has to show that it is them. */
export class NeedsOwner extends Error { constructor() { super('This needs your fingerprint.') } }

/** The requests of a live talk that is going on. */
export const TALKING = /^talk\.(start|sound|played|hush|mute|end)$/

export interface Talk {
  /** Every request this side may make. What isn't listed doesn't exist. */
  schemas: Record<string, z.ZodType>
  run: (method: string, input: unknown) => unknown
  listen: (send: (topic: Topic, data: unknown) => void) => () => void
  /** Checks the owner's proof, and gives back the input it was made for. */
  proven?: (method: string, proof: unknown) => unknown
  /** Throws when this request may not run, or not without a proof. */
  permit?: (method: string, input: unknown, proven: boolean) => void
  /** Asked before every request. */
  allowed?: () => boolean
  /** A reader this far behind is cut off, in bytes. */
  behind?: number
}
/** One open line to a window or a phone: requests come in, answers and news go out. */
export function talk(ws: WebSocket, t: Talk): void {
  const send = (frame: ServerFrame): void => {
    if (ws.readyState !== ws.OPEN) return
    if (t.behind && ws.bufferedAmount > t.behind) return ws.terminate()
    ws.send(JSON.stringify(frame))
  }
  const stop = t.listen((topic, data) => send({ topic, data }))
  ws.on('close', stop)
  ws.on('error', stop)
  ws.on('message', async (raw) => {
    let id = -1
    try {
      const frame = JSON.parse(String(raw)) as { id?: unknown; method?: unknown; params?: unknown; proof?: unknown } | null
      if (typeof frame?.id !== 'number' || typeof frame.method !== 'string') throw new Error('Unknown request.')
      id = frame.id
      if (t.allowed && !t.allowed()) return ws.terminate()
      if (!Object.hasOwn(t.schemas, frame.method)) throw new Error('Unknown request.')
      const proven = frame.proof !== undefined && !!t.proven
      const input = t.schemas[frame.method]!.safeParse(proven ? t.proven!(frame.method, frame.proof) : frame.params)
      if (!input.success) throw new Error(`This request is not valid: ${input.error.issues[0]?.path.join('.') || 'input'} ${input.error.issues[0]?.message ?? ''}`.trim())
      t.permit?.(frame.method, input.data, proven)
      send({ id, ok: true, result: (await t.run(frame.method, input.data ?? undefined)) ?? null })
    } catch (error) {
      send({ id, ok: false, error: message(error), ...(error instanceof NeedsOwner ? { needs: 'owner' as const } : {}) })
    }
  })
}
