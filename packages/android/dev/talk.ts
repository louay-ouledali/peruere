/** A voice of tones and an ear for loudness, to look at the talk. LOOK_TALK=missing shows it before the voice is there. Nothing is downloaded and no model runs. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TalkOptions } from '../../core/src/talk/index.ts'
import { NAME, PARTS, TURN, type Pack, type PartFiles } from '../../core/src/talk/parts.ts'
import { Name, Tones } from '../../core/test/talk/stage.ts'

const SAID = ['What should I cook tonight? do ["How about a leek soup? It takes half an hour, and you only need leeks, potatoes and a little cream. Shall I write down the steps for you?"]', 'Yes please, as code. do ["Sure.\\n```\\n1. Wash the leeks\\n```\\nThat is all of it."]']
/** Hears the name when it is told to, and counts what reaches it. */
class Told extends Name { now = false; pieces = 0; override async hear(): Promise<boolean> { this.pieces++; const { now } = this; this.now = false; return now } }
export const ear = new Told()
export function talking(folder: string): Partial<TalkOptions> {
  const files = PARTS.map((f) => ({ ...f, bytes: f.name.length })) as PartFiles, own = join(folder, 'voice files'), none = process.env.LOOK_TALK === 'missing'
  mkdirSync(join(folder, 'talk'), { recursive: true }); mkdirSync(own, { recursive: true })
  if (!none) { for (const f of files) writeFileSync(join(own, f.name), 'x'.repeat(f.bytes)); writeFileSync(join(folder, 'talk', 'parts.json'), JSON.stringify({ folder: own, own: [] })) }
  // With LOOK_NAME what hears the name is there. It hears it with the command `call`.
  const small = (p: Pack): Pack => ({ ...p, files: p.files.map((f) => ({ ...f, bytes: f.name.length })) }), extras = { turn: small(TURN), name: small(NAME) }
  if (process.env.LOOK_NAME) for (const p of [extras.turn, extras.name]) { mkdirSync(join(folder, p.id), { recursive: true }); for (const f of p.files) writeFileSync(join(folder, p.id, f.name), 'x'.repeat(f.bytes)); writeFileSync(join(folder, 'talk', `${p.lists}parts.json`), JSON.stringify({ folder: join(folder, p.id), own: [] })) }
  let n = 0
  return { speaker: () => new Tones(), listener: () => ear, extras, files: none ? undefined : files, free: async () => ({ ram: 9e9, reservable: 9e9 }), ears: { missing: () => (none ? ['speech'] : []), lend: () => ({ start: async () => {}, words: async () => (process.env.LOOK_SAID ? (JSON.parse(process.env.LOOK_SAID) as string[]) : SAID)[n++ % (process.env.LOOK_SAID ? (JSON.parse(process.env.LOOK_SAID) as string[]).length : SAID.length)]!, end: () => {} }) } }
}
