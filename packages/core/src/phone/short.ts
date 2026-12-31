import type { Message, ToolCall } from '@app/shared'

/** The longest a text may be, how much all long texts may take together, and how long they are after that. */
const MOST = 4_000, TOGETHER = 1_500_000, LEAST = 200
const NOTE = '\n(The rest is on your computer.)'

/**
 * A session the way a phone gets it. The output of commands makes up nearly all of a long coding session, tens of megabytes,
 * and a line to a phone breaks under that. The newest texts keep the most. What still waits or runs stays whole: nobody should say yes to half a text.
 */
export function short(messages: Message[]): Message[] {
  let left = TOGETHER
  const cut = (text: string): string => {
    const most = left > 0 ? MOST : LEAST
    left -= Math.min(text.length, most)
    return text.length > most + NOTE.length ? text.slice(0, most) + NOTE : text
  }
  const call = (c: ToolCall): ToolCall => {
    if (c.state === 'asking' || c.state === 'waiting' || c.state === 'running') return c
    const input = c.input && typeof c.input === 'object' && !Array.isArray(c.input) ? Object.fromEntries(Object.entries(c.input).map(([k, v]) => [k, typeof v === 'string' ? cut(v) : v])) : c.input
    return { ...c, input, output: cut(c.output) }
  }
  // From the end to the beginning, so the newest come first.
  return messages.toReversed().map((m) => ({ ...m, ...(m.state === 'streaming' ? {} : { thinking: cut(m.thinking) }), ...(m.steps ? { steps: m.steps.toReversed().map((s) => ({ ...s, thinking: cut(s.thinking), calls: s.calls.toReversed().map(call).toReversed() })).toReversed() } : {}) })).toReversed()
}
