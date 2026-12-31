import type { IncomingMessage, ServerResponse } from 'node:http'
import { Problem, object } from './settings.ts'

export const MAX_BODY = 32 * 1024 * 1024

export async function body(req: IncomingMessage, limit = MAX_BODY): Promise<Record<string, unknown>> {
  if (Number(req.headers['content-length']) > limit) {
    req.resume()
    throw new Problem(413, 'The request is too large.')
  }
  let length = 0
  const chunks: Buffer[] = []
  for await (const chunk of req.iterator({ destroyOnReturn: false }) as AsyncIterable<Buffer>) {
    length += chunk.length
    if (length > limit) {
      req.resume()
      throw new Problem(413, 'The request is too large.')
    }
    chunks.push(chunk)
  }
  try {
    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (object(value)) return value
  } catch { /* Use a fixed message. */ }
  throw new Problem(400, 'Send a JSON object.')
}

export function json(res: ServerResponse, status: number, value: unknown): void {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}

export function failure(res: ServerResponse, error: unknown): void {
  if (res.destroyed || res.writableEnded) return
  const status = error instanceof Problem ? error.status : 500
  const message = error instanceof Problem ? error.message : 'The server could not finish the request.'
  const payload = { error: { message } }
  if (res.headersSent) res.end('data: ' + JSON.stringify(payload) + '\n\n')
  else json(res, status, payload)
}

export function bearer(req: IncomingMessage): string {
  return /^Bearer ([!-~]+)$/i.exec(req.headers.authorization ?? '')?.[1] ?? ''
}
