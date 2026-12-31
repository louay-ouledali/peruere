import type { EngineBackend, EngineBuild, Gpu, GpuVendor, Hardware, Os } from '@app/shared'

/**
 * The official builds of llama.cpp b13689 (github.com/ggml-org/llama.cpp, released 2026-12-24), with the sizes and SHA-256 sums GitHub publishes for them.
 * Checked 2026-12-25. Left out, because the app has no name for their way of computing: OpenVINO, OpenCL for Adreno, Snapdragon, s390x and Android.
 * There is no official build for a Mac with an Intel chip.
 */
const VERSION = 'b13689'
const FROM = `https://github.com/ggml-org/llama.cpp/releases/download/${VERSION}/`
const HELPS: Record<EngineBackend, GpuVendor[]> = { cuda: ['nvidia'], vulkan: ['nvidia', 'amd', 'intel'], rocm: ['amd'], sycl: ['intel'], metal: ['apple'], cpu: [] }

type File = [name: string, bytes: number, sha256: string]
const BUILDS: [id: string, os: Os, arch: 'x64' | 'arm64', backend: EngineBackend, files: File[]][] = [
  ['win-cuda-13.5-x64', 'windows', 'x64', 'cuda', [['llama-b13689-bin-win-cuda-13.5-x64.zip', 229793234, '1d14fe71d320c65f087c172f346000b0af7f900ca834d7ffbdfdbfbcbf537889'], ['cudart-llama-bin-win-cuda-13.5-x64.zip', 426314199, 'c2bf4cc202bfbaaa7a0b75f5082457c3811326947bb216059b72839d844e9cba']]],
  ['win-cuda-12.4-x64', 'windows', 'x64', 'cuda', [['llama-b13689-bin-win-cuda-12.4-x64.zip', 392376171, 'f389291623dfdc36f42696112aa26e68e70a27a183c82307827df29c296a202d'], ['cudart-llama-bin-win-cuda-12.4-x64.zip', 391443627, '8c79a9b226de4b3cacfd1f83d24f962d0773be79f1e7b75c6af4ded7e32ae1d6']]],
  ['win-cuda-13.5-arm64', 'windows', 'arm64', 'cuda', [['llama-b13689-bin-win-cuda-13.5-arm64.zip', 216843041, 'ed5af4fdfb1f253069a46eb8f4457e9dd5f9581f6e055fc5c1ebe9f382d85355'], ['cudart-llama-bin-win-cuda-13.5-arm64.zip', 278821062, 'f89e7b2457f627d052dd99f42205ddfd01964454809754cdc649cffc74320dca']]],
  ['win-vulkan-x64', 'windows', 'x64', 'vulkan', [['llama-b13689-bin-win-vulkan-x64.zip', 31168276, '3511cbf8e60bcaa85bc11d5ad52ac5f1524992f76ff96f260975c1d8215c00f5']]],
  ['win-vulkan-arm64', 'windows', 'arm64', 'vulkan', [['llama-b13689-bin-win-vulkan-arm64.zip', 20332369, '86932a1f6a572e0fe039a36bc93be263d4a81e74a77db927ae8aa01326b997e2']]],
  ['win-rocm-10.0-x64', 'windows', 'x64', 'rocm', [['llama-b13689-bin-win-rocm-10.0-x64.zip', 432774385, '49da75b22edb26545077e1d20cc9a7068dc18ddc0b76d7081fdcf76889d6b9db']]],
  ['win-sycl-x64', 'windows', 'x64', 'sycl', [['llama-b13689-bin-win-sycl-x64.zip', 179535258, '696ca9f2490b30cb9b4db464b9425e55417aeb5dcd16aa100554d63e5d64bd24']]],
  ['win-cpu-x64', 'windows', 'x64', 'cpu', [['llama-b13689-bin-win-cpu-x64.zip', 27771354, '31a6fbf02585597785f319d1b2a2a28e23af658fb9e9bd67637d7ce36463ed03']]],
  ['win-cpu-arm64', 'windows', 'arm64', 'cpu', [['llama-b13689-bin-win-cpu-arm64.zip', 15595958, 'd9795ff6873deb4ae2cfdbe63ce0e276a05ee8873f62f625c5a6d2e3c8a5eb38']]],
  ['linux-cuda-13.5-x64', 'linux', 'x64', 'cuda', [['llama-b13689-bin-ubuntu-cuda-13.5-x64.tar.gz', 227633825, 'a696ca63c8af33c6995fb50a8985d92df09d34a94204e8ddc9a22eba1317e6d6'], ['cudart-llama-b13689-bin-ubuntu-cuda-13.5-x64.tar.gz', 444080033, '6c257faa52350fa86d97e37d029bb4d7514069437375bad3e7c6e35a6e70874d']]],
  ['linux-cuda-12.8-x64', 'linux', 'x64', 'cuda', [['llama-b13689-bin-ubuntu-cuda-12.8-x64.tar.gz', 244413936, 'ffa0bc3461b9b395b26bacfe1eae9510725985e4f11042863e1df27ca1d423c0'], ['cudart-llama-b13689-bin-ubuntu-cuda-12.8-x64.tar.gz', 594373580, '69ce15cf83e070d65208ad14df7edf9944b88873cf4e4c33c43f17541d2dc512']]],
  ['linux-cuda-13.5-arm64', 'linux', 'arm64', 'cuda', [['llama-b13689-bin-ubuntu-cuda-13.5-arm64.tar.gz', 222856639, 'f0527d774d74c471f3d9da637586ef935de96d6f2aa93c55891cf0063ed3847c'], ['cudart-llama-b13689-bin-ubuntu-cuda-13.5-arm64.tar.gz', 559873878, 'ba29d1186df7806ead242c454e0bf3f2d15f101ab17c844f24b31b0f90c9d884']]],
  ['linux-vulkan-x64', 'linux', 'x64', 'vulkan', [['llama-b13689-bin-ubuntu-vulkan-x64.tar.gz', 29510654, '83cf4b986f4c8d05b0318ed838b5175612177a0aebcaa277c7bf457f46ae5b8c']]],
  ['linux-vulkan-arm64', 'linux', 'arm64', 'vulkan', [['llama-b13689-bin-ubuntu-vulkan-arm64.tar.gz', 24943886, 'b1603df47abff490c92a2d8f50f37d3c61c26583eb86b68d6f86c5b578432bf1']]],
  ['linux-sycl-fp16-x64', 'linux', 'x64', 'sycl', [['llama-b13689-bin-ubuntu-sycl-fp16-x64.tar.gz', 79259891, 'cf2d2d49591c254c892a27f782845e30fb06e05559dcf7512a33ccf93114e906']]],
  ['linux-sycl-fp32-x64', 'linux', 'x64', 'sycl', [['llama-b13689-bin-ubuntu-sycl-fp32-x64.tar.gz', 79181912, '3fab67347dd91a2fe3cac8d0bf2a067b7de1ca8265d472893def40911bc02ce5']]],
  ['linux-cpu-x64', 'linux', 'x64', 'cpu', [['llama-b13689-bin-ubuntu-x64.tar.gz', 24821379, 'f84fd92b0566fde76df8951272fa713927506731fb66cfcd00d5c975467a668f']]],
  ['linux-cpu-arm64', 'linux', 'arm64', 'cpu', [['llama-b13689-bin-ubuntu-arm64.tar.gz', 20253056, '83b21c60a6274537bf00d644c6bf53e9bf61f9c2350d0ec33ec19614279aa01d']]],
  ['macos-arm64', 'macos', 'arm64', 'metal', [['llama-b13689-bin-macos-arm64.tar.gz', 17910559, 'f32c2a356a543af62a5b0ac607fed704271279d1dba05ce4650268f40adb0a19']]],

]

