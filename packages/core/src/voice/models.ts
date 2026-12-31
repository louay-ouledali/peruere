import { z } from 'zod'
import { getJson } from '../store/remote.ts'
import { officialHost, type DownloadFile } from '../store/downloads.ts'

export interface VoiceSpec { id: string; name: string; summary: string; license: { name: string; url: string }; source: string; rawLanguage?: boolean; hints?: boolean; maxSeconds?: number; /** The model first, then the part that hears. */ files: [DownloadFile, DownloadFile] }

/**
 * Qwen3-ASR in the files the makers of llama.cpp publish (huggingface.co/ggml-org), so the engine the app already has can run it on every system, a Mac included.
 * Sizes and SHA-256 sums from Hugging Face, licence from the model pages, checked 2026-12-25.
 */
const LICENSE = { name: 'Apache 2.0', url: 'https://www.apache.org/licenses/LICENSE-2.0' }
const spec = (size: string, revision: string, name: string, summary: string, files: [string, number, string][]): VoiceSpec => {
  const repo = `https://huggingface.co/ggml-org/Qwen3-ASR-${size}-GGUF`
  return { id: `qwen3-asr-${size.toLowerCase()}`, name, summary, license: LICENSE, source: repo, rawLanguage: true, files: files.map(([file, bytes, sha256]) => ({ name: file, url: `${repo}/resolve/${revision}/${file}`, bytes, sha256 })) as VoiceSpec['files'] }
}
const MODELS: VoiceSpec[] = [
  spec('0.6B', 'b98bf4381df3b400b929dcaff0dc83b6dafe221b', 'Qwen3-ASR 0.6B Q8', 'The smaller Qwen model.', [
    ['Qwen3-ASR-0.6B-Q8_0.gguf', 804749536, '05c9e10cecb37f6fc0cac0e786195dba82f12c15021f0b8a09473dbf3b6f090d'], ['mmproj-Qwen3-ASR-0.6B-Q8_0.gguf', 214392544, '3b5e371a03e7d14bc1b5a66f38ff3c5eec3a99b3f96deb72b3814da9adafb16d']]),
  spec('1.7B', '3b2c29585c2180452ccb14d3b6b58127f352400d', 'Qwen3-ASR 1.7B Q8', 'Lower published English word error rate. Uses more memory.', [
    ['Qwen3-ASR-1.7B-Q8_0.gguf', 2165035232, 'cd5f5ce9d7c9c03ff47d54d7f2726e63a39e61e3001640c5d08b6e4d3aed1e6d'], ['mmproj-Qwen3-ASR-1.7B-Q8_0.gguf', 355709376, '24eaf9a96fa94fe36ed0c1de68d44cccdb3f2229ee614e5b1b5bab951bc37883']]),
]
export function voiceModels(): VoiceSpec[] { return MODELS }

const repo = 'ggml-org/cohere-transcribe-2.0-nano-GGUF'
const revision = 'b136349f147af4160b079e667e00601eda37a4a8'
const source = `https://huggingface.co/${repo}`
const names = ['cohere-transcribe-2.0-nano-Q8_0.gguf', 'mmproj-cohere-transcribe-2.0-nano-Q8_0.gguf'] as const
export const nano = {
  id: 'cohere-transcribe-2-nano-q8', name: 'Cohere Transcribe 2 Nano Q8',
  summary: 'Smaller than the others, with fewer wrong words in published English tests. 14 languages.',
  license: LICENSE, source, hints: false, maxSeconds: 35,
}
const digest = z.object({ size: z.number().int().positive().max(550_000_000), sha256: z.string().regex(/^[0-9a-f]{64}$/) })
const metadata = z.tuple([digest, digest])
export type NanoFiles = z.infer<typeof metadata>

export function nanoSpec(kept: unknown): VoiceSpec | null {
  const parsed = metadata.safeParse(kept)
  if (!parsed.success || parsed.data[0].size + parsed.data[1].size > 550_000_000) return null
  const files = names.map((name, i) => ({ name, url: `${source}/resolve/${revision}/${name}`, bytes: parsed.data[i]!.size, sha256: parsed.data[i]!.sha256 })) as VoiceSpec['files']
  return { ...nano, files }
}

/** Sizes and SHA-256 sums of the pinned revision, checked 2026-12-31. */
export const NANO_FILES: NanoFiles = [
  { size: 89_564_544, sha256: 'f74c2d3aad7fd4d21a35d4f073c52f773174f23f08e45714310defbc5ca711b7' },
  { size: 383_457_888, sha256: '8d63b09ac86cea21f190e35a3e7dabd0a1357499590fa9c7984c6e72c51ef90c' },
]
