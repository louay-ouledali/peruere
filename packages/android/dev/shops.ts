/** Made-up voices, picture models, engine news and a model that needs a newer engine, to look at the store and the engine page. Nobody is asked, and nothing is fetched. */
import type { ShopCard, VoicePack } from '@app/shared'
import type { Service } from '../../core/src/service.ts'
import { OFFERED } from '../../core/src/draw/list.ts'
import { HEART_PACK } from '../../core/src/talk/parts.ts'
import { shop } from './shop.ts'

const M = 2 ** 20
const voice = (id: string, name: string, accent: string, gender: 'woman' | 'man', recommendation?: string): VoicePack => ({
  ...HEART_PACK, id, name, accent, gender, ...(recommendation ? { recommendation } : {}),
  files: [...HEART_PACK.files.filter((f) => f.role !== 'style'), { role: 'style', name: `${id}.bin`, url: 'https://example.com', bytes: 0.5 * M, sum: { kind: 'sha256', value: id } }],
})
/** A stand-in for a picture: a few soft shapes, made here. */
const made = (n: number): string => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${n * 67 % 360} 45% 24%)"/><stop offset="1" stop-color="hsl(${(n * 67 + 90) % 360} 55% 58%)"/></linearGradient></defs><rect width="400" height="300" fill="url(#g)"/><circle cx="${90 + n * 37 % 220}" cy="110" r="52" fill="hsl(${(n * 67 + 180) % 360} 60% 72%)"/><path d="M0 300 L${120 + n * 23 % 120} ${150 + n * 13 % 60} L400 300 Z" fill="hsl(${n * 67 % 360} 35% 14%)"/></svg>`)}`
export async function shops(s: Service): Promise<void> {
  shop(s)
  const h = s.handlers as unknown as Record<string, (input: any) => unknown>
  const front = await h['shop.front']!({}) as { rows: { id: string; title: string; cards: ShopCard[] }[]; newer: unknown[] }
  const some = front.rows.find((r) => r.id === 'new')!.cards
  const kestrel: ShopCard = { ...some[0]!, key: 'kestrel', name: 'Kestrel 2 9B', maker: 'Kestrel Labs', by: 'Kestrel Labs', repo: 'kestrel/Kestrel-2-9B', starts: null, compatibility: { state: 'newer', engineId: 'e2', version: 'b14120', bytes: 142 * M }, why: undefined, numbers: { ...some[0]!.numbers!, bytes: 5.6 * 1024 * M, write: null, runs: 'card' } }
  h['shop.front'] = () => ({ ...front, newer: [], rows: [{ id: 'new', title: 'New', cards: [kestrel, ...some.slice(0, 2)] }, ...front.rows.filter((r) => r.id !== 'new')] })

  const here = [HEART_PACK, voice('bm_george', 'George', 'British English', 'man')]
  const offered = [voice('bf_emma', 'Emma', 'British English', 'woman', 'Recommended for British English (B−).'), voice('bf_isabella', 'Isabella', 'British English', 'woman'), voice('bm_fable', 'Fable', 'British English', 'man'), voice('af_bella', 'Bella', 'American English', 'woman'), voice('am_michael', 'Michael', 'American English', 'man'), here[1]!]
  h['talk.voices.list'] = () => ({ chosen: HEART_PACK.id, installed: here, downloads: [] })
  h['talk.voices.search'] = () => ({ offers: offered.map((pack) => ({ pack, state: 'runs-now' })), notices: [] })

  const more: Record<string, object> = {
    'sdxl-base-q4': { maker: { name: 'Stability AI', logo: 'stability' }, good: ['Photos and art'], asks: 'sentences', pictures: [made(1), made(2), made(3)], needs: { disk: 3.9e9, card: 6.4e9, ram: 2.1e9, seconds: 41, measured: true, fits: 'yes' } },
    'animagine-xl-4-opt': { maker: { name: 'Cagliostro' }, good: ['Anime and manga'], asks: 'tags', pictures: [made(4), made(5)], needs: { disk: 7.1e9, card: 8.2e9, ram: 3.0e9, seconds: 70, measured: false, fits: 'slow' } },
    'sd15-q4': { maker: { name: 'Stability AI', logo: 'stability' }, good: ['Small and quick'], asks: 'sentences', needs: { disk: 1.7e9, card: 2.4e9, ram: 1.2e9, seconds: 14, measured: false, fits: 'yes' } },
  }
  const mine = { id: 'ink', name: 'Ink drawing', kind: 'sdxl', bytes: 70 * M, words: ['ink style'], from: { id: 'l4', url: 'https://example.com', license: 'Apache 2.0' } }
  const draw = { program: { bytes: 160 * M, state: 'here', version: 'master-1300', update: { version: 'master-1400', bytes: 160 * M } }, coming: null, models: OFFERED.map((m, i) => ({ id: m.id, name: m.name, kind: m.kind, bytes: m.file.bytes, about: m.about, license: m.license, state: i === 0 ? 'here' : 'missing', lora: true, ...more[m.id] })), loras: [mine], fetching: [], problem: null, drawn: [], now: null }
  h['draw.get'] = () => draw
  madeLoras(s)
  s.push('draw', draw as never)

  h['engines.updates'] = () => [{ id: 'e', engine: 'llama.cpp', version: 'b13689', newest: { id: 'e2', version: 'b14120', date: '2026-12-30', bytes: 142 * M }, back: { id: 'e0', version: 'b13500' }, useHere: 'Made for your NVIDIA card.' }]
}
/** What the shop for LoRAs answers, without asking anybody. */
export function madeLoras(s: Service): void {
  const h = s.handlers as unknown as Record<string, (i: { id: string; next?: string; text?: string }) => unknown>
  const all = ['Watercolour', 'Coloring book', 'Pixel art', 'Soft 3D', 'Ink drawing', 'Old film', 'Woodcut', 'Paper cut', 'Neon night', 'Chalk'].map((name, i) => ({ id: `l${i}`, name, by: 'somebody', kind: 'sdxl', bytes: (40 + i * 37) * 2 ** 20, words: i % 2 ? [] : [`${name.toLowerCase()} style`], downloads: 100, license: { name: 'Apache 2.0', url: 'https://example.com' }, picture: i < 4, terms: 'free' }))
  h['draw.loras.page'] = ({ next }) => (next ? { offers: all.slice(6), next: null, unlicensed: 0 } : { offers: all.slice(0, 6), next: 'two', unlicensed: 0 })
  h['draw.loras.open'] = ({ id }) => ({ ...all.find((o) => o.id === id)!, about: 'A style for calm pictures.', files: [{ id: 'f1', name: 'style.safetensors', bytes: 45 * 2 ** 20, fits: 'yes' }, { id: 'f2', name: 'style-large.safetensors', bytes: 140 * 2 ** 20, fits: 'unknown' }] })
  h['draw.loras.look'] = ({ id }) => (/^l[0-4]$/.test(id) ? made(Number(id.slice(1)) + 6) : null)
  // Pictures from others, as a second page of the models would bring them.
  const more = ['Lumen 3', 'Harbour XL', 'Quill'].map((name, i) => ({ id: `hf${i}`, name, kind: 'sdxl', bytes: (4 + i) * 1e9, about: 'A model from the search.', repo: `somebody/${name}`, state: 'missing', lora: true, maker: { name: 'somebody' } }))
  h['draw.models.page'] = () => ({ offers: more, next: null })
  h['draw.models.open'] = ({ id }) => ({ ...more.find((m) => m.id === id)!, files: [{ id: 'a', name: 'model-q8.gguf', bytes: 6e9, fits: 'yes' }, { id: 'b', name: 'model-f16.gguf', bytes: 12e9, fits: 'no' }], needs: { disk: 6e9, card: 7e9, ram: 2e9, seconds: null, measured: false, fits: 'yes' }, license: { name: 'Apache 2.0', url: 'https://example.com' } })
  h['draw.models.look'] = ({ id }) => made(/^hf\d/.test(id) ? Number(id.slice(2)) + 2 : id.length % 5)
}
/** One model that is here and could not chat. */
export function untried(s: Service): void {
  (s.handlers as unknown as Record<string, () => unknown>)['models.library'] = () => [{ id: 'k', name: 'Kestrel 2 9B', bytes: 6_000_000_000, downloaded: true, files: [], chatCheck: { state: 'failed', problem: 'The model is still on this computer. Try again with a newer engine.' } }]
}