export function engineBuilds(): EngineBuild[] {
  return BUILDS.map(([id, os, arch, backend, files]) => ({
    id: `llama.cpp-${VERSION}-${id}`, engine: 'llama.cpp', version: VERSION, os, arch, backend, vendors: [...HELPS[backend]],
    files: files.map(([name, bytes, sha256]) => ({ name, url: FROM + name, bytes, sha256 })),
  }))
}

/**
 * The build that fits this computer best, or null when there is none for it.
 * NVIDIA gets CUDA when the driver is new enough, every other card gets Vulkan: it needs nothing installed and also computes on the processor.
 */
export function pickEngine(hw: Hardware, builds: EngineBuild[]): EngineBuild | null {
  const fitting = builds.filter((b) => b.engine === 'llama.cpp' && b.os === hw.os && b.arch === hw.cpu.arch)
  const find = (backend: EngineBackend, id = '') => fitting.find((b) => b.backend === backend && b.id.includes(id))
  const card = hw.gpus.find((g) => g.vendor !== 'other')
  const cuda = card?.vendor === 'nvidia' ? cudaFor(card, hw.os) : null
  return (card?.vendor === 'apple' ? find('metal') : undefined)
    ?? (cuda ? find('cuda', `cuda-${cuda}.`) : undefined)
    ?? (card && card.vendor !== 'apple' ? find('vulkan') : undefined)
    ?? find('cpu') ?? find('metal') ?? null
}

/**
 * Which CUDA fits: 13, 12 or none. From NVIDIA's CUDA release notes and the card types the builds are made for:
 * CUDA 13 starts with driver 580 and no longer knows the cards before RTX 20. RTX 20 and GTX 16 code is finished by the driver itself, which takes driver 620 for 13.5.
 * The CUDA 12 builds take driver 551.61 (12.4, Windows) or 570.26 (12.8, Linux), and 12.4 doesn't know RTX 50 yet.
 */
function cudaFor(card: Gpu, os: Os): 12 | 13 | null {
  const driver = /^\d{3}\.\d+/.test(card.driver ?? '') ? parseFloat(card.driver!) : 0
  const { name } = card
  const old = /\bGTX (TITAN|[79]\d{2}|10\d{2})|\bGT \d{3,4}|\bTITAN (X|V)|\bQuadro (P|M|K|GP|GV)\d|\bTesla (P|M|K|V)\d|\bMX[1-3]\d{2}\b/i.test(name)
  const known = /\bRTX (PRO |A|[3-9]0\d0|\d{4} (SFF )?Ada)/i.test(name)
  const newest = /\bRTX (50\d0|PRO )/i.test(name)
  if (!old && driver >= (known ? 580 : 620)) return 13
  return driver >= (os === 'windows' ? 551.61 : 570.26) && !(newest && os === 'windows') ? 12 : null
}
