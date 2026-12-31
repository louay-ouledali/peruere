import { createHash } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { crc32, deflateSync, inflateSync } from 'node:zlib'
import type { InferenceSession, Tensor } from 'onnxruntime-node'

// OpenCV Zoo YuNet 2023mar, MIT. Only use the published bytes with this decoder.
export const FACE_SUM = '8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4'
export const FACE_FILE = FACE_SUM + '.onnx'
export const FACE_BYTES = 232_589
export const FACE_SIZE = 1024
export const FACE_CHANGE = 0.25
const DETECT_SIZE = 640
const PNG = Buffer.from('89504e470d0a1a0a', 'hex')

interface Image { width: number; height: number; pixels: Buffer }
interface Box { x: number; y: number; width: number; height: number; score: number }

/** sd.cpp emits non-interlaced, 8 bit RGB or RGBA. Decode only that output for the optional face pass. */
function decode(data: Buffer): Image {
  const width = data.readUInt32BE(16), height = data.readUInt32BE(20)
  const channels = data[25] === 6 ? 4 : data[25] === 2 ? 3 : 0
  if (!data.subarray(0, 8).equals(PNG) || !channels || data[24] !== 8 || data[28] !== 0 || !width || !height || width * height > 4_194_304) throw new Error('Unsupported face-pass PNG.')
  const parts: Buffer[] = []
  for (let at = 8; at + 12 <= data.length;) {
    const bytes = data.readUInt32BE(at), end = at + bytes + 12
    if (end > data.length) throw new Error('Incomplete face-pass PNG.')
    const tag = data.toString('ascii', at + 4, at + 8)
    if (tag === 'IDAT') parts.push(data.subarray(at + 8, end - 4))
    if (tag === 'IEND') break
    at = end
  }
  const row = width * channels, raw = inflateSync(Buffer.concat(parts), { maxOutputLength: height * (row + 1) })
  if (raw.length !== height * (row + 1)) throw new Error('Incomplete face-pass pixels.')
  const pixels = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    const at = y * (row + 1), kind = raw[at]!
    if (kind > 4) throw new Error('Unsupported face-pass PNG filter.')
    for (let x = 0; x < row; x++) {
      const current = at + 1 + x, left = x < channels ? 0 : raw[current - channels]!
      const up = y ? raw[current - row - 1]! : 0, corner = y && x >= channels ? raw[current - row - 1 - channels]! : 0
      const dl = Math.abs(up - corner), du = Math.abs(left - corner), dc = Math.abs(left + up - 2 * corner)
      const paeth = dl <= du && dl <= dc ? left : du <= dc ? up : corner
      const predictor = kind === 0 ? 0 : kind === 1 ? left : kind === 2 ? up : kind === 3 ? (left + up) >> 1 : paeth
      const value = (raw[current]! + predictor) & 255
      raw[current] = value
      if (channels === 4 && x % channels === 3 && value !== 255) throw new Error('The face pass needs an opaque PNG.')
      if (x % channels < 3) pixels[(y * width + Math.floor(x / channels)) * 3 + x % channels] = value
    }
  }
  return { width, height, pixels }
}

