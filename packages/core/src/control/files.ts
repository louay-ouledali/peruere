import { constants, copyFileSync, existsSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { Trouble } from './types.ts'

/** The largest file the app fetches from a page. */
export const MOST_BYTES = 200e6

type Check = (head: Buffer, whole: Buffer) => boolean
const starts = (...hex: string[]): Check => (b) => hex.some((h) => b.subarray(0, h.length / 2).toString('hex') === h)
const at = (n: number, text: RegExp): Check => (b) => text.test(b.toString('latin1', n, n + 12))
/** Office files are archives. One with a macro in it can run commands, whatever its name says. */
const office: Check = (b, whole) => starts('504b0304')(b, whole) && !whole.includes('vbaProject') && !whole.includes('activeX')
/** Text, and no script that names the program it is for. */
const text: Check = (b, whole) => !whole.subarray(0, 100_000).includes(0) && !/^\s*#!/.test(b.toString('latin1', 0, 40).replace(/^\u00ef\u00bb\u00bf/, ''))

/** Everything the app saves, by the end of the name, with the proof that the content is what the name says. Whatever isn't here is refused. */
const KINDS: Record<string, Check> = {
  png: starts('89504e470d0a1a0a'), jpg: starts('ffd8ff'), jpeg: starts('ffd8ff'), gif: at(0, /^GIF8[79]a/), webp: at(8, /^WEBP/), avif: at(4, /^ftyp(avif|avis|mif1)/), heic: at(4, /^ftyp(hei[cxms]|mif1)/), bmp: at(0, /^BM/), tif: starts('49492a00', '4d4d002a'), tiff: starts('49492a00', '4d4d002a'),
  pdf: at(0, /^%PDF-/), txt: text, md: text, csv: text, tsv: text, json: text, srt: text, docx: office, xlsx: office, pptx: office, odt: office, ods: office, odp: office, epub: office,
  mp3: (b) => /^ID3/.test(b.toString('latin1', 0, 3)) || (b[0] === 0xff && (b[1]! & 0xe0) === 0xe0), wav: at(8, /^WAVE/), flac: at(0, /^fLaC/), ogg: at(0, /^OggS/), opus: at(0, /^OggS/), m4a: at(4, /^ftyp/), mp4: at(4, /^ftyp/), mov: at(4, /^(ftyp|moov|mdat|wide|free)/), webm: starts('1a45dfa3'), mkv: starts('1a45dfa3'),
}
const PICTURES = ['png', 'jpg', 'gif', 'webp', 'avif', 'heic', 'bmp', 'tif']
const TYPES: Record<string, string> = { 'application/pdf': 'pdf', 'text/plain': 'txt', 'text/csv': 'csv', 'text/markdown': 'md', 'application/json': 'json', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/flac': 'flac', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'application/epub+zip': 'epub' }
const RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)$/i

const ending = (name: string): string => /\.([^.]*)$/.exec(name)?.[1]?.toLowerCase() ?? ''

/** A name that means the same on every system and can't lead out of the folder. */
export function cleanName(raw: string): string {
  const name = raw.normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff\u00ad]/g, '').replace(/[<>:"/\\|?*%]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+|[. ]+$/g, '')
  const end = ending(name), stem = (end ? name.slice(0, -end.length - 1) : name).replace(/[. ]+$/, '')
  const safe = !stem || RESERVED.test(stem.split('.')[0]!.trim()) ? `file ${stem}`.trim() : stem
  return end ? `${safe.slice(0, 100).trimEnd()}.${end}` : safe.slice(0, 100).trimEnd()
}

/** The name a server gives, or the end of the address. */
export function nameFrom(url: string, disposition: string | undefined): string {
  const star = /filename\*\s*=\s*utf-8''([^;]+)/i.exec(disposition ?? '')?.[1], plain = /filename\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;]+))/i.exec(disposition ?? '')
  const read = (s: string): string => { try { return decodeURIComponent(s) } catch { return s } }
  const given = star ? read(star) : plain ? (plain[1]?.replace(/\\(.)/g, '$1') ?? plain[2] ?? '').trim() : ''
  if (given) return given
  try { return read(new URL(url).pathname.split('/').at(-1) ?? '') } catch { return '' }
}

/**
 * The name to save it under, or a reason why it isn't saved. The content decides: a program called holiday.jpg is still a program,
 * and a picture from an address that ends in .php gets the ending it should have.
 */
