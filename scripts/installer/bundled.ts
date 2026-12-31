// The small parts that come inside the installer, so nobody has to find them: one list with version, sum, licence and source. Big models are chosen in the setup.
//   node scripts/installer/bundled.ts copy <folder of app data that already has them>   copies what is there, only if its sum is right
//   node scripts/installer/bundled.ts fetch                                            downloads what is still missing and has an address
// Both fill packages/desktop/bundled. pack.mjs takes it from there and writes parts.json beside it, which the app reads at its first start.
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { DRAW_VERSION, programFor } from '../../packages/core/src/draw/list.ts'
import { engineBuilds } from '../../packages/core/src/store/engines.ts'
import { MISAKI, NAME, PARTS, TURN } from '../../packages/core/src/talk/parts.ts'
import { NANO_FILES, nanoSpec, voiceModels } from '../../packages/core/src/voice/models.ts'

export interface BundledFile { to: string; bytes: number; sha256: string; /** Where it can be downloaded. */ url?: string; /** Where it lies in the app's data folder. */ from?: string }
export interface Part { id: string; kind: 'engine' | 'pictures' | 'voice' | 'speech' | 'hearing'; version: string; license: string; source: string; files: BundledFile[] }
type Listed = { name: string; bytes: number; sha256?: string; url: string }
const KOKORO = PARTS[0].url.slice(0, PARTS[0].url.indexOf('/onnx/'))
const file = (folder: string, from: string | undefined, f: Listed): BundledFile => ({ to: `${folder}/${f.name}`, bytes: f.bytes, sha256: f.sha256!, url: f.url, ...(from ? { from: `${from}/${f.name}` } : {}) })
const voice = (id: string, sha256: string): BundledFile => file('voice', 'models/kokoro-voices', { name: `${id}.bin`, bytes: 522240, sha256, url: `${KOKORO}/voices/${id}.bin` })
// The British word lists come with no sum of this kind from their makers: these are the sums of the files the app downloaded and checked.
const british = (name: string, bytes: number, sha256: string): BundledFile => file('voice', 'models/kokoro-voices', { name, bytes, sha256, url: `${MISAKI}/${name}` })

/** The program that draws on Windows, as the app unpacks it: these sums are the ones of the files it uses. The server program in the same download is left out. */
const DRAWS: [name: string, bytes: number, sha256: string][] = [
  ['boringssl.txt', 13353, '86f839d5fd287d9b155ef222ba39ccda32e5515b4573a9a1f35b5db03ff7e0a3'],
  ['ggml-base.dll', 777216, '77b0b429323b1544f4e1316a4d57e1120147c066ea419c42b795de0a9ceba2e1'],
  ['ggml-cpu-alderlake.dll', 1035264, '4c6aa8b0e107acdbf72f9b9d17b0196b8711bddb5d158103174b3baf579afebc'],
  ['ggml-cpu-cannonlake.dll', 1085440, '6371e74786c6bf50c8cfec9aa5634be1470338b4200dc357f4143f808ff38af3'],
  ['ggml-cpu-cascadelake.dll', 1086464, 'ebe98e18779c9ab3e74757ad7128b0791ebb4d78aeaff4ffe451f2e9a5a5ee9e'],
  ['ggml-cpu-haswell.dll', 1040896, 'f9b7d650be847b8f16135e988d923d06e2cf7f6203e62e5020cd27fb9cb8cb4b'],
  ['ggml-cpu-icelake.dll', 1086464, '4c3a5be067170887cddd2996b0493112173d2c2dcdaab6e1837152b75dab84a5'],
  ['ggml-cpu-sandybridge.dll', 1060352, '885dc158914fe309570f457b84ca23669e6bb21523766a6bb01dd2daf896f473'],
  ['ggml-cpu-skylakex.dll', 1085440, '7270b448ffa0dcaffac26245fc9a6dc763659102265027e1a07767f9e73ee6f5'],
  ['ggml-cpu-sse42.dll', 897024, 'fb4f0ba82d8d0e674a39bf2b9f1e2eadb1f2d4094e5a935a1fbd6c71b1396ab5'],
  ['ggml-cpu-x64.dll', 897536, 'd41e4cb202d35bde54b4c0d09241177cfc573e9764cb074095ab8e9ff004a783'],
  ['ggml-vulkan.dll', 7754240, 'df35fd4e10e40f3724030324c8d3d9d5ab42d01446174b0d25d8391355a4dade'],
  ['ggml.dll', 58368, 'acc806a58e33680e8049d2d28bb9046b3ab9f58428ba74bdd400a0c35a2c8b0e'],
  ['ggml.txt', 1099, 'bcd8ec749126d45cb06737d0690295d73df4b6e7e194205bcf91190368f27285'],
  ['libwebm.txt', 1526, '17c029a902ad45a199dfe8e3a1c39305ab28d302b0703360c4a27351a4673dcb'],
  ['libwebp.txt', 1526, '17c029a902ad45a199dfe8e3a1c39305ab28d302b0703360c4a27351a4673dcb'],
  ['opus.txt', 1989, 'cbd8bd07329a234413710c02b19d22c0cf78fc451882593e817130779b5455e3'],
  ['sd-cli.exe', 1988096, '4739d81ab59563f6cef35824aee8aced35e9168d122191e0a692a86e2f8e849b'],
  ['stable-diffusion.cpp.txt', 1082, '4e76049398df734a97db46f3bd4b5cbc460cb5f6bfaf737cdc3d6fbb8ab3de27'],
  ['stable-diffusion.dll', 41534976, '50b8e0bc964d4f3ee9029a31de6c88ee488a152a38b235e69f2e799e8fadb884'],
]

