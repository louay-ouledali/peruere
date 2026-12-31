import type { Tensor, Value } from './gguf.ts'

/**
 * How much memory a conversation takes in llama.cpp (rules of b13689), at 16-bit precision.
 * Checked against the sizes the engine itself reported for Qwen4 35B, Qwen3.5 4B and Gemma 4 12B.
 */

/** Models with a sliding window that don't write down which layers use it: every n-th layer sees everything, or the first of each n. */
const WINDOW_EVERY: Record<string, { every: number; fullFirst?: boolean; window?: number }> = {
  gemma2: { every: 2, window: 4096 }, gemma3: { every: 6 }, gemma3n: { every: 5 }, 'gpt-oss': { every: 2 }, cohere2: { every: 4 }, cohere2moe: { every: 4, fullFirst: true },
  exaone4: { every: 4 }, 'exaone-moe': { every: 4, window: 128 }, olmo2: { every: 4 }, afmoe: { every: 4 }, plamo3: { every: 8 }, mellum: { every: 4 }, laguna: { every: 4, fullFirst: true },
}
/** These carry a window in the file, but the engine doesn't use it. */
const WINDOW_IGNORED = new Set(['phi3', 'llama', 'mistral3', 'qwen2', 'qwen2moe', 'qwen2vl', 'qwen3', 'qwen3moe', 'qwen3vl', 'qwen3vlmoe', 'starcoder2'])

/** Signs of a memory this file has no rule for. A wrong number is worse than none. */
const UNKNOWN_KEYS = ['attention.compress_ratios', 'attention.indexer.head_count', 'attention.kv_source_layers', 'attention.kv_source_map', 'attention.key_length_mla_swa', 'loop.count']
const UNKNOWN_TENSORS = /\.(time_mix_|channel_mix_|cross_attn_|attn_kda|attn_la_|cca_)/

/** Tokens the engine reads in one go. The window keeps that many on top of its own length. */
const BATCH = 2_048

export function contextMemory(arch: string, layers: number, meta: Map<string, Value>, tensors: Tensor[]): { perToken: number; fixed: number } | null {
  const get = (key: string) => meta.get(`${arch}.${key}`)
  const int = (key: string): number | null => { const v = get(key); return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null }
  const perLayer = (key: string, layer: number): number | null => { const v = get(key); return Array.isArray(v) ? (v[layer] ?? null) : int(key) }

  const indexed = arch === 'qwen4exp'
  if (get('attention.causal') === false || (!indexed && UNKNOWN_KEYS.some((k) => get(k) !== undefined))) return null
  const byLayer = new Map<number, Map<string, Tensor>>()
  for (const t of tensors) {
    const m = /^blk\.(\d+)\.(.+)$/.exec(t.name)
    if (!m || Number(m[1]) >= layers) continue
    if (UNKNOWN_TENSORS.test(`.${m[2]}`)) return null
    const layer = byLayer.get(Number(m[1])) ?? new Map<string, Tensor>()
    byLayer.set(Number(m[1]), layer.set(m[2]!, t))
  }

  const windowed = windowRule(arch, layers, get, int)
  if (!windowed) return null
  const embedding = int('embedding_length')
  const shared = arch === 'gemma3n' ? Math.max(0, layers - 20) : (int('attention.shared_kv_layers') ?? 0)

  let perToken = 0
  let fixed = 0
  for (let i = 0; i < layers; i++) {
    const parts = byLayer.get(i)
    if (!parts) return null
    const reads = i >= layers - shared // uses the memory of an earlier layer
    const names = [...parts.keys()]
    const state = names.some((n) => n.startsWith('ssm_'))
    const conv = names.some((n) => n.startsWith('shortconv.'))
    const attention = parts.has('attn_k.weight') || parts.has('attn_kv_a_mqa.weight') || (!state && parts.has('attn_qkv.weight'))

    if (state) {
      const [d, inner, kernel, groups] = [int('ssm.state_size'), int('ssm.inner_size'), int('ssm.conv_kernel'), int('ssm.group_count') ?? 0]
      if (d === null || inner === null || kernel === null || kernel < 1 || get('ssm.householder_count') !== undefined) return null
      // Kept at 32 bits whatever the precision of the rest.
      fixed += ((kernel - 1) * (inner + 2 * groups * d) + d * inner) * 4
    } else if (conv) {
      const kept = int('shortconv.l_cache')
      if (kept === null || kept < 1 || embedding === null) return null
      fixed += (kept - 1) * embedding * 4
    }
    if (reads) continue
    if (!attention) {
      if (!state && !conv && names.some((n) => n.startsWith('attn_') && !n.includes('norm'))) return null
      continue
    }

    const heads = perLayer('attention.head_count', i)
    if (!heads) return null
    const kvHeads = perLayer('attention.head_count_kv', i) ?? heads
    const small = windowed.uses(i)
    const usual = embedding === null ? null : Math.floor(embedding / heads)
    const key = (small ? int('attention.key_length_swa') : null) ?? int('attention.key_length') ?? usual
    const val = (small ? int('attention.value_length_swa') : null) ?? int('attention.value_length') ?? usual
    if (key === null || val === null) return null
    // The tensor must agree with the description, else this model works in a way not covered here.
    const made = parts.get('attn_k.weight')?.dims[1]
    if (made !== undefined && made !== key * kvHeads) return null
    if (parts.has('attn_kv_a_mqa.weight') && int('attention.key_length_mla') === null) return null

    const bytes = kvHeads * (key + val) * 2
    if (small) fixed += bytes * Math.ceil((windowed.window + BATCH) / 256) * 256
    else perToken += bytes
    if (indexed && int('attention.indexer.key_length')) perToken += int('attention.indexer.key_length')! * kvHeads * 2
  }
  // A looped model goes through its layers several times, and each round remembers the conversation for itself.
  const loops = Math.max(1, int('num_loops') ?? 1)
  perToken *= loops; fixed *= loops
  return Number.isSafeInteger(perToken) && Number.isSafeInteger(fixed) && perToken + fixed > 0 ? { perToken, fixed } : null
}

function windowRule(arch: string, layers: number, get: (key: string) => Value | undefined, int: (key: string) => number | null): { window: number; uses(layer: number): boolean } | null {
  const none = { window: 0, uses: () => false }
  const known = WINDOW_EVERY[arch]
  const window = int('attention.sliding_window') ?? known?.window ?? 0
  if (!window || WINDOW_IGNORED.has(arch)) return none
  const pattern = get('attention.sliding_window_pattern')
  if (Array.isArray(pattern)) return pattern.length >= layers ? { window, uses: (i) => pattern[i] !== 0 } : null
  if (!known) return null
  const every = typeof pattern === 'number' ? pattern : known.every
  if (!Number.isSafeInteger(every) || every < 0) return null
  return { window, uses: (i) => every === 0 || (known.fullFirst ? i % every !== 0 : i % every < every - 1) }
}
