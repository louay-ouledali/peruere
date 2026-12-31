import type { ConnectionKind, Cost, Price } from '@app/shared'

/** To compare prices: two pages to read, one to write. */
export const perAnswer = (x: Price): number => 2_000 * x.input + 700 * x.output

// Read from the price pages of the providers on the day in PRICES_CHECKED.
const p = (input: number, cached: number, output: number, more: Partial<Price> = {}): Price => ({ input, cached, output, ...more })
/** Storing input for the next time costs a quarter more at these two. */
const kept = (input: number, cached: number, output: number, long?: Price['long']): Price => p(input, cached, output, { kept: input * 1.25, ...(long ? { long } : {}) })
/** Long requests at OpenAI: input doubles, output is half as much again. */
const gpt = (input: number, cached: number, output: number): Price => kept(input, cached, output, { above: 272_000, input: input * 2, cached: cached * 2, kept: input * 2.5, output: output * 1.5 })

type Known = [RegExp, Price][]
const LISTS: Partial<Record<ConnectionKind, Known>> = {
  'ollama-cloud': [
    [/^beam/, p(0.125, 0.015, 0.4)], [/^deepseek-v4\.1-flash/, p(0.3, 0.006, 1.2)], [/^deepseek-v4-pro/, p(1.32, 0.044, 3.96)], [/^ergo/, p(1.1, 0.033, 3.3)], [/^gemma4/, p(0.14, 0.05, 0.4)],
    [/^glm-5\.3-flash/, p(0.15, 0.03, 0.5)], [/^glm-5\.[234]/, p(1.4, 0.26, 4.4)], [/^gpt-oss:120b/, p(0.15, 0.014, 0.6)], [/^gpt-oss:20b/, p(0.07, 0.035, 0.3)], [/^hy4/, p(0.834, 0.042, 2.501)],
    [/^inkling-2-small/, p(0.3, 0.03, 1)], [/^kimi-k3\.1-pro/, p(2, 0.2, 10)], [/^kimi-k3(:|$)/, p(3, 0.3, 15)], [/^kimi-k2\.7-code/, p(0.95, 0.19, 4)], [/^kimi-k2\.6/, p(0.95, 0.16, 4)],
    [/^mimo-v2\.6-flash/, p(0.14, 0.0028, 0.28)], [/^mimo-v2\.6-pro/, p(0.435, 0.0036, 0.87)], [/^minimax-m3\.1-flash/, p(0.15, 0.015, 0.6)], [/^minimax-m3(:|$)/, p(0.6, 0.12, 2.4)], [/^mistral-large-4/, p(0.7, 0.07, 2.1)],
    [/^muse-spark-open/, p(1.25, 0.15, 4.25)], [/^nemotron-3\.5-super/, p(0.19, 0.025, 0.63)], [/^nemotron-3-super/, p(0.015, 0.015, 0.6)], [/^nemotron-3-ultra/, p(0.1, 0.1, 3)],
  ],
  anthropic: [
    [/^claude-(fable|mythos)-5-2/, kept(8, 0.2, 40)], [/^claude-(fable|mythos)-5-1/, kept(10, 0.25, 50)], [/^claude-(fable|mythos)-5(-\d{8})?$/, kept(10, 1, 50)],
    [/^claude-opus-5-[56]/, kept(4, 0.2, 20)], [/^claude-opus-(5(-\d{8})?$|4-[5678])/, kept(5, 0.5, 25)],
    [/^claude-sonnet-5-[56]/, kept(2, 0.1, 10)], [/^claude-sonnet-5(-\d{8})?$/, kept(2, 0.2, 10)], [/^claude-sonnet-4-6/, kept(3, 0.3, 15)],
    [/^claude-haiku-5-5/, kept(0.1, 0.01, 0.5, { above: 100_000, input: 0.5, cached: 0.05, kept: 0.625, output: 2.5 })], [/^claude-haiku-4-5/, kept(1, 0.1, 5)],
  ],
  openai: [
    [/^gpt-6\.[23]-astra(-\d{4}|$)/, gpt(8, 0.4, 40)], [/^gpt-6-astra(-\d{4}|$)/, gpt(10, 1, 50)], [/^gpt-6\.[12]-sol(-\d{4}|$)/, gpt(2, 0.1, 10)], [/^gpt-6-sol(-\d{4}|$)/, gpt(2, 0.2, 10)], [/^gpt-6\.1-terra(-\d{4}|$)/, gpt(1, 0.05, 5)], [/^gpt-6-luna(-\d{4}|$)/, gpt(0.1, 0.01, 0.5)],
    [/^gpt-5\.6-sol(-\d{4}|$)/, gpt(5, 0.5, 30)], [/^gpt-5\.6-terra(-\d{4}|$)/, gpt(2, 0.2, 12)], [/^gpt-5\.6-luna(-\d{4}|$)/, gpt(0.2, 0.02, 1.2)],
    [/^gpt-5\.5(-\d{4}|$)/, p(5, 0.5, 30, { long: { above: 272_000, input: 10, cached: 1, output: 45 } })], [/^gpt-5\.4(-\d{4}|$)/, p(2.5, 0.25, 15, { long: { above: 272_000, input: 5, cached: 0.5, output: 22.5 } })],
    [/^gpt-5\.4-mini/, p(0.75, 0.075, 4.5)], [/^gpt-5\.4-nano/, p(0.2, 0.02, 1.25)], [/^gpt-5\.2(-\d{4}|$)/, p(1.75, 0.175, 14)], [/^gpt-5\.1(-\d{4}|$)/, p(1.25, 0.125, 10)],
    [/^gpt-4\.1(-\d{4}|$)/, p(2, 0.5, 8)], [/^gpt-4\.1-mini/, p(0.4, 0.1, 1.6)], [/^gpt-4o(-\d{4}|$)/, p(2.5, 1.25, 10)], [/^gpt-4o-mini/, p(0.15, 0.075, 0.6)],
  ],
  deepseek: [[/^deepseek-(flash|v4-flash|v4\.1-flash)/, p(0.3, 0.006, 1.2)], [/^deepseek-v4-pro/, p(1.32, 0.044, 3.96)]],
  mistral: [
    [/^mistral-5(-0)?-flash/, p(0.21, 0.025, 0.6)], [/^mistral-5(-0)?-nano/, p(0.105, 0.0125, 0.3)], [/^mistral-large(-4-0|$)/, p(0.7, 0.07, 2.1)], [/^mistral-small-(4-0|2603|latest)/, p(0.15, 0.15, 0.6)], [/^zai-glm-5(-3|$)(?!-flash)/, p(1.4, 0.14, 4.4)], [/^zai-glm-latest/, p(1.4, 0.14, 4.4)], [/^ministral-(3-14b|14b)/, p(0.2, 0.2, 0.2)],
  ],
}

