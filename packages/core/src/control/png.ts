import { crc32, deflateSync } from 'node:zlib'

/** Makes a PNG from raw pixels (blue, green, red, unused), made smaller when needed. `stride` is the width of a whole row when only the left part counts. */
export function png(pixels: Buffer, width: number, height: number, stride = width, longest = 1_280): Buffer {
  const scale = Math.min(1, longest / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale))
  const raw = Buffer.alloc((w * 3 + 1) * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h))
    let at = y * (w * 3 + 1) + 1
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w))
      let b = 0, g = 0, r = 0
      // The mean of the pixels that become one, so small letters stay readable.
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * stride + xx) * 4; b += pixels[i]!; g += pixels[i + 1]!; r += pixels[i + 2]! }
      const n = (y1 - y0) * (x1 - x0)
      raw[at++] = r / n; raw[at++] = g / n; raw[at++] = b / n
    }
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))])
}
function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4)
  size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body))
  return Buffer.concat([size, body, sum])
}
