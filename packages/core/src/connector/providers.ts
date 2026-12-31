import type { ConnectionKind, Provider, Where } from '@app/shared'

/** Addresses of the providers' own pages, read on 26 December 2026. They all speak the same language. */
const KNOWN: NonNullable<Provider['known']> = [
  { name: 'Google Gemini', address: 'https://generativelanguage.googleapis.com/v1beta/openai', keyPage: 'https://aistudio.google.com/apikey' },
  { name: 'Groq', address: 'https://api.groq.com/openai/v1', keyPage: 'https://console.groq.com/keys' },
  { name: 'Cloudflare', address: 'https://api.cloudflare.com/client/v4/accounts/ACCOUNT_ID/ai/v1', keyPage: 'https://dash.cloudflare.com/profile/api-tokens' },
  { name: 'SambaNova', address: 'https://api.sambanova.ai/v1', keyPage: 'https://cloud.sambanova.ai/apis' },
  { name: 'Cerebras', address: 'https://api.cerebras.ai/v1', keyPage: 'https://cloud.cerebras.ai' },
  { name: 'NVIDIA', address: 'https://integrate.api.nvidia.com/v1', keyPage: 'https://build.nvidia.com/settings/api-keys' },
  { name: 'Z.ai', address: 'https://api.z.ai/api/paas/v4', keyPage: 'https://z.ai/manage-apikey/apikey-list' },
  { name: 'Cohere', address: 'https://api.cohere.ai/compatibility/v1', keyPage: 'https://dashboard.cohere.com/api-keys' },
  { name: 'xAI', address: 'https://api.x.ai/v1', keyPage: 'https://console.x.ai' },
  { name: 'Together', address: 'https://api.together.xyz/v1', keyPage: 'https://api.together.ai/settings/api-keys' },
  { name: 'Fireworks', address: 'https://api.fireworks.ai/inference/v1', keyPage: 'https://app.fireworks.ai/settings/users/api-keys' },
  { name: 'Hugging Face', address: 'https://router.huggingface.co/v1', keyPage: 'https://huggingface.co/settings/tokens' },
]

/** Everything the app can connect to. Nothing here is contacted before the user connects it. */
export const PROVIDERS: Provider[] = [
  { kind: 'ollama', name: 'Ollama on this computer', text: 'Free. Uses the models you already have in Ollama. Models with cloud in their name run at Ollama instead.', address: 'http://127.0.0.1:11434', key: 'none', keyPage: null, ownAddress: true, reports: { cost: false, balance: true } },
  { kind: 'ollama-cloud', name: 'Ollama Cloud', text: 'Large open models that run at Ollama. Tells the app what is left of your credits.', address: 'https://ollama.com', key: 'needed', keyPage: 'https://ollama.com/settings/keys', ownAddress: false, reports: { cost: false, balance: true } },
  { kind: 'openrouter', name: 'OpenRouter', text: 'One key for hundreds of models of many makers, some of them free. Tells the app the exact price of each answer.', address: 'https://openrouter.ai/api/v1', key: 'needed', keyPage: 'https://openrouter.ai/settings/keys', ownAddress: false, reports: { cost: true, balance: true } },
  { kind: 'anthropic', name: 'Anthropic', text: 'The Claude models. Needs an API key: a Claude subscription can\'t be used here.', address: 'https://api.anthropic.com', key: 'needed', keyPage: 'https://platform.claude.com/settings/keys', ownAddress: false, reports: { cost: false, balance: false } },
  { kind: 'openai', name: 'OpenAI', text: 'The GPT models. Needs an API key: a ChatGPT subscription can\'t be used here.', address: 'https://api.openai.com/v1', key: 'needed', keyPage: 'https://platform.openai.com/api-keys', ownAddress: false, reports: { cost: false, balance: false } },
  { kind: 'deepseek', name: 'DeepSeek', text: 'The DeepSeek models from their maker. Tells the app what is left of your balance.', address: 'https://api.deepseek.com', key: 'needed', keyPage: 'https://platform.deepseek.com/api_keys', ownAddress: false, reports: { cost: false, balance: true } },
  { kind: 'mistral', name: 'Mistral', text: 'The Mistral models, run in Europe.', address: 'https://api.mistral.ai/v1', key: 'needed', keyPage: 'https://console.mistral.ai/api-keys', ownAddress: false, reports: { cost: false, balance: false } },
  { kind: 'company', name: "Your company's server", text: 'The models of your company. It gets what you send to one of its models and keeps none of it.', address: '', key: 'needed', keyPage: null, ownAddress: true, reports: { cost: false, balance: false } },
  { kind: 'custom', name: 'Another server', text: 'Anything that speaks the OpenAI language: LM Studio, vLLM, llama.cpp, any company with such an address, a server at work.', address: '', key: 'maybe', keyPage: null, ownAddress: true, reports: { cost: false, balance: false }, known: KNOWN },
]
export const providerOf = (kind: ConnectionKind): Provider => PROVIDERS.find((p) => p.kind === kind)!

/** Where an address leads. Private ranges and names without a dot stay inside the user's own network. */
export function whereIs(address: string): Where {
  const host = new URL(address).hostname.toLowerCase().replace(/^\[|\]$/g, '')
  // Only a real number address counts: 10.example.com is a name like any other.
  const ip = /^[\d.]+$/.test(host)
  if (host === 'localhost' || host.endsWith('.localhost') || host === '::1' || (ip && host.startsWith('127.'))) return 'here'
  if ((ip && /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)\d/.test(host)) || /^f[cd][0-9a-f]{2}:|^fe[89ab][0-9a-f]:/.test(host) || host.endsWith('.local') || host.endsWith('.lan') || !/[.:]/.test(host)) return 'network'
  return 'cloud'
}

/** Cleans what the user typed, and refuses an address that would send a key in the open over the internet. */
export function addressOf(typed: string): string {
  const text = typed.trim()
  if (!text) throw new Error('Type the address of the server first.')
  let url: URL
  try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http${/^(localhost|[\d.]+|\[[0-9a-f:]+\]|[^./:]+)(:\d+)?(\/|$)/i.test(text) ? '' : 's'}://${text}`) } catch { throw new Error('This is not an address the app understands. An example: http://localhost:1234/v1') }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('The address has to start with http or https.')
  if (url.username || url.password) throw new Error('Put the key into its own field, not into the address.')
  if (url.protocol === 'http:' && whereIs(url.href) === 'cloud') throw new Error('This server is on the internet, so the address has to start with https. Otherwise others could read along.')
  url.hash = ''; url.search = ''
  return url.href.replace(/\/+$/, '')
}
