import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import type { VoiceAsk, VoicePack } from '@app/shared'
import { HEART_PACK } from './parts.ts'
import { packSchema } from './voice-catalog.ts'

const BYTES = HEART_PACK.files.find((file) => file.role === 'style')!.bytes
const CARD = 200_000
const RECORDING = /\.(wav|mp3|m4a|aac|flac|ogg|opus|wma)$/i
export const NOT_A_RECORDING = 'This is a recording. The app does not copy the voice of a person from one. It takes a Kokoro voice file (.bin).'
export const NOT_PIPER = 'This is a Piper voice. The app cannot speak with that kind yet.'
const NOT_KOKORO = `This is not a Kokoro voice file. Those are all exactly ${Math.round(BYTES / 1024)} KB.`
const NO_VOICE = 'No voice is in there. Choose a Kokoro voice file (.bin), or a folder with voice-pack.json in it.'
const BAD_CARD = 'voice-pack.json does not describe a voice the way the app reads it.'

/** What a person or the file says about an own voice. */
export interface Said { name?: string | undefined; language?: 'en-US' | 'en-GB' | undefined; gender?: 'woman' | 'man' | undefined }
export interface Own { data: Buffer; sha: string; name: string; british: boolean; gender: 'woman' | 'man'; license?: VoicePack['license'] | undefined; source?: string | undefined }

const size = (file: string): number => statSync(file, { throwIfNoEntry: false })?.size ?? -1
const british = (language: string | undefined): 'en-US' | 'en-GB' | undefined => (/^en-GB$/i.test(language ?? '') ? 'en-GB' : /^en(-US)?$/i.test(language ?? '') ? 'en-US' : undefined)

function style(file: string): Buffer {
  if (size(file) !== BYTES) throw new Error(NOT_KOKORO)
  const data = readFileSync(file)
  for (let at = 0; at < data.length; at += 4) if (!Number.isFinite(data.readFloatLE(at))) throw new Error('This file is damaged: some of it is no number.')
  return data
}

/** A voice that describes itself, with its file beside the description. */
function described(card: string): { file: string; said: Said; sum: string; license: VoicePack['license']; source: string } {
  if (size(card) > CARD) throw new Error('voice-pack.json is far too large for a description.')
  let read: unknown
  try { read = JSON.parse(readFileSync(card, 'utf8')) } catch { throw new Error(BAD_CARD) }
  const pack = packSchema.safeParse(read)
  const one = pack.success ? pack.data.files.find((file) => file.role === 'style') : undefined
  if (!pack.success || !one) throw new Error(BAD_CARD)
  const { data } = pack
  if (data.frontend !== 'kokoro' || data.engine.id !== HEART_PACK.engine.id) throw new Error('This kind of voice cannot speak here yet.')
  const language = british(data.accent === 'British English' ? 'en-GB' : data.language)
  if (!language) throw new Error('This voice speaks another language. The app speaks English only, so far.')
  return { file: path.join(path.dirname(card), one.name), sum: one.sum.kind === 'sha256' ? one.sum.value : '', license: data.license, source: data.source, said: { name: data.name, language, gender: data.gender } }
}

/** Reads what somebody chose. Says what is missing to be asked, or gives the voice, checked. Throws a plain sentence for what can't be taken. */
export function readOwn(chosen: string, said: Said): { ask: VoiceAsk } | { own: Own } {
  const at = statSync(chosen, { throwIfNoEntry: false })
  if (!at) throw new Error('This file is not there any more.')
  let file = chosen
  if (at.isDirectory()) {
    const inside = readdirSync(chosen), voices = inside.filter((n) => /\.bin$/i.test(n))
    const card = inside.find((n) => n.toLowerCase() === 'voice-pack.json')
    if (card) file = path.join(chosen, card)
    else if (voices.length === 1) file = path.join(chosen, voices[0]!)
    else if (inside.some((n) => /\.onnx(\.json)?$/i.test(n))) throw new Error(NOT_PIPER)
    else if (inside.some((n) => RECORDING.test(n))) throw new Error(NOT_A_RECORDING)
    else throw new Error(NO_VOICE)
  }
  if (RECORDING.test(file)) throw new Error(NOT_A_RECORDING)
  if (/\.onnx(\.json)?$/i.test(file)) throw new Error(NOT_PIPER)
  const card = /\.json$/i.test(file) ? described(file) : undefined
  if (!card && !/\.bin$/i.test(file)) throw new Error(NO_VOICE)
  const data = style(card?.file ?? file), sha = createHash('sha256').update(data).digest('hex')
  if (card?.sum && card.sum !== sha) throw new Error('The voice file is not the one its description speaks of.')
  // Kokoro names its own files like bf_emma: British, female, Emma.
  const stem = path.basename(file).replace(/\.(bin|json)$/i, ''), named = /^([ab])([fm])_(.+)$/.exec(stem)
  const plain = (named?.[3] ?? stem).replace(/[_-]+/g, ' ').replace(/[<>\p{C}]/gu, '').trim().slice(0, 40)
  const name = (said.name ?? card?.said.name ?? (named ? plain.replace(/^\p{Ll}/u, (c) => c.toUpperCase()) : undefined))?.slice(0, 40)
  const language = said.language ?? card?.said.language ?? (named ? (named[1] === 'b' ? 'en-GB' : 'en-US') : undefined)
  const gender = said.gender ?? card?.said.gender ?? (named ? (named[2] === 'f' ? 'woman' : 'man') : undefined)
  if (!name || !language || !gender) return { ask: { name: name ?? plain, ...(language ? { language } : {}), ...(gender ? { gender } : {}) } }
  return { own: { data, sha, name, british: language === 'en-GB', gender, license: card?.license, source: card?.source } }
}