/** The price from the list. DeepSeek models are listed at their day price, which halves at quiet hours, so the estimate is rather too high than too low. */
export function listPrice(kind: ConnectionKind, name: string): Price | null {
  const list = LISTS[kind === 'ollama' ? 'ollama-cloud' : kind]
  // A cloud model has a mark at the end when it is used through Ollama on this computer.
  const plain = kind === 'ollama' ? name.replace(/[:-]cloud$/, '') : name
  return list?.find(([re]) => re.test(plain))?.[1] ?? null
}

export interface Usage { /** Input that was new. */ read: number; /** Input the provider still knew. */ cached: number; /** Part of `read` that was stored for the next time. */ kept: number; written: number }

export function costOf(price: Price, u: Usage): number {
  const at = price.long && u.read + u.cached > price.long.above ? price.long : price
  return ((u.read - u.kept) * at.input + u.kept * (at.kept ?? at.input) + u.cached * at.cached + u.written * at.output) / 1e6
}
export function add(a: Cost | null | undefined, b: Cost | null | undefined): Cost | null | undefined {
  if (a === undefined) return b
  if (b === undefined) return a
  if (!a || !b) return null
  return { usd: a.usd + b.usd, from: a.from === 'estimate' || b.from === 'estimate' ? 'estimate' : 'provider' }
}
