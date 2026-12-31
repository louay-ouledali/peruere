import { createHash, X509Certificate } from 'node:crypto'
import { isIP } from 'node:net'
import { hostname } from 'node:os'
import { connect } from 'node:tls'
import { http } from '../util/http.ts'

const WRONG_LINE = 'This is not a line to join your company. Ask them for a new line.'
const UNREACHABLE = "Your company's server could not be reached. Check the connection and try again."
const TIMEOUT = 20_000

function pinOf(cert: X509Certificate): string {
  return createHash('sha256').update(cert.publicKey.export({ type: 'spki', format: 'der' })).digest('hex')
}

/** Look at the peer without sending any application data. */
async function certificate(url: URL, signal: AbortSignal): Promise<X509Certificate> {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const socket = connect({ host, port: Number(url.port || 443), servername: isIP(host) ? undefined : host, rejectUnauthorized: false })
    const abort = () => socket.destroy(signal.reason as Error)
    signal.addEventListener('abort', abort, { once: true })
    socket.once('close', () => {
      signal.removeEventListener('abort', abort)
      reject(new Error(UNREACHABLE))
    })
    socket.once('error', reject)
    socket.once('secureConnect', () => {
      const peer = socket.getPeerX509Certificate()
      socket.destroy()
      if (peer) resolve(peer)
      else reject(new Error(UNREACHABLE))
    })
  })
}

export async function joinCompany(line: string): Promise<{ address: string; key: string; cert: string }> {
  const parts = /^peruere-join:(https:\/\/(?:\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+):[0-9]{1,5})#([ABCDEFGHJKMNPQRSTUVWXYZ23456789]{20})#([0-9A-Fa-f]{64})$/.exec(line.trim())
  if (!parts) throw new Error(WRONG_LINE)
  let url: URL
  try { url = new URL(parts[1]!) } catch { throw new Error(WRONG_LINE) }
  if (url.port === '0') throw new Error(WRONG_LINE)
  const signal = AbortSignal.timeout(TIMEOUT)
  const peer = await certificate(url, signal).catch(() => { throw new Error(UNREACHABLE) })
  if (pinOf(peer) !== parts[3]!.toLowerCase()) throw new Error("This isn't the server your company named. Ask them for a new line.")
  const cert = peer.toString()
  const reply = await http(url.origin + '/join', { ca: cert, signal, body: { code: parts[2], device: hostname() } }).catch((e: unknown) => {
    if (certificateError(e)) throw new Error("Your company's certificate could not be checked. Ask them for a new line.")
    throw new Error(UNREACHABLE)
  })
  if (reply.status !== 200) {
    await reply.text(20_000).catch(() => '')
    if (reply.status === 410) throw new Error('This line is too old. Ask your company for a new line.')
    if (reply.status === 409) throw new Error('This line has already been used. Ask your company for a new line.')
    if (reply.status === 403) throw new Error('This line is too old or has already been used. Ask your company for a new line.')
    if (reply.status === 429) throw new Error('Joining is paused. Try again in ten minutes.')
    throw new Error("Your company's server could not accept this line. Ask them for a new line.")
  }
  const result = await reply.json<{ key?: unknown }>().catch(() => {
    if (signal.aborted) throw new Error(UNREACHABLE)
    return null
  })
  if (!result || typeof result.key !== 'string' || !/^[0-9a-f]{64}$/.test(result.key)) throw new Error("Your company's server did not give this computer a key.")
  return { address: url.origin + '/v1', key: result.key, cert }
}

export const certificateError = (e: unknown): boolean => /CERT|SELF_SIGNED|UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER/.test((e as { code?: string } | null)?.code ?? '')

export async function renewedCertificate(address: string, previous: string, signal?: AbortSignal): Promise<string | null> {
  const timeout = AbortSignal.timeout(TIMEOUT)
  const peer = await certificate(new URL(address), signal ? AbortSignal.any([timeout, signal]) : timeout)
  return pinOf(peer) === pinOf(new X509Certificate(previous)) ? peer.toString() : null
}
