/** Made-up models of a store, to look at its pages. Nobody is asked, and nothing is fetched. */
import type { ShopCard, ShopFront, ShopPage } from '@app/shared'
import type { Service } from '../../core/src/service.ts'

const G = 2 ** 30
const card = (name: string, maker: string, gb: number, write: number | null, more: Partial<ShopCard> = {}): ShopCard => ({ key: name.toLowerCase(), name, maker, by: maker, repo: `${maker}/${name.replaceAll(' ', '-')}`, url: 'https://huggingface.co', trusted: true, places: 3, createdAt: null, updatedAt: null, downloads: 120_000, likes: 800, paramsB: 12, contextMax: 131_072, arch: 'x', starts: true, good: ['talk', 'code'], languages: ['en', 'de'], license: { name: 'Apache 2.0', url: 'https://www.apache.org', commercialUse: true }, freedom: 'free', gated: false, numbers: { bytes: gb * G, downloadS: 600, runs: write ? 'card' : 'none', write, firstWordS: 0.6, card: gb * G, ram: 0, from: 'estimated' }, installed: false, ...more })
const FITS = [card('Granite 5 Small', 'IBM', 5.1, 74, { why: 'Quick, and good with tools' }), card('Qwen 4 14B', 'Alibaba', 8.9, 41, { why: 'Strong in code for its size' }), card('Ministral 4 8B', 'Mistral AI', 4.9, 82, { why: 'Writes well in many languages', installed: true })]
const NEW = [card('Olmo 4 32B', 'Allen AI', 19.8, 11, { why: 'Since three days' }), card('Gemma 4 27B', 'Google', 16.4, 15, { why: 'Since a week' }), card('Phi 6 Reasoning', 'Microsoft', 9.1, 39, { clash: 'The name says Phi, but the file is a Llama.' })]
const front: ShopFront = { at: new Date().toISOString(), looking: false, newer: [{ modelId: 'm1', name: 'Small', what: 'model', card: FITS[0]! }], rows: [{ id: 'fits', title: 'Runs well here', cards: FITS }, { id: 'new', title: 'New', cards: NEW }] }
const page = (c: ShopCard): ShopPage => ({ repo: c.repo, name: c.name, by: c.by, known: true, downloads: 1, likes: 1, updatedAt: null, license: c.license, gated: false, url: c.url, revision: 'r', pictures: false, best: null, card: c, numbers: {}, words: 'A small model that thinks before it answers.\n\nIt was trained on open data.', parts: { draft: false, eyes: false }, tested: [{ text: 'Solved 21 of 24 small tasks with code.', source: 'measured on another computer' }],
  options: [['Q3_K_M', 0.8], ['Q4_K_M', 1], ['Q5_K_M', 1.2], ['Q8_0', 1.8]].map(([quant, k]) => ({ id: String(quant), quant: String(quant), bytes: c.numbers!.bytes * Number(k), files: [], facts: null, fit: null, installed: false, downloadId: `d-${c.key}-${quant}` })) })
export function shop(s: Service): void {
  const h = s.handlers
  h['shop.front'] = async () => front
  h['shop.find'] = async ({ text }) => ({ cards: [...FITS, ...NEW].filter((c) => !text || c.name.toLowerCase().includes(text.toLowerCase())), next: null })
  h['shop.page'] = async ({ repo }) => { const p = page([...FITS, ...NEW].find((c) => c.repo === repo)!); return { ...p, best: 'Q4_K_M' } }
  h['downloads.start'] = async (r) => { const id = 'modelId' in r ? r.modelId! : `d-${[...FITS, ...NEW].find((c) => c.repo === r.shop!.repo)!.key}-Q4_K_M`; s.push('download', { id, label: id, kind: 'model', state: 'running', bytes: 3.1 * G, totalBytes: 5.1 * G, bytesPerSecond: 11 * 2 ** 20 }); return { id } as never }
  h['downloads.pause'] = async ({ id }) => { s.push('download', { id, label: id, kind: 'model', state: 'paused', bytes: 3.1 * G, totalBytes: 5.1 * G, bytesPerSecond: 0 }); return undefined as never }
  h['bring.look'] = async ({ program }) => (program === 'ollama' ? [{ id: 'b1', program, name: 'llama4:8b', bytes: 4.7 * G, arch: 'llama', quant: 'Q4_K_M', contextMax: 8_192, pictures: false, canLink: true, here: false }, { id: 'b2', program, name: 'nomic-embed-text', bytes: 0.3 * G, arch: 'bert', quant: 'F16', contextMax: 2_048, pictures: false, canLink: true, here: false, problem: 'It only sorts texts and can\u2019t answer' }] : [])
}
