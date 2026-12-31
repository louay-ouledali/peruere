import type { Message, ToolCall } from '@app/shared'
import { partsOf, type Part } from './duo.ts'

/** Steps that do something. They stay visible, and are never folded away with what was only looked at. */
const DEEDS: ReadonlySet<string> = new Set(['open', 'open_tabs', 'close_tab', 'download', 'press', 'keys', 'hand_over', 'picture', 'click_at', 'set_schedule', 'remind_me', 'wake_me', 'tell_user', 'compact_memory', 'change_chat', 'start_work', 'start_chat', 'remember', 'forget'])
/** These give the user something, so they stand on their own. */
const MADE: ReadonlySet<string> = new Set(['make_file', 'make_chart', 'make_pictures', 'hand_out'])
export type Item = { kind: 'words'; key: string; text: string } | { kind: 'said'; key: string; text: string } | { kind: 'thought'; key: string; text: string } | { kind: 'notes'; key: string; text: string; asked: boolean } | { kind: 'looked'; key: string; calls: ToolCall[] } | { kind: 'call'; key: string; call: ToolCall } | { kind: 'plan'; key: string; parts: Part[] }

/** Where notes took the place of the older part. */
export const notesTitle = (asked: boolean): string => (asked ? 'It shortened what it reads here' : 'The window was full, so it wrote notes and went on from those')

/** What the agent did, in order. Things it only looked at are gathered into one line, so the changes stand out. */
export function itemsOf(m: Pick<Message, 'steps' | 'notes' | 'mix' | 'task' | 'added'>, thoughts: boolean): Item[] {
  const out: Item[] = [], steps = m.steps ?? []
  const notes = (here: (step: number) => boolean): void => { for (const [n, x] of (m.notes ?? []).entries()) if (here(x.step)) out.push({ kind: 'notes', key: `n${n}`, text: x.text, asked: !!x.asked }) }
  /** What the user wrote while it worked. */
  const said = (here: (step: number) => boolean): void => { for (const a of m.added ?? []) if (here(a.step)) out.push({ kind: 'said', key: a.id, text: a.text }) }
  for (const [i, step] of steps.entries()) {
    said((n) => n === i)
    // Steps for a piece of the plan are shown inside of it. A task of a plan is an answer of its own.
    if (step.piece && !m.task) continue
    notes((n) => n === i)
    if (thoughts && step.thinking.trim()) out.push({ kind: 'thought', key: `t${i}`, text: step.thinking.trim() })
    if (step.text.trim()) out.push({ kind: 'words', key: `w${i}`, text: step.text })
    for (const call of step.calls) {
      // The list itself stands beside the chat.
      if (call.tool === 'tasks' && call.state !== 'failed') continue
      // The notes stand right below and say the same.
      if (call.tool === 'compact_memory' && call.state === 'done' && m.notes?.some((n) => n.asked && n.step >= i)) continue
      const parts = call.tool === 'give_work' ? partsOf(m, call.id) : []
      if (parts.length) { out.push({ kind: 'plan', key: call.id, parts }); continue }
      const last = out.at(-1)
      if (call.state === 'done' && call.risk === 'read' && call.tool !== 'ask_helper' && !DEEDS.has(call.tool) && !MADE.has(call.tool)) { if (last?.kind === 'looked') last.calls.push(call); else out.push({ kind: 'looked', key: call.id, calls: [call] }) }
      else out.push({ kind: 'call', key: call.id, call })
    }
  }
  // Written before the last words, which are no step.
  notes((n) => n >= steps.length)
  said((n) => n >= steps.length)
  return out
}

const WRITES: ReadonlySet<string> = new Set(['write_file', 'edit_file'])
/** The way to a finished answer as one line, once it is longer than two steps. What gives the user something, a plan, and what still needs a look stay outside of it. */
export function wayOf(items: Item[]): { line: string; inside: Item[]; outside: Item[] } | null {
  const stays = (i: Item): boolean => i.kind === 'plan' || i.kind === 'said' || (i.kind === 'call' && (MADE.has(i.call.tool) || i.call.tool === 'ask_user' || !!i.call.did || !!i.call.session || !!i.call.account || i.call.fact !== undefined || ['asking', 'running', 'waiting'].includes(i.call.state)))
  const inside = items.filter((i) => !stays(i)), calls = inside.flatMap((i) => (i.kind === 'looked' ? i.calls : i.kind === 'call' ? [i.call] : []))
  if (inside.length < 3 || !calls.length) return null
  const ok = calls.filter((c) => c.state === 'done'), writes = ok.filter((c) => WRITES.has(c.tool)), files = new Set(writes.map((c) => String((c.input as { path?: unknown } | null)?.path ?? c.id))).size, ran = ok.filter((c) => c.tool === 'run_command').length, looked = ok.filter((c) => c.risk === 'read' && !DEEDS.has(c.tool)).length, other = ok.length - writes.length - ran - looked, bad = calls.length - ok.length
  const parts = [looked && `looked at ${looked} ${looked === 1 ? 'place' : 'places'}`, files && `changed ${files} ${files === 1 ? 'file' : 'files'}`, ran && `ran ${ran} ${ran === 1 ? 'command' : 'commands'}`, other && `did ${other} ${other === 1 ? 'other thing' : 'other things'}`, bad && `${bad} did not work`].filter(Boolean).join(', ')
  return { line: parts.charAt(0).toUpperCase() + parts.slice(1), inside, outside: items.filter(stays) }
}
