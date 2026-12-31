import { deflateRawSync, crc32, deflateSync } from 'node:zlib'
import { zipSync, strToU8 } from 'fflate'

export const zip = (files: Record<string, string>): Buffer => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([n, t]) => [n, strToU8(t)]))))
export const docx = (body: string, more: Record<string, string> = {}): Buffer => zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml': `<w:document><w:body>${body}</w:body></w:document>`, ...more })
export const p = (text: string, style = ''): string => `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t>${text}</w:t></w:r></w:p>`

/** An archive whose one part says it is small and unpacks to `mb` megabytes. */
export function bomb(name: string, mb: number): Buffer {
  const packed = deflateRawSync(Buffer.alloc(mb * 1e6, 0x20), { level: 9 }), n = Buffer.from(name), head = Buffer.alloc(30), entry = Buffer.alloc(46), end = Buffer.alloc(22)
  head.writeUInt32LE(0x04034b50); head.writeUInt16LE(8, 8); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(100, 22); head.writeUInt16LE(n.length, 26)
  entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(packed.length, 20); entry.writeUInt32LE(100, 24); entry.writeUInt16LE(n.length, 28)
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + n.length, 12); end.writeUInt32LE(30 + n.length + packed.length, 16)
  return Buffer.concat([head, n, packed, entry, n, end])
}

/** A small PDF, written by hand. Each page is text, or a picture that fills it. */
export function pdf(pages: (string | { width: number; height: number; rgb: Buffer; rotate?: number })[]): Buffer {
  const objects: Buffer[] = [], add = (b: Buffer | string): number => objects.push(Buffer.from(b as string))
  const stream = (dict: string, data: Buffer): Buffer => Buffer.concat([Buffer.from(`<<${dict}/Length ${data.length}>>\nstream\n`), data, Buffer.from('\nendstream')])
  add('<</Type/Catalog/Pages 2 0 R>>'); add('')
  const font = add('<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'), kids: number[] = []
  for (const page of pages) {
    if (typeof page === 'string') {
      const c = add(stream('', Buffer.from(`BT /F1 12 Tf 50 750 Td 16 TL ${page.split('\n').map((l) => `(${l.replace(/[()\\]/g, '\\$&')}) Tj T*`).join(' ')} ET`)))
      kids.push(add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${c} 0 R/Resources<</Font<</F1 ${font} 0 R>>>>>>`))
    } else {
      const i = add(stream(`/Type/XObject/Subtype/Image/Width ${page.width}/Height ${page.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/FlateDecode`, deflateSync(page.rgb))), c = add(stream('', Buffer.from('595 0 0 842 0 0 cm /I Do')))
      kids.push(add(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Rotate ${page.rotate ?? 0}/Contents ${c} 0 R/Resources<</XObject<</I ${i} 0 R>>>>>>`))
    }
  }
  objects[1] = Buffer.from(`<</Type/Pages/Count ${kids.length}/Kids[${kids.map((k) => `${k} 0 R`).join(' ')}]>>`)
  let out = Buffer.from('%PDF-1.4\n')
  const at: number[] = []
  for (const [i, o] of objects.entries()) { at.push(out.length); out = Buffer.concat([out, Buffer.from(`${i + 1} 0 obj\n`), o, Buffer.from('\nendobj\n')]) }
  return Buffer.concat([out, Buffer.from(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((a) => `${String(a).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${out.length}\n%%EOF`)])
}
/** Red on the left half, blue on the right. */
export function halves(width: number, height: number): Buffer { const b = Buffer.alloc(width * height * 3); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) b[(y * width + x) * 3 + (x < width / 2 ? 0 : 2)] = 255; return b }
export function png(width: number, height: number): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height, 0x80), chunk = (t: string, d: Buffer): Buffer => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), c = Buffer.alloc(4); n.writeUInt32BE(d.length); c.writeUInt32BE(crc32(b)); return Buffer.concat([n, b, c]) }
  for (let y = 0; y < height; y++) raw[y * (width * 3 + 1)] = 0
  const head = Buffer.alloc(13); head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
