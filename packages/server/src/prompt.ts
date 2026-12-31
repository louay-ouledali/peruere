import { object, Problem } from './settings.ts'

const string = (value: unknown): value is string => typeof value === 'string'
const bool = (value: unknown) => typeof value === 'boolean'
const oneOf = (value: unknown, ...choices: string[]) => string(value) && choices.includes(value)
const numberIn = (min: number, max: number) => (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value)
const listOf = (check: (value: unknown) => boolean, max = 256) => (value: unknown) =>
  Array.isArray(value) && value.length <= max && value.every(check)
const optional = (check: (value: unknown) => boolean) => (value: unknown) => value === undefined || check(value)
const name = (value: unknown) => string(value) && /^[a-zA-Z0-9_-]{1,64}$/.test(value)

type Checks = Record<string, (value: unknown) => boolean>
function shape(value: unknown, checks: Checks): boolean {
  return object(value) && Object.keys(value).every(key => Object.hasOwn(checks, key)) &&
    Object.entries(checks).every(([key, check]) => check(value[key]))
}

function schema(value: unknown, depth = 0): boolean {
  if (depth > 40) return false
  if (object(value)) {
    // A reference may only lead to another place in the same description, never to an address.
    return Object.entries(value).every(([key, child]) =>
      (!['$ref', '$dynamicRef', '$recursiveRef'].includes(key) || !string(child) || child.startsWith('#')) && schema(child, depth + 1))
  }
  return !Array.isArray(value) || value.every(child => schema(child, depth + 1))
}

function contentPart(value: unknown): boolean {
  if (!object(value)) return false
  if (value.type === 'text') return shape(value, { type: string, text: string })
  if (value.type === 'image_url') {
    const dataImage = (url: unknown) => string(url) && /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/i.test(url)
    return shape(value, { type: string, image_url: image => shape(image, {
      url: dataImage, detail: optional(detail => oneOf(detail, 'auto', 'low', 'high')),
    }) })
  }
  return false
}

const functionCall = (value: unknown) => shape(value, { name, arguments: string })
const toolCall = (value: unknown) => shape(value, {
  type: type => type === 'function', id: string, function: functionCall,
})
function message(value: unknown): boolean {
  return shape(value, {
    role: role => oneOf(role, 'system', 'developer', 'user', 'assistant', 'tool', 'function'),
    content: optional(content => content === null || string(content) || listOf(contentPart)(content)),
    reasoning_content: optional(value => value === null || string(value)),
    name: optional(name),
    tool_calls: optional(listOf(toolCall)),
    tool_call_id: optional(string),
    function_call: optional(functionCall),
  }) && object(value) && (value.content != null || value.tool_calls !== undefined || value.function_call !== undefined)
}

const tool = (value: unknown) => shape(value, {
  type: type => type === 'function',
  function: fn => shape(fn, { name, description: optional(string), parameters: optional(value => object(value) && schema(value)), strict: optional(bool) }),
})
const toolChoice = (value: unknown) => oneOf(value, 'auto', 'none', 'required') ||
  shape(value, { type: type => type === 'function', function: fn => shape(fn, { name }) })
function format(value: unknown): boolean {
  if (!object(value)) return false
  if (value.type === 'json_schema') return shape(value, {
    type: string,
    json_schema: definition => shape(definition, {
      name, description: optional(string), strict: optional(bool), schema: value => object(value) && schema(value),
    }),
  })
  return shape(value, { type: type => oneOf(type, 'text', 'json_object') })
}

const checks: Checks = {
  model: string, messages: listOf(message, 4096), stream: bool,
  stream_options: value => shape(value, { include_usage: optional(bool), continuous_usage_stats: optional(bool) }),
  max_tokens: value => integer(value) && value > 0,
  max_completion_tokens: value => integer(value) && value > 0,
  temperature: numberIn(0, 2), top_p: numberIn(0, 1),
  top_k: value => integer(value) && value >= -1,
  min_p: numberIn(0, 1), seed: integer, presence_penalty: numberIn(-2, 2), frequency_penalty: numberIn(-2, 2),
  stop: value => string(value) || listOf(string, 4)(value),
  tools: listOf(tool), tool_choice: toolChoice, parallel_tool_calls: bool,
  response_format: format,
  reasoning_effort: value => oneOf(value, 'default', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'),
  chat_template_kwargs: value => object(value) && Object.entries(value).every(([key, child]) =>
    ['enable_thinking', 'thinking', 'add_generation_prompt', 'continue_final_message'].includes(key) && bool(child)),
}

/** `counts`: the engine stops by itself where its room ends. Others refuse a limit that is larger than the room left, so they only get one the client named. */
export function prompt(raw: Record<string, unknown>, models: readonly string[], maximum: number, counts = true) {
  const clean: Record<string, unknown> = {}
  for (const [field, check] of Object.entries(checks)) {
    if (!Object.hasOwn(raw, field)) continue
    const value = raw[field]
    if (!check(value)) {
      if (field === 'messages') throw new Problem(400, 'Check the messages. A picture must come with the request itself, not as an address.')
      throw new Problem(400, 'Check the value of ' + field + '.')
    }
    clean[field] = value
  }
  const model = clean.model
  if (!string(model) || !models.includes(model)) throw new Problem(400, 'Choose a model from the model list.')
  if (!Array.isArray(clean.messages) || !clean.messages.length) throw new Problem(400, 'Send at least one message.')
  if (clean.stream_options !== undefined && clean.stream !== true) throw new Problem(400, 'Use stream_options with streaming.')
  if (clean.stream === true) {
    const options = object(clean.stream_options) ? clean.stream_options : {}
    clean.stream_options = { include_usage: true, ...options }
  }
  const limit = Math.min(maximum, (clean.max_tokens as number | undefined) ?? maximum,
    (clean.max_completion_tokens as number | undefined) ?? maximum)
  if (clean.max_completion_tokens !== undefined) clean.max_completion_tokens = limit
  if (counts || clean.max_tokens !== undefined || clean.max_completion_tokens !== undefined) clean.max_tokens = limit
  return { clean, model, stream: clean.stream === true }
}
