import type { ReactNode } from 'react'

/** The logos of known families and makers, as Lobe Icons gives them out (MIT). They belong to those makers and only say whose model it is. Each was looked at: shapes and colours, nothing that runs. */
const LOGOS = Object.fromEntries(Object.entries(import.meta.glob<string>('../logos/*.svg', { query: '?raw', import: 'default', eager: true })).map(([path, svg]) => [path.split('/').pop()!.slice(0, -4), svg.replace(/<title>.*?<\/title>/, '')]))
/** What a name says, the family before the maker: a model built from Qwen by somebody else still shows Qwen. */
const KNOWN: [RegExp, string][] = [
  [/qwen|qwq|qvq/i, 'qwen'], [/gemma/i, 'gemma'], [/gemini/i, 'gemini'], [/claude/i, 'claude'], [/anthropic/i, 'anthropic'], [/deepseek/i, 'deepseek'], [/(mi|mini|magi|dev|code|pix)stral|mixtral/i, 'mistral'],
  [/gpt(?!4all)|openai|whisper|\bo[1345]\b/i, 'openai'], [/kimi/i, 'kimi'], [/moonshot/i, 'moonshot'], [/(^|[^a-z])(chat)?glm|zhipu|z\.ai|zai/i, 'zhipu'], [/minimax/i, 'minimax'], [/hunyuan/i, 'hunyuan'], [/tencent/i, 'tencent'], [/(^|[^a-z])phi[- ]?\d|microsoft/i, 'microsoft'], [/azure/i, 'azure'], [/granite|\bibm\b/i, 'ibm'],
  [/nemotron|nvidia|minitron/i, 'nvidia'], [/command[- ]?[ra]|cohere|\baya\b/i, 'cohere'], [/olmo|molmo|tulu|allenai|\bai2\b/i, 'ai2'], [/\blfm|liquid/i, 'liquid'], [/\bmimo|xiaomi/i, 'xiaomimimo'], [/smol(lm|vlm)|hugging ?face/i, 'huggingface'], [/internlm|internvl/i, 'internlm'], [/falcon|\btii/i, 'tii'], [/exaone|\blg\b/i, 'lg'], [/stepfun|^step/i, 'stepfun'],
  [/hermes|nous/i, 'nousresearch'], [/ernie|baidu/i, 'baidu'], [/seed-?oss|bytedance|doubao/i, 'bytedance'], [/solar|upstage/i, 'upstage'], [/rwkv/i, 'rwkv'], [/openchat/i, 'openchat'], [/arcee/i, 'arcee'], [/essential/i, 'essentialai'], [/snowflake|arctic/i, 'snowflake'], [/jamba|ai21/i, 'ai21'], [/flux|black ?forest/i, 'bfl'], [/stable|stability|sdxl/i, 'stability'], [/grok|\bxai\b/i, 'xai'],
  [/lm ?studio/i, 'lmstudio'], [/ollama/i, 'ollama'], [/openrouter/i, 'openrouter'], [/groq/i, 'groq'], [/perplexity|sonar/i, 'perplexity'], [/together/i, 'together'], [/fireworks/i, 'fireworks'], [/cerebras/i, 'cerebras'], [/deepinfra/i, 'deepinfra'], [/bedrock|amazon|aws/i, 'aws'], [/github/i, 'github'], [/apple/i, 'apple'], [/llama(?!\.cpp)|\bmeta\b/i, 'meta'], [/\byi[- ]|01-ai/i, 'yi'], [/alibaba/i, 'alibaba'], [/google/i, 'google'],
]
const logoOf = (...names: (string | undefined)[]): string | null => { for (const n of names) { const hit = n && KNOWN.find(([is]) => is.test(n)); if (hit && LOGOS[hit[1]]) return hit[1] } return null }

/** Whose model it is, at one glance: the logo, or for somebody unknown the first letter. */
export function Maker({ name, maker, size = 36, plain }: { name: string; maker?: string; size?: number; /** In the colour of the words, for small menus. */ plain?: boolean }): ReactNode {
  const logo = logoOf(name, maker), style = { width: size, height: size, fontSize: Math.round(size * (logo ? 0.86 : 0.54)) }
  return logo ? <span className={`maker ${plain ? 'plain' : ''}`} style={style} title={maker} aria-hidden="true" dangerouslySetInnerHTML={{ __html: LOGOS[logo]! }} /> : <span className="maker letter" style={style} title={maker} aria-hidden="true">{(name.match(/[\p{L}\d]/u)?.[0] ?? '?').toUpperCase()}</span>
}
/** Only the logo of a maker, small, for a line of words. Nothing for somebody unknown. */
export function MakerSign({ maker, beside }: { maker: string; /** The name whose logo stands there already. */ beside?: string }): ReactNode { const logo = logoOf(maker); return logo && logo !== logoOf(beside) ? <span className="maker-sign" aria-hidden="true" dangerouslySetInnerHTML={{ __html: LOGOS[logo]! }} /> : null }