function encode({ width, height, pixels }: Image): Buffer {
  const head = Buffer.alloc(13), rows = Buffer.alloc(height * (width * 3 + 1))
  head.writeUInt32BE(width); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2
  for (let y = 0; y < height; y++) pixels.copy(rows, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3)
  const chunk = (tag: string, value: Buffer): Buffer => {
    const part = Buffer.alloc(value.length + 12)
    part.writeUInt32BE(value.length); part.write(tag, 4, 'ascii'); value.copy(part, 8)
    part.writeUInt32BE(crc32(part.subarray(4, -4)), part.length - 4)
    return part
  }
  return Buffer.concat([PNG, chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
}

function color(image: Image, x: number, y: number, channel: number): number {
  const { pixels, width, height } = image
  x = Math.max(0, Math.min(width - 1, x)); y = Math.max(0, Math.min(height - 1, y))
  const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b
  const at = (col: number, row: number): number => pixels[(Math.min(row, height - 1) * width + Math.min(col, width - 1)) * 3 + channel]!
  return (at(a, b) * (1 - u) + at(a + 1, b) * u) * (1 - v) + (at(a, b + 1) * (1 - u) + at(a + 1, b + 1) * u) * v
}

function focalFace(output: InferenceSession.ReturnType, scale: number, image: Image): Box | undefined {
  let best: Box | undefined
  for (const stride of [8, 16, 32]) {
    const cls = (output[`cls_${stride}`] as Tensor | undefined)?.data
    const obj = (output[`obj_${stride}`] as Tensor | undefined)?.data
    const bbox = (output[`bbox_${stride}`] as Tensor | undefined)?.data
    const cols = DETECT_SIZE / stride
    if (!(cls instanceof Float32Array) || !(obj instanceof Float32Array) || !(bbox instanceof Float32Array)
      || cls.length !== cols ** 2 || obj.length !== cls.length || bbox.length !== cls.length * 4) continue
    for (let i = 0; i < cls.length; i++) {
      const confidence = Math.sqrt(Math.max(0, Math.min(1, cls[i]!)) * Math.max(0, Math.min(1, obj[i]!)))
      if (confidence < 0.85) continue
      const width = Math.exp(bbox[i * 4 + 2]!) * stride / scale, height = Math.exp(bbox[i * 4 + 3]!) * stride / scale
      const x = (i % cols + bbox[i * 4]!) * stride / scale - width / 2
      const y = (Math.floor(i / cols) + bbox[i * 4 + 1]!) * stride / scale - height / 2
      const score = confidence * Math.min(width, height)
      if (score >= 24 && score > (best?.score ?? 0) && x >= 0 && y >= 0 && x + width <= image.width && y + height <= image.height)
        best = { x, y, width, height, score }
    }
  }
  return best
}

export async function refineFace(data: Buffer, detector: string, render: (crop: Buffer) => Promise<Buffer>, signal: AbortSignal): Promise<Buffer> {
  const file = await stat(detector)
  if (!file.isFile() || file.size !== FACE_BYTES) throw new Error('The face detector file has the wrong size.')
  const model = await readFile(detector)
  if (createHash('sha256').update(model).digest('hex') !== FACE_SUM) throw new Error('The face detector checksum does not match.')
  const image = decode(data), ort = await import('onnxruntime-node')
  const session = await ort.InferenceSession.create(model, { executionProviders: ['cpu'], intraOpNumThreads: 2 })
  const scale = Math.min(DETECT_SIZE / image.width, DETECT_SIZE / image.height)
  const input = new Float32Array(3 * DETECT_SIZE ** 2)
  let face: Box | undefined
  try {
    for (let y = 0; y < Math.floor(image.height * scale); y++) for (let x = 0; x < Math.floor(image.width * scale); x++)
      for (let c = 0; c < 3; c++) input[c * DETECT_SIZE ** 2 + y * DETECT_SIZE + x] = color(image, x / scale, y / scale, 2 - c)
    signal.throwIfAborted()
    const output = await session.run({ [session.inputNames[0]!]: new ort.Tensor('float32', input, [1, 3, DETECT_SIZE, DETECT_SIZE]) })
    face = focalFace(output, scale, image)
  } finally { await session.release() }
  if (!face) return data
  signal.throwIfAborted()
  const side = Math.min(image.width, image.height, Math.ceil(Math.max(face.width, face.height) * 2.4))
  const left = Math.max(0, Math.min(image.width - side, Math.round(face.x + (face.width - side) / 2)))
  const top = Math.max(0, Math.min(image.height - side, Math.round(face.y + (face.height - side) / 2)))
  const crop = Buffer.alloc(FACE_SIZE ** 2 * 3)
  for (let y = 0; y < FACE_SIZE; y++) for (let x = 0; x < FACE_SIZE; x++) for (let c = 0; c < 3; c++)
    crop[(y * FACE_SIZE + x) * 3 + c] = Math.round(color(image, left + x * side / FACE_SIZE, top + y * side / FACE_SIZE, c))
  const patch = decode(await render(encode({ width: FACE_SIZE, height: FACE_SIZE, pixels: crop })))
  signal.throwIfAborted()
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
    const radius = Math.hypot((left + x - face.x) / face.width - 0.5, (top + y - face.y) / face.height - 0.5)
    const amount = Math.max(0, Math.min(1, (0.85 - radius) / 0.35))
    const alpha = amount * amount * (3 - 2 * amount)
    for (let c = 0; c < 3; c++) {
      const at = ((top + y) * image.width + left + x) * 3 + c
      image.pixels[at] = Math.round(image.pixels[at]! * (1 - alpha) + color(patch, x * patch.width / side, y * patch.height / side, c) * alpha)
    }
  }
  return encode(image)
}
