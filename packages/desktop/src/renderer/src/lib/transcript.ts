import type { Message } from '@app/shared'

const prompts = new WeakMap<readonly Message[], ReadonlyMap<string, string>>()
const changes = new WeakMap<readonly Message[], string | null>()

/** The reply under which pending file comments are shown. */
export function lastChangesOf(list: readonly Message[]): string | null {
  const known = changes.get(list)
  if (known !== undefined) return known
  const id = list.findLast((m) => m.changes?.length)?.id ?? null
  changes.set(list, id)
  return id
}

export function keepLastChanges(before: readonly Message[], now: readonly Message[]): void {
  const id = changes.get(before)
  if (id !== undefined) changes.set(now, id)
}

/** Read the whole transcript, including the part above the visible tail. */
export function promptsOf(list: readonly Message[]): ReadonlyMap<string, string> {
  const known = prompts.get(list)
  if (known) return known
  const out = new Map<string, string>()
  let text: string | undefined
  for (const m of list) {
    if (m.role === 'user') text = m.text
    else if (text !== undefined) out.set(m.id, text)
  }
  prompts.set(list, out)
  return out
}

/** Answer updates that leave the order and user text alone share the same index. */
export function keepPrompts(before: readonly Message[], now: readonly Message[]): void {
  const known = prompts.get(before)
  if (known) prompts.set(now, known)
}
