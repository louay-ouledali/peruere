import type { AppEvent, ProjectCheck, Proven, RanCheck } from '@app/shared'
import { counted, kindOfCommand, open } from '../work/words.ts'

const CHECKS = new Set(['tests', 'types', 'build', 'style'])
/** Written by the app itself at the end of the output, when a command came to its end with a fault. */
const FAILED = /\[It ended with code \d+\.\]/
/** A check that repairs or writes down anew what it finds is a change. */
const WRITES = /(?:^|\s)(?:-u|-w|--(?:fix|write|update\w*|fix-\w+|update-snapshots?))(?:[\s=]|$)|:(?:fix|update)\b/

/** Goes through what happened in a chat: every change of the project, and every command that came to its end. */
export function ranIn(events: readonly AppEvent[], on: { change: () => void; ran: (command: string, output: string, ok: boolean, at: string) => void }): void {
  const calls = new Map<string, { tool: string; command: string }>(), saved = new Set<string>(), no = new Set<string>()
  for (const e of events) {
    if (e.type === 'answer.step') for (const c of e.calls) calls.set(c.callId, { tool: c.tool, command: c.tool === 'run_command' ? commandIn(c.input) : '' })
    else if (e.type === 'tool.answered' && e.decision === 'no') no.add(e.callId)
    else if (e.type === 'tool.saved' && e.after) {
      saved.add(e.callId)
      const c = calls.get(e.callId)
      // Tests and builds leave things behind, and that changes nothing about the work.
      if (e.after !== e.before && !(c?.command && CHECKS.has(kindOfCommand(c.command)) && open(c.command) && !WRITES.test(c.command))) on.change()
    } else if (e.type === 'answer.undone' || e.type === 'answer.redone' || e.type === 'project.taken' || e.type === 'project.ended' || e.type === 'project.newer' || (e.type === 'project.branch' && !e.made) || (e.type === 'project.saved' && e.back)) on.change()
    else if (e.type === 'tool.done') {
      const c = calls.get(e.callId)
      if (!c || no.has(e.callId)) continue
      if ((c.tool === 'edit_file' || c.tool === 'write_file') && e.ok && !saved.has(e.callId)) { on.change(); continue }
      // One that was refused, stopped or never began says nothing.
      if (c.tool === 'run_command' && (e.ok || FAILED.test(e.output))) on.ran(c.command, e.output, e.ok, e.at)
    }
  }
}
/** What the checks of a chat have shown. The words of the model are never looked at, only what really ran and what changed after it. */
export function provenBy(events: readonly AppEvent[], has: ProjectCheck[]): Proven {
  const ran = new Map<RanCheck['kind'], RanCheck>()
  let changed = false
  ranIn(events, {
    change: () => { changed = true; for (const [kind, r] of ran) if (r.state === 'passed') ran.set(kind, { ...r, state: 'old' }) },
    ran: (command, output, ok, at) => {
      const kind = kindOfCommand(command)
      if (!CHECKS.has(kind) || !open(command)) return
      const n = kind === 'tests' ? counted(output) : null
      ran.set(kind as RanCheck['kind'], { kind: kind as RanCheck['kind'], command, state: ok ? 'passed' : 'failed', ...(n ? { tests: n } : {}), at })
    },
  })
  const order = ['tests', 'types', 'build', 'style'] as const, all = order.flatMap((k) => ran.get(k) ?? [])
  return { changed, ran: all, open: order.flatMap((k) => { const r = ran.get(k); return !r || r.state === 'old' ? has.find((c) => c.kind === k) ?? [] : [] }) }
}
function commandIn(input: string): string { try { const c = (JSON.parse(input) as { command?: unknown }).command; return typeof c === 'string' ? c : '' } catch { return '' } }
