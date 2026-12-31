import type { DrawModel, Hardware } from '@app/shared'
import type { DownloadFile } from '../store/downloads.ts'

/**
 * The official builds of stable-diffusion.cpp (github.com/leejet/stable-diffusion.cpp, MIT), version master-1352-400a530 of 27 December 2026,
 * with the sizes and SHA-256 sums GitHub publishes for them. Read on 29 December 2026. The Vulkan build for Windows was tried on an RTX 5070 Ti, the others were not.
 */
export const DRAW_VERSION = 'master-1352-400a530'
const FROM = `https://github.com/leejet/stable-diffusion.cpp/releases/download/${DRAW_VERSION}/sd-master-400a530-bin-`
const build = (name: string, bytes: number, sha256: string): DownloadFile => ({ name: `sd-${name}`, url: FROM + name, bytes, sha256 })
const WINDOWS = { vulkan: build('win-vulkan-x64.zip', 23999917, '8deed846e8ca3d3aff009f64bbde37b23719b9484e8fd091382640bfecce694a'), cpu: build('win-cpu-x64.zip', 21088491, '3e33a8c40f7527dcf2a9e0942f44df200529badc1ba7e747c3bc023dcd7e4be0') }
const LINUX = { vulkan: build('Linux-Ubuntu-24.04-x86_64-vulkan.zip', 40653433, '62a5d3f3913ec80cda499c2d2bd52e6d2e49eff6aa021dfbb2a5aa2bb8193d61'), cpu: build('Linux-Ubuntu-24.04-x86_64.zip', 35499266, 'd4ea6a1a1e3d98ae55efb136ea62c1e86406547896766fc14dd75cc75e9393dd') }
const MAC = build('Darwin-macOS-26.7.3-arm64.zip', 49982121, '102e391f5a3cebfba1c31aa78d00bf3f26a6f5fcb013e5100797234af396a904')

/** The build for this computer. Vulkan works on every card and needs nothing else, so there is no second choice to make. */
export function programFor(hw: Pick<Hardware, 'os' | 'gpus'> & { cpu: Pick<Hardware['cpu'], 'arch'> }): DownloadFile | null {
  if (hw.os === 'macos') return hw.cpu.arch === 'arm64' ? MAC : null
  if (hw.cpu.arch !== 'x64') return null
  const of = hw.os === 'windows' ? WINDOWS : LINUX
  return hw.gpus.some((g) => g.vendor !== 'other') ? of.vulkan : of.cpu
}

