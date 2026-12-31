import type { ChatFile, FileKind } from '@app/shared'
import { cleanName, sizeOf } from '../control/files.ts'

/** What stands in the place of a page without words, such as a scan. It is for a model that reads the file, and never the content of it. */
export const NO_WORDS = '(No text on this page, only a picture or nothing.)'

/** What the app can't take, said so that the user knows what to do. */
export class Unfit extends Error { override name = 'Unfit' }
/** The largest picture that is taken: a phone of today makes about half of this. */
const MOST_DOTS = 200e6

const head = (b: Buffer, ...hex: string[]): boolean => hex.some((h) => b.subarray(0, h.length / 2).toString('hex') === h)
const PICTURES: [ending: string, type: string, is: (b: Buffer) => boolean][] = [
  ['png', 'image/png', (b) => head(b, '89504e470d0a1a0a')], ['jpg', 'image/jpeg', (b) => head(b, 'ffd8ff')], ['gif', 'image/gif', (b) => /^GIF8[79]a/.test(b.toString('latin1', 0, 6))],
  ['webp', 'image/webp', (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'], ['avif', 'image/avif', (b) => /^ftypavi[fs]/.test(b.toString('latin1', 4, 12))], ['bmp', 'image/bmp', (b) => b.toString('latin1', 0, 2) === 'BM' && b.readUInt32LE(6) === 0],
]
const OFFICE: Record<string, [FileKind, string]> = {
  docx: ['word', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  xlsx: ['excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  pptx: ['powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
}
/** Text that Windows runs when someone opens it. A model may read it, but the app never hands one out. */
const RUNS = /^(exe|dll|msi|bat|cmd|com|pif|scr|vbs|vbe|jse|wsf|wsh|hta|reg|lnk|url|scf|inf|msc|cpl|jar|chm|application|appref-ms|settingcontent-ms|library-ms|search-ms|desktop|command)$/
const TABLES = /^(csv|tsv)$/, PLAIN = /^(txt|md|markdown|log|srt|ics)$/, WEB = /^(html?|xhtml|svg|mht|mhtml|xml|xsl)$/

export const endingOf = (name: string): string => /\.([^.]*)$/.exec(name)?.[1]?.toLowerCase() ?? ''

/** Text in the ways it is written on computers, or null when it isn't text. */
export function textOf(data: Buffer): string | null {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data)
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(data) } catch { text = new TextDecoder('windows-1252').decode(data) }
  const odd = text.slice(0, 200_000).match(/[\u0000-\u0008\u000e-\u001a\u001c-\u001f]/g)?.length ?? 0
  return text.includes('\u0000') || odd > text.length / 500 ? null : text
}

export type Known = Pick<ChatFile, 'name' | 'kind' | 'type' | 'opens'>
/** What a file is. The content decides, not the name: a program called holiday.jpg is still a program. */
export function known(raw: string, data: Buffer, out = false): Known {
  let name = cleanName(raw.trim() || 'file')
  const end = endingOf(name)
  if (!data.length) throw new Unfit(`${name} is empty.`)
  if (head(data, '4d5a', '7f454c46', 'cafebabe', 'feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', '4c00000001140200')) throw new Unfit(`${name} is a program. Programs can't be sent here.`)
  const picture = data.length > 16 ? PICTURES.find(([, , is]) => is(data)) : undefined
  if (picture) {
    // Drawing one of these would take gigabytes of memory.
    const size = sizeOf(data)
    if (size && size.width * size.height > MOST_DOTS) throw new Unfit(`${name} is ${size.width} by ${size.height} dots, which is too large to open, so make it smaller and add it again.`)
    if (picture[0] === 'png' && !data.includes('IEND')) throw new Unfit(`${name} is cut off, so get it again or save it anew.`)
    if (end !== picture[0] && !(picture[0] === 'jpg' && end === 'jpeg')) name = `${end ? name.slice(0, -end.length - 1) : name}.${picture[0]}`
    return { name, kind: 'picture', type: picture[1], opens: true }
  }
  // Only what the app itself spoke. Nobody could read one from outside.
  if (out && head(data, '52494646') && data.toString('latin1', 8, 12) === 'WAVE') return { name, kind: 'sound', type: 'audio/wav', opens: true }
  if (/^ftyp(hei[cxms]|mif1)/.test(data.toString('latin1', 4, 12))) throw new Unfit(`${name} is a picture in Apple's HEIC form, which this app can't read. Save it as JPEG first.`)
  if (data.subarray(0, 1_024).includes('%PDF-')) return { name: end === 'pdf' ? name : `${name}.pdf`, kind: 'pdf', type: 'application/pdf', opens: true }
  if (head(data, 'd0cf11e0a1b11ae1')) throw new Unfit(/^(docx|xlsx|pptx)$/.test(end) ? `${name} is locked with a password. Save it without one first.` : `${name} is in the old form of Office, which can hold hidden programs. Save it as .docx, .xlsx or .pptx first.`)
  if (head(data, '504b0304', '504b0506')) {
    if (/^(docm|dotm|xlsm|xltm|xlam|pptm|potm|ppam|ppsm)$/.test(end)) throw new Unfit(`${name} can hold macros, which are small programs. Save it without them, as .docx, .xlsx or .pptx.`)
    const office = Object.hasOwn(OFFICE, end) ? OFFICE[end] : undefined
    if (!office) throw new Unfit(end === 'pdf' || PICTURES.some(([e]) => e === end) ? `The content of ${name} is not what its name says, so give it the ending that fits.` : `${name} is a packed file. Unpack it and send what is inside.`)
    return { name, kind: office[0], type: office[1], opens: true }
  }
  const text = textOf(data)
  if (text === null) throw new Unfit(`The app can't read ${name}. It takes pictures, PDF, Word, Excel, PowerPoint, text, tables and code.`)
  if (end === 'pdf' || Object.hasOwn(OFFICE, end) || PICTURES.some(([e]) => e === end) || end === 'jpeg') throw new Unfit(`The content of ${name} is not what its name says, so give it the ending that fits.`)
  if (out && RUNS.test(end)) throw new Unfit(`${name} would run when it is opened, so the app doesn't hand it out.`)
  if (TABLES.test(end)) return { name, kind: 'table', type: 'text/csv', opens: true }
  if (WEB.test(end)) return { name, kind: 'web', type: end === 'svg' ? 'image/svg+xml' : 'text/html', opens: false }
  return { name, kind: 'text', type: 'text/plain', opens: PLAIN.test(end) }
}
