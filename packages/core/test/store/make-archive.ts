import { crc32, deflateRawSync, gzipSync } from 'node:zlib'

export interface Item { name: string; data?: Buffer | string; type?: string; link?: string; mode?: number }

export function makeZip(items: (Item & { crc?: number; bytes?: number; stored?: boolean; flags?: number })[]): Buffer {
  const locals: Buffer[] = []
  const index: Buffer[] = []
  let at = 0
  for (const i of items) {
    const name = Buffer.from(i.name)
    const data = Buffer.from(i.data ?? '')
    const packed = i.stored ? data : deflateRawSync(data)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(i.stored ? 0 : 8, 8); head.writeUInt16LE(name.length, 26)
    const e = Buffer.alloc(46)
    e.writeUInt32LE(0x02014b50, 0); e.writeUInt8(3, 5); e.writeUInt16LE(i.flags ?? 0, 8); e.writeUInt16LE(i.stored ? 0 : 8, 10); e.writeUInt32LE(i.crc ?? crc32(data), 16)
    e.writeUInt32LE(packed.length, 20); e.writeUInt32LE(i.bytes ?? data.length, 24); e.writeUInt16LE(name.length, 28); e.writeUInt16LE(i.mode ?? 0o100644, 40); e.writeUInt32LE(at, 42)
    locals.push(head, name, packed)
    index.push(e, name)
    at += 30 + name.length + packed.length
  }
  const list = Buffer.concat(index)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(items.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16)
  return Buffer.concat([...locals, list, end])
}

export function makeTar(items: Item[]): Buffer {
  const out: Buffer[] = []
  for (const i of items) {
    const data = Buffer.from(i.data ?? '')
    const h = Buffer.alloc(512)
    h.write(i.name, 0, 100); h.write((i.mode ?? 0o644).toString(8).padStart(7, '0'), 100); h.write(data.length.toString(8).padStart(11, '0'), 124)
    h.write(i.type ?? '0', 156); h.write(i.link ?? '', 157, 100); h.write('ustar\0' + '00', 257, 'latin1'); h.write('        ', 148)
    h.write(h.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0') + '\0 ', 148, 'latin1')
    out.push(h, data, Buffer.alloc((512 - (data.length % 512)) % 512))
  }
  return gzipSync(Buffer.concat([...out, Buffer.alloc(1024)]))
}