export function judged(raw: string, type: string | undefined, data: Buffer): { name: string } | { no: string } {
  const head = data.subarray(0, 64)
  let name = raw.trim() ? cleanName(raw) : ''
  // In the folder of a project, files with these names are orders for programs or for the AI.
  if (/^((agents|claude|gemini|copilot-instructions|skill)\.md|(package|composer|tsconfig|settings|launch|tasks|mcp|deno|nx|turbo|vercel)\.json|requirements\.txt|cmakelists\.txt)$/i.test(name)) name = `downloaded ${name}`
  if (!data.length) return { no: 'The file is empty, so there is nothing to save.' }
  if (starts('4d5a', '7f454c46', 'cafebabe', 'feedface', 'feedfacf', 'cefaedfe', 'cffaedfe', '4c00000001140200')(head, data)) return { no: 'This is a program. The app doesn\'t save programs. The user can download it in their own browser if they want it.' }
  const picture = PICTURES.find((k) => KINDS[k]!(head, data))
  const end = ending(name)
  if (picture) { if (!PICTURES.includes(end) && end !== 'jpeg' && end !== 'tiff' || !KINDS[end]!(head, data)) name = `${PICTURES.includes(end) || !end || /^(php|aspx?|jsp|cgi|ashx|img|image)$/.test(end) || end === 'jpeg' ? (end ? name.slice(0, -end.length - 1) : name || 'picture') : name}.${picture}`; return { name } }
  const known = Object.hasOwn(KINDS, end)
  const wanted = known ? end : !end || /^(php|aspx?|jsp|cgi|ashx)$/.test(end) ? TYPES[(type ?? '').split(';')[0]!.trim().toLowerCase()] : undefined
  if (/^\s*(<!doctype html|<html|<head|<script)/i.test(data.toString('latin1', 0, 300))) return { no: 'This is a web page, not a file. Open it, and look for the picture or file on it.' }
  if (!wanted) return { no: `The app saves pictures, documents, sound and video, but no ${end ? `.${end.slice(0, 12)} files` : 'files of an unknown kind'}. They can hold programs or scripts. The user can download it in their own browser if they want it.` }
  if (!KINDS[wanted]!(head, data)) return { no: `The content of this file is not what its name says (.${wanted}), so the app doesn't save it.` }
  return { name: known ? name : `${(end ? name.slice(0, -end.length - 1) : name) || 'file'}.${wanted}` }
}

/** Width and height of a picture, from its first bytes. */
export function sizeOf(b: Buffer): { width: number; height: number } | null {
  try {
    const hex = b.toString('hex', 0, 4), text = b.toString('latin1', 0, 16)
    if (hex === '89504e47') return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
    if (/^GIF8/.test(text)) return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) }
    if (text.slice(8, 15) === 'WEBPVP8') {
      if (text[15] === 'X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 }
      if (text[15] === 'L') { const n = b.readUInt32LE(21); return { width: (n & 0x3fff) + 1, height: ((n >> 14) & 0x3fff) + 1 } }
      return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
    }
    if (hex.startsWith('ffd8')) for (let i = 2; i < b.length - 9 && b[i] === 0xff;) { const m = b[i + 1]!; if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { width: b.readUInt16BE(i + 7), height: b.readUInt16BE(i + 5) }; i += 2 + b.readUInt16BE(i + 2) }
  } catch { /* cut off */ }
  return null
}
/** Whether the end of this address names a file the app saves. */
export const namesFile = (url: string): boolean => { try { return Object.hasOwn(KINDS, ending(new URL(url).pathname)) } catch { return false } }

/** The first name that is still free: "sea.jpg", then "sea (2).jpg". */
export function freeName(folder: string, name: string): string {
  const end = ending(name), stem = end ? name.slice(0, -end.length - 1) : name
  for (let i = 1; i < 1_000; i++) { const n = i === 1 ? name : `${stem} (${i})${end ? `.${end}` : ''}`; if (!existsSync(path.join(folder, n))) return n }
  throw new Trouble('There are too many files with this name in the folder.')
}

/** Puts it into the user's folder. It never replaces a file, and Windows learns that it came from the internet, so other programs treat it with care. */
export function keepFile(from: string, folder: string, name: string): string {
  if (!existsSync(folder) || !statSync(folder).isDirectory()) throw new Trouble(`The folder ${folder} is not there. The user can choose another one for downloads under General.`)
  const to = path.join(folder, name)
  if (path.dirname(to) !== path.resolve(folder)) throw new Trouble('This name leads out of the folder.')
  copyFileSync(from, to, constants.COPYFILE_EXCL)
  if (process.platform === 'win32') try { writeFileSync(`${to}:Zone.Identifier`, '[ZoneTransfer]\r\nZoneId=3\r\n') } catch { /* only drives of Windows can keep this note */ }
  return to
}
