/** A question of the AI to the user, with answers to choose from. The user can always write their own instead. */
export interface AskOption { label: string; /** What it means, in a few words. */ says?: string }
export interface AskItem { question: string; options: AskOption[]; /** More than one may be chosen. */ several?: true }
/** What the user said to one question. Nothing in it: they leave it to the AI. */
export interface AskAnswer { picks: number[]; words?: string }
export const ASK_LIMITS = { items: 4, options: 5, question: 300, label: 80, says: 160, words: 2_000 } as const

/** What was chosen, as words, or null when it was left open. */
export function answerText(q: AskItem, a: AskAnswer | undefined): string | null {
  const said = [...(a?.picks ?? []).flatMap((n) => (q.options[n] ? [q.options[n].label] : [])), ...(a?.words?.trim() ? [a.words.trim()] : [])]
  return said.length ? said.join(', ') : null
}
