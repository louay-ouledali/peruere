import type { PictureChoice } from './picture-shop.ts'

const HF = 'https://huggingface.co/', FREE = 'apache-2.0'
/** A model made of several files that is offered without a search, so the setup can bring it. Sizes and sums as Hugging Face gives them, 31 December 2026. */
export const READY: readonly PictureChoice[] = [{
  id: 'eced078e0f9a80433ffd47294d3b5302', name: 'Z-Image Turbo', repo: 'Tongyi-MAI/Z-Image-Turbo', page: `${HF}Tongyi-MAI/Z-Image-Turbo`, bases: [], recipe: 'z-image-turbo',
  maker: { name: 'Tongyi-MAI', logo: 'alibaba' }, anime: false, pictures: [], gated: false, downloads: 899_338, recommended: '12gb',
  about: 'Photos, illustration and readable lettering in English and Chinese.', good: ['Realistic photos', 'Text in pictures', 'General illustration'],
  license: { name: FREE, url: `${HF}Tongyi-MAI/Z-Image-Turbo` }, wording: { tags: false, adds: '', not: '', steps: 9, guidance: 1 },
  parts: [
    { role: 'diffusion_model', source: 'z_image_turbo-Q4_K_M.gguf', license: { name: FREE, url: `${HF}Tongyi-MAI/Z-Image-Turbo` }, file: { name: '745ec270db042409fde084d6b5cfccabf214a7fe5a494edf994a391125656afd.gguf', bytes: 4_981_532_736, sha256: '745ec270db042409fde084d6b5cfccabf214a7fe5a494edf994a391125656afd', url: `${HF}jayn7/Z-Image-Turbo-GGUF/resolve/6e2dff8e3abd78051c1211fb5833a03818a2f3cc/z_image_turbo-Q4_K_M.gguf` } },
    { role: 'llm', source: 'Qwen3-4B-Instruct-2507-Q4_K_M.gguf', license: { name: FREE, url: `${HF}unsloth/Qwen3-4B-Instruct-2507-GGUF` }, file: { name: '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597.gguf', bytes: 2_497_281_120, sha256: '3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597', url: `${HF}unsloth/Qwen3-4B-Instruct-2507-GGUF/resolve/a06e946bb6b655725eafa393f4a9745d460374c9/Qwen3-4B-Instruct-2507-Q4_K_M.gguf` } },
    { role: 'vae', source: 'split_files/vae/ae.safetensors', license: { name: FREE, url: `${HF}Comfy-Org/Z-Image-Turbo` }, file: { name: 'afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38.safetensors', bytes: 335_304_388, sha256: 'afc8e28272cd15db3919bacdb6918ce9c1ed22e96cb12c4d5ed0fba823529e38', url: `${HF}Comfy-Org/Z-Image-Turbo/resolve/6fc90a3b1b653e935a0d175e260736de25b84df5/split_files/vae/ae.safetensors` } },
  ],
}, {
  id: '9f908c058507647b1a0d0a3f1371f2e7', name: 'FLUX.2 Klein 4B', repo: 'black-forest-labs/FLUX.2-klein-4B', page: `${HF}black-forest-labs/FLUX.2-klein-4B`, bases: [], recipe: 'flux2-klein-4b',
  maker: { name: 'Black Forest Labs' }, anime: false, pictures: [], gated: false, downloads: 0,
  about: 'Four-step generation and reference-image editing.', good: ['Quick', 'Image editing'],
  license: { name: FREE, url: `${HF}black-forest-labs/FLUX.2-klein-4B` },
  parts: [
    { role: 'diffusion_model', source: 'flux-2-klein-4b-Q4_0.gguf', license: { name: FREE, url: `${HF}leejet/FLUX.2-klein-4B-GGUF` }, file: { name: 'd1023499ef3f2f82ff7c50e6778495195c1b6cc34835741778868428111f9ff4.gguf', bytes: 2_460_378_560, sha256: 'd1023499ef3f2f82ff7c50e6778495195c1b6cc34835741778868428111f9ff4', url: `${HF}leejet/FLUX.2-klein-4B-GGUF/resolve/3b1f5a9dc3abb32238b053aeb3d823c30afdacbd/flux-2-klein-4b-Q4_0.gguf` } },
    { role: 'llm', source: 'Qwen3-4B-Q4_0.gguf', license: { name: FREE, url: `${HF}Qwen/Qwen3-4B` }, file: { name: '92f4a83cdfe691b216a949f915e47f35f0ed85b833aa03490c719160ac5cdf7a.gguf', bytes: 2_375_773_472, sha256: '92f4a83cdfe691b216a949f915e47f35f0ed85b833aa03490c719160ac5cdf7a', url: `${HF}unsloth/Qwen3-4B-GGUF/resolve/22c9fc8a8c7700b76a1789366280a6a5a1ad1120/Qwen3-4B-Q4_0.gguf` } },
    { role: 'vae', source: 'flux2-vae.safetensors', license: { name: FREE, url: `${HF}black-forest-labs/FLUX.2-klein-4B` }, file: { name: '868fe7b343cc8f3a19dbcfcafbc3d5f888802be3f89bd81b65b3621a066ce8f3.safetensors', bytes: 336_211_292, sha256: '868fe7b343cc8f3a19dbcfcafbc3d5f888802be3f89bd81b65b3621a066ce8f3', url: `${HF}Comfy-Org/MOSS-Image/resolve/2929efe3cdd506c0a430bcfca70a9a8d805cc095/vae/flux2-vae.safetensors` } },
  ],
}]
/** The kept ones, and those of the list that nobody took yet. */
export const withReady = (kept: PictureChoice[]): PictureChoice[] => [...kept, ...READY.filter((r) => !kept.some((b) => b.id === r.id))]