export function parts(os: 'windows' | 'linux'): Part[] {
  const engine = engineBuilds().find((b) => b.os === os && b.arch === 'x64' && b.backend === 'vulkan')!
  // Which speech model comes inside is this one line. 'qwen3-asr-0.6b' is the other.
  const speech = [...voiceModels(), nanoSpec(NANO_FILES)!].find((v) => v.id === 'cohere-transcribe-2-nano-q8')!
  // Linux has no unpacked copy here, so it takes the whole download of its makers.
  const zipped = os === 'linux' ? programFor({ os: 'linux', cpu: { arch: 'x64' }, gpus: [{ vendor: 'nvidia' }] } as never)! : null
  const pictures = zipped ? [file('pictures', undefined, zipped)] : DRAWS.map(([name, bytes, sha256]): BundledFile => ({ to: `pictures/${name}`, bytes, sha256, from: `draw/program/${name}` }))
  const [model, heart, letters, gold, silver, ears] = PARTS
  return [
    // The Vulkan build holds the way of the processor too.
    { id: 'engine', kind: 'engine', version: engine.version, license: 'MIT', source: 'https://github.com/ggml-org/llama.cpp', files: engine.files.map((f) => file('engine', undefined, f)) },
    { id: 'pictures', kind: 'pictures', version: DRAW_VERSION, license: 'MIT', source: 'https://github.com/leejet/stable-diffusion.cpp', files: pictures },
    { id: 'kokoro-82m', kind: 'voice', version: KOKORO.split('/').at(-1)!, license: 'Apache 2.0, word lists and voice detection MIT', source: 'https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX', files: [
      file('voice', 'models/kokoro-82m', model), file('voice', 'models/kokoro-82m', heart), file('voice', 'models/kokoro-82m', letters), file('voice', 'models/kokoro-82m', gold), file('voice', 'models/kokoro-82m', silver), file('voice', 'models/kokoro-82m', ears),
      voice('am_michael', '1d1f21dd8da39c30705cd4c75d039d265e9bc4a2a93ed09bc9e1b1225eb95ba1'), voice('bf_emma', '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73'), voice('bm_george', 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc'),
      british('gb_gold.json', 2838552, '29e62f4b60261c88f7f3c2c7811ca3825978948090b72d2b27d565b729282f71'), british('gb_silver.json', 3663898, '48131e2d92ccc41655f4543e87e0f938e71463eb5a54be7f0693bb712ebb6bce'),
    ] },
    { id: TURN.id, kind: 'hearing', version: TURN.files[0]!.url.split('/').at(-2)!, license: TURN.license.name, source: TURN.source, files: TURN.files.map((f) => file('hearing', `models/${TURN.id}`, f)) },
    { id: NAME.id, kind: 'hearing', version: NAME.files[0]!.url.split('/resolve/')[1]!.split('/')[0]!, license: NAME.license.name, source: NAME.source, files: NAME.files.map((f) => file('hearing', `models/${NAME.id}`, f)) },
    { id: speech.id, kind: 'speech', version: speech.files[0].url.split('/').at(-2)!, license: speech.license.name, source: speech.source, files: speech.files.map((f) => file('speech', `models/${speech.id}`, f)) },
  ]
}

export async function right(at: string, of: BundledFile): Promise<boolean> {
  if (!existsSync(at) || statSync(at).size !== of.bytes) return false
  const sum = createHash('sha256')
  await pipeline(createReadStream(at), sum)
  return sum.digest('hex') === of.sha256
}

const [what, data] = process.argv[1]?.endsWith('bundled.ts') ? process.argv.slice(2) : []
if (what === 'copy' || what === 'fetch') {
  const folder = resolve(import.meta.dirname, '../../packages/desktop/bundled'), missing: string[] = []
  for (const of of parts(process.platform === 'win32' ? 'windows' : 'linux').flatMap((p) => p.files)) {
    const to = join(folder, of.to)
    if (await right(to, of)) continue
    mkdirSync(dirname(to), { recursive: true })
    const have = what === 'copy' && data && of.from ? join(data, of.from) : ''
    if (have && (await right(have, of))) copyFileSync(have, to)
    else if (what === 'fetch' && of.url) {
      console.log(`Getting ${of.to}, ${of.bytes.toLocaleString('en-US')} bytes`)
      const answer = await fetch(of.url)
      if (!answer.ok || !answer.body) throw new Error(`${of.url} answered ${answer.status}`)
      await pipeline(Readable.fromWeb(answer.body as never), createWriteStream(`${to}.partial`))
      if (!(await right(`${to}.partial`, of))) throw new Error(`${of.to} is not the file it should be.`)
      renameSync(`${to}.partial`, to)
    } else missing.push(of.to)
  }
  console.log(missing.length ? `Still missing: ${missing.join(', ')}` : 'All parts are there and every sum is right.')
}
