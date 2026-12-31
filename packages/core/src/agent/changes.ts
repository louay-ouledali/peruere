import type { AppEvent, FileChange } from '@app/shared'
import type { Undo } from '../parts.ts'

export interface Pair { before: string; after: string }

/** The states of the folder around each call of one answer, in order. */
export function pairsOf(events: AppEvent[], messageId: string): Pair[] {
  const calls = new Set(events.flatMap((e) => (e.type === 'answer.step' && e.messageId === messageId ? e.calls.map((c) => c.callId) : [])))
  const found = new Map<string, Partial<Pair>>()
  for (const e of events) if (e.type === 'tool.saved' && calls.has(e.callId)) found.set(e.callId, { before: e.before, ...(e.after ? { after: e.after } : {}) })
  return [...found.values()].filter((p): p is Pair => !!p.after)
}
/** Every state the log still needs. */
export function statesIn(events: Iterable<AppEvent>): string[] {
  const out: string[] = []
  for (const e of events) if (e.type === 'tool.saved') out.push(e.before, ...(e.after ? [e.after] : [])); else if (e.type === 'project.taken') out.push(e.before, e.after)
  return [...new Set(out)]
}

/** What an answer changed, all calls together. What somebody else changed between two calls is not part of it. */
export async function changesOf(undo: Undo, pairs: Pair[]): Promise<FileChange[]> {
  const touched = new Map<string, { first: number; last: number; change: FileChange }>()
  for (const [i, p] of pairs.entries()) {
    if (p.before === p.after) continue
    for (const change of await undo.changes(p.before, p.after)) {
      const t = touched.get(change.path)
      if (t) t.last = i
      else touched.set(change.path, { first: i, last: i, change })
    }
  }
  const out: FileChange[] = []
  for (const [path, t] of touched) {
    // Changed more than once: compare the first state with the last. A file that is back as it was is no change.
    if (t.first === t.last) out.push(t.change)
    else out.push(...(await undo.changes(pairs[t.first]!.before, pairs[t.last]!.after)).filter((c) => c.path === path))
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : 1))
}

/** The other way round, the oldest call first. `taken`: the files the Undo really put back, so only these come back. */
export async function redoAll(undo: Undo, folder: string, pairs: Pair[], taken: string[]): Promise<{ restored: string[]; left: { path: string; why: string }[] }> {
  const restored = new Set<string>(), left = new Map<string, string>(), mine = new Set(taken)
  for (const p of pairs) {
    if (p.before === p.after) continue
    const r = await undo.restore(folder, p.after, p.before, mine)
    for (const f of r.restored) restored.add(f)
    for (const l of r.left) if (!left.has(l.path)) left.set(l.path, l.why)
  }
  return { restored: [...restored].filter((f) => !left.has(f)).sort(), left: [...left].map(([path, why]) => ({ path, why })) }
}

export async function undoAll(undo: Undo, folder: string, pairs: Pair[]): Promise<{ restored: string[]; left: { path: string; why: string }[] }> {
  const restored = new Set<string>(), left = new Map<string, string>()
  for (const p of pairs.toReversed()) {
    if (p.before === p.after) continue
    const r = await undo.restore(folder, p.before, p.after)
    for (const f of r.restored) restored.add(f)
    for (const l of r.left) if (!left.has(l.path)) left.set(l.path, l.why)
  }
  return { restored: [...restored].filter((f) => !left.has(f)).sort(), left: [...left].map(([path, why]) => ({ path, why })) }
}
