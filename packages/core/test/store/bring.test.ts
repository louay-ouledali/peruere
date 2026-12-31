import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Bring, type BringOptions } from '../../src/store/bring.ts'
import { Library } from '../../src/store/library.ts'
import { shaOf } from './local-server.ts'
import { makeModel } from './make-gguf.ts'

let base: string, home: string, library: Library
const model = (arch = 'qwen3', more = {}): Buffer => makeModel(arch, 1, { 'attention.head_count': 2, embedding_length: 8 }, () => ({ 'attn_q.weight': [8, 8], 'attn_k.weight': [8, 8], 'attn_v.weight': [8, 8] }), more)
const put = (file: string, data: Buffer | string): string => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, data); return file }
/** All folders are made up. The real ones of this computer are never looked at. */
const bring = (more: Partial<BringOptions> = {}): Bring => new Bring({ home, env: {}, platform: 'darwin', into: () => path.join(base, 'models'), models: () => library.models(), add: (n, f, own) => library.addBrought(n, f, own), ...more })
const ollama = (root: string, name: string, data: Buffer, digest = shaOf(data)): string => {
  put(path.join(root, 'manifests', 'registry.ollama.ai', 'library', name, 'latest'), JSON.stringify({ layers: [{ mediaType: 'application/vnd.ollama.image.model', digest: `sha256:${digest}` }, { mediaType: 'application/vnd.ollama.image.template', digest: `sha256:${'b'.repeat(64)}` }] }))
  return put(path.join(root, 'blobs', `sha256-${digest}`), data)
}
beforeEach(() => { base = mkdtempSync(path.join(tmpdir(), 'bring-')); home = path.join(base, 'home'); mkdirSync(home); library = new Library(path.join(base, 'library.json'), () => []) })
afterEach(() => { rmSync(base, { recursive: true, force: true }) })

it('reads the lists of Ollama, and leaves out what lies in its cloud', async () => {
  const root = path.join(home, '.ollama', 'models'); ollama(root, 'small', model()); put(path.join(root, 'manifests', 'registry.ollama.ai', 'library', 'big', 'cloud'), JSON.stringify({ layers: [] })); put(path.join(root, 'manifests', 'registry.ollama.ai', 'library', 'bad', 'x'), '{ no'); put(path.join(root, 'manifests', 'registry.ollama.ai', 'library', 'trick', 'x'), JSON.stringify({ layers: [{ mediaType: 'application/vnd.ollama.image.model', digest: 'sha256:../../secret' }] }))
  expect(await bring().look('ollama')).toEqual([expect.objectContaining({ name: 'small', arch: 'qwen3', canLink: true, here: false })])
})
it.each(['there', 'link', 'copy'] as const)('takes a model over (%s) and never touches the file of the other program', async (way) => {
  const data = model(), blob = ollama(path.join(home, '.ollama', 'models'), 'small', data), b = bring(), [f] = await b.look('ollama'), m = await b.take(f!.id, way)
  expect(m.downloaded).toBe(way !== 'there'); expect(m.files[0]!.path === blob).toBe(way === 'there'); expect(readFileSync(m.files[0]!.path)).toEqual(data); if (way === 'link') expect(statSync(m.files[0]!.path).ino).toBe(statSync(blob).ino)
  await library.removeModel(m.id, true); expect(readFileSync(blob)).toEqual(data)
})
it('checks the sum before anything is used', async () => { ollama(path.join(home, '.ollama', 'models'), 'small', model(), 'c'.repeat(64)); const b = bring(), [f] = await b.look('ollama'); await expect(b.take(f!.id, 'link')).rejects.toThrow('not complete'); expect(existsSync(path.join(base, 'models'))).toBe(false) })
it('says before what will not work', async () => {
  const root = path.join(home, '.lmstudio', 'models', 'a'); put(path.join(root, 'odd', 'odd.gguf'), model('strata-ple')); put(path.join(root, 'plain', 'plain.gguf'), model('qwen3', { meta: { 'tokenizer.chat_template': '' } })); put(path.join(root, 'half', 'half-00001-of-00002.gguf'), model())
  const b = bring(), all = await b.look('lmstudio'), of = (n: string) => all.find((x) => x.name === n)!; expect(of('odd').problem).toContain('strata-ple'); expect(of('half').problem).toContain('missing'); await expect(b.take(of('odd').id, 'there')).rejects.toThrow('strata-ple'); await expect(b.take('unknown', 'there')).rejects.toThrow('once more')
})
it('never opens the closed folder, whoever points there', async () => {
  const closed = path.join(home, 'AI'); ollama(path.join(closed, 'ollama'), 'secret', model()); put(path.join(closed, 'x', 'x.gguf'), model())
  for (const at of [path.join(closed, 'ollama'), path.join(home, 'other', '..', 'AI', 'ollama')]) expect(await bring({ env: { OLLAMA_MODELS: at } }).look('ollama')).toEqual([])
  expect(await bring({ env: { LLAMA_CACHE: closed } }).look('llamacpp')).toEqual([]); expect(await bring({ env: { LLAMA_CACHE: home } }).look('llamacpp')).toEqual([])
  // A link with another name leads to the same place.
  const door = path.join(home, 'door'); symlinkSync(closed, door, 'junction'); expect(await bring({ env: { HF_HUB_CACHE: door } }).look('huggingface')).toEqual([]); expect(readdirSync(closed).sort()).toEqual(['ollama', 'x'])
})
it('knows only the usual places', () => { const b = bring({ platform: 'win32', env: { LOCALAPPDATA: path.join(home, 'L'), APPDATA: path.join(home, 'R') } }); expect(b.places('gpt4all')).toEqual([path.join(home, 'L', 'nomic.ai', 'GPT4All')]); expect(b.places('ollama')).toEqual([path.join(home, '.ollama', 'models')]); expect(b.places('jan')[0]).toContain(path.join('R', 'Jan')) })