/** How a model wants to be asked. `tags`: it learned from short tags, and draws people small and faceless when it reads sentences. The rest is added to every picture a chat asks for. */
export interface Wording { tags: boolean; adds: string; not: string; steps: number; guidance: number; guide?: string | undefined; examples?: readonly string[] | undefined }
export interface Offered { id: string; name: string; kind: string; about: string; license: { name: string; url: string }; file: DownloadFile; wording?: Wording; sampler?: string; scheduler?: string; repo?: string; maker?: DrawModel['maker']; good?: string[]; recommended?: DrawModel['recommended'] }
/** Models in one file, from places anybody can read without an account. Sizes and sums as Hugging Face gives them, 29 December 2026. */
export const OFFERED: Offered[] = [
  {
    id: 'sdxl-base-q4', repo: 'stabilityai/stable-diffusion-xl-base-1.0', maker: { name: 'Stability AI', logo: 'stability' }, name: 'Stable Diffusion XL', kind: 'sdxl', good: ['Many LoRAs'], about: 'Detailed pictures of about 1,000 by 1,000 dots. Most LoRAs are made for it.', license: { name: 'CreativeML Open RAIL++-M', url: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/blob/main/LICENSE.md' },
    file: { name: 'stable-diffusion-xl-base-1.0-Q4_0.gguf', url: 'https://huggingface.co/gpustack/stable-diffusion-xl-base-1.0-GGUF/resolve/f00927e80a399ecb0bcacca868131d5e9d4e77aa/stable-diffusion-xl-base-1.0-Q4_0.gguf', bytes: 3940010720, sha256: '4ab9818c9b3428eca96834c51fe294885608480991463f55bd9be53c822567c3' },
  },
  {
    id: 'sdxl-base-fp16', repo: 'stabilityai/stable-diffusion-xl-base-1.0', maker: { name: 'Stability AI', logo: 'stability' }, name: 'Stable Diffusion XL FP16', kind: 'sdxl', good: ['Many LoRAs', 'Fine detail'],
    about: 'The full-precision checkpoint for finer SDXL detail. Uses more memory than the Q4 choice.', license: { name: 'CreativeML Open RAIL++-M', url: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/blob/main/LICENSE.md' },
    file: { name: 'sd_xl_base_1.0.safetensors', url: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/resolve/f298da3c058bd8f1f1c62f3ecfa775244a243897/sd_xl_base_1.0.safetensors', bytes: 6_938_078_334, sha256: '31e35c80fc4829d14f90153f4c74cd59c90b779f6afe05a74cd6120b893f7e5b' },
  },
  {
    id: 'realvisxl-v5-fp16', repo: 'SG161222/RealVisXL_V5.0', maker: { name: 'SG161222' }, name: 'RealVisXL V5.0', kind: 'sdxl', good: ['Realistic photos'],
    about: 'SDXL fine-tuned for photography.', license: { name: 'CreativeML Open RAIL++-M', url: 'https://huggingface.co/SG161222/RealVisXL_V5.0' },
    file: { name: 'RealVisXL_V5.0_fp16.safetensors', url: 'https://huggingface.co/SG161222/RealVisXL_V5.0/resolve/main/RealVisXL_V5.0_fp16.safetensors', bytes: 6_938_065_488, sha256: '6a35a7855770ae9820a3c931d4964c3817b6d9e3c6f9c4dabb5b3a94e5643b80' },
    sampler: 'dpm++sde', scheduler: 'karras',
    wording: { tags: false, adds: '', not: '', steps: 30, guidance: 5 },
  },
  {
    id: 'animagine-xl-4-opt', repo: 'cagliostrolab/animagine-xl-4.0', maker: { name: 'Cagliostro Research Lab' }, good: ['Anime and manga'], recommended: 'anime', name: 'Animagine XL 4.0', kind: 'sdxl', sampler: 'euler_a', scheduler: 'discrete', about: 'For anime and manga. Pictures of about 1,000 by 1,000 dots, and LoRAs made for Stable Diffusion XL work with it.', license: { name: 'CreativeML Open RAIL++-M', url: 'https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0/blob/main/LICENSE.md' },
    file: { name: 'animagine-xl-4.0-opt.safetensors', url: 'https://huggingface.co/cagliostrolab/animagine-xl-4.0/resolve/2b7c1b397761bf5bd3cc42e5b39ec99314a75a96/animagine-xl-4.0-opt.safetensors', bytes: 6938350040, sha256: '6327eca98bfb6538dd7a4edce22484a1bbc57a8cff6b11d075d40da1afb847ac' },
    // From the page of its makers. Seen on 31 December 2026: the same scene in sentences gave two tiny figures, in tags two faces.
    wording: { tags: true, guide: 'English Danbooru tags, with subject counts first, then character appearance and scene.', adds: 'safe, masterpiece, high score, great score, absurdres', not: 'nsfw, lowres, bad anatomy, bad hands, text, error, missing finger, extra digits, fewer digits, cropped, worst quality, low quality, low score, bad score, average score, signature, watermark, username, blurry', steps: 28, guidance: 5 },
  },
  {
    id: 'sd15-q4', repo: 'stable-diffusion-v1-5/stable-diffusion-v1-5', maker: { name: 'Runway' }, name: 'Stable Diffusion 1.5', kind: 'sd1', good: ['Small', 'Quick'], about: 'Older and simpler, for computers with little memory. Pictures of about 500 by 500 dots.', license: { name: 'CreativeML Open RAIL-M', url: 'https://huggingface.co/spaces/CompVis/stable-diffusion-license' },
    file: { name: 'stable-diffusion-v1-5-pruned-emaonly-Q4_0.gguf', url: 'https://huggingface.co/second-state/stable-diffusion-v1-5-GGUF/resolve/031b5f5df991f511b3f5fa8fed6d99048ababb69/stable-diffusion-v1-5-pruned-emaonly-Q4_0.gguf', bytes: 1566768416, sha256: 'b8944e9fe0b69b36ae1b5bb0185b3a7b8ef14347fe0fa9af6c64c4829022261f' },
  },
]
