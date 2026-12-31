import { letterOf } from '../web/page.ts'

/** A mail as its bytes, read into words (RFC 5322, 2045 to 2047 and 2231). Only what a person would read: text, and the names of what is attached. */
export interface Head { [name: string]: string | undefined }
export interface Mail { head: Head; text: string; files: string[] }

const DEEP = 8, PARTS = 100

/** The bytes in the letters they were written in, or the best guess when the set is not known. */
export function decoded(bytes: Buffer, set = 'utf-8'): string {
  try { return new TextDecoder(set.trim().toLowerCase() || 'utf-8').decode(bytes) } catch { return new TextDecoder('utf-8').decode(bytes) }
}
const fromQ = (t: string): Buffer => {
  const out: number[] = []
  for (let i = 0; i < t.length; i++) {
    const hex = t[i] === '=' ? /^[0-9A-Fa-f]{2}$/.exec(t.slice(i + 1, i + 3))?.[0] : undefined
    if (hex) { out.push(parseInt(hex, 16)); i += 2 } else out.push(t.charCodeAt(i) & 0xff)
  }
  return Buffer.from(out)
}
/** Words in a head such as =?UTF-8?B?…?=. Two beside each other belong together. */
export const words = (value: string): string => value.replace(/(=\?[^?\s]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1')
  .replace(/=\?([^?\s*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_, set: string, how: string, data: string) => decoded(how.toLowerCase() === 'b' ? Buffer.from(data, 'base64') : fromQ(data.replaceAll('_', ' ')), set))

/** The head of a mail or of one of its parts, and where its body begins. */
export function headOf(bytes: Buffer): { head: Head; body: Buffer } {
  const crlf = bytes.indexOf('\r\n\r\n'), lf = bytes.indexOf('\n\n'), at = crlf >= 0 && (lf < 0 || crlf < lf) ? crlf : lf
  const raw = at < 0 ? bytes : bytes.subarray(0, at), body = at < 0 ? Buffer.alloc(0) : bytes.subarray(at + (at === crlf ? 4 : 2))
  let text = raw.toString('utf8')
  if (text.includes('\ufffd')) text = decoded(raw, 'windows-1252')
  const head: Head = Object.create(null) as Head
  for (const l of text.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const m = /^([!-9;-~]{1,100}):[ \t]*(.*)$/.exec(l), name = m?.[1]!.toLowerCase()
    if (name && head[name] === undefined) head[name] = m![2]!.slice(0, 4_000)
  }
  return { head, body }
}
/** `text/plain; charset="x"` as the kind and what stands after it, with the long form of RFC 2231 put together. */
function typed(value: string | undefined): { kind: string; more: Map<string, string> } {
  const all = value ?? '', semicolon = all.indexOf(';'), more = new Map<string, string>(), pieces = new Map<string, string[]>(), sets = new Map<string, string>()
  for (const m of (semicolon < 0 ? '' : all.slice(semicolon)).matchAll(/;\s*([^\s=;*]+)(\*\d{1,2})?(\*)?\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]*))/g)) {
    const name = m[1]!.toLowerCase(), written = m[4] !== undefined ? m[4].replace(/\\(.)/g, '$1') : m[5]!.trim()
    if (!m[2] && !m[3]) { more.set(name, written); continue }
    let part = written
    if (m[3]) {
      const first = !m[2] || m[2] === '*0', named = first ? /^([^']*)'[^']*'([\s\S]*)$/.exec(part) : null
      if (named) { sets.set(name, named[1]!); part = named[2]! }
      part = part.replace(/%([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    } else part = Buffer.from(part, 'utf8').toString('latin1')
    const list = pieces.get(name) ?? []
    list[m[2] ? Number(m[2].slice(1)) : 0] = part
    pieces.set(name, list)
  }
  for (const [name, list] of pieces) more.set(name, decoded(Buffer.from(list.join(''), 'latin1'), sets.get(name)))
  return { kind: (semicolon < 0 ? all : all.slice(0, semicolon)).trim().toLowerCase(), more }
}
function unpacked(body: Buffer, how: string | undefined): Buffer {
  const way = how?.trim().toLowerCase()
  if (way === 'base64') return Buffer.from(body.toString('latin1').replace(/[^A-Za-z0-9+/=]/g, ''), 'base64')
  if (way !== 'quoted-printable') return body
  return fromQ(body.toString('latin1').replace(/[ \t]+(?=\r?\n)/g, '').replace(/=\r?\n/g, ''))
}
/** The parts between the lines of the boundary. A mail that was cut off still gives what it has. */
function split(body: Buffer, boundary: string): Buffer[] {
  const mark = Buffer.from(`--${boundary}`), out: Buffer[] = []
  let from = -1
  for (let at = body.indexOf(mark); at >= 0 && out.length < PARTS; at = body.indexOf(mark, at + mark.length)) {
    if (at > 0 && body[at - 1] !== 0x0a) continue
    if (from >= 0) out.push(body.subarray(from, Math.max(from, at - (body[at - 2] === 0x0d ? 2 : 1))))
    if (body.subarray(at + mark.length, at + mark.length + 2).toString('latin1') === '--') return out
    const line = body.indexOf('\n', at + mark.length)
    from = line < 0 ? body.length : line + 1
  }
  if (from >= 0 && from < body.length && out.length < PARTS) out.push(body.subarray(from))
  return out
}

interface Found { plain: string[]; page: string[]; files: string[] }
function walk(bytes: Buffer, out: Found, deep: number): void {
  const { head, body } = headOf(bytes), type = typed(head['content-type']), disposed = typed(head['content-disposition'])
  const name = disposed.more.get('filename') ?? type.more.get('name'), kind = type.kind || 'text/plain'
  if (name !== undefined || disposed.kind === 'attachment' || kind === 'message/rfc822') { out.files.push(words(name ?? (kind === 'message/rfc822' ? 'a mail' : 'a file')).replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 200)); return }
  if (kind.startsWith('multipart/')) {
    const boundary = type.more.get('boundary')
    if (!boundary || deep >= DEEP) return
    for (const part of split(body, boundary)) walk(part, out, deep + 1)
    return
  }
  if (kind !== 'text/plain' && kind !== 'text/html') { out.files.push(`a ${kind.slice(0, 60)}`); return }
  const text = decoded(unpacked(body, head['content-transfer-encoding']), type.more.get('charset')).replace(/\r\n/g, '\n')
  if (kind === 'text/html') out.page.push(text); else out.plain.push(text)
}
export function readMail(bytes: Buffer): Mail {
  const out: Found = { plain: [], page: [], files: [] }
  walk(bytes, out, 0)
  return { head: headOf(bytes).head, text: out.plain.join('\n').trim() || out.page.map(letterOf).join('\n').trim(), files: out.files }
}
