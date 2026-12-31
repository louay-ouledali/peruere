import { create } from 'zustand'

/** Words that are written but not sent, per chat. `new` is the start page. They stay when somebody looks at the settings in between. */
export const useWords = create<Record<string, string>>(() => ({}))
export const writeWords = (id: string, change: string | ((text: string) => string)): void => useWords.setState((s) => ({ [id]: typeof change === 'string' ? change : change(s[id] ?? '') }))

/** What was sent while there was no model yet, and from which box. It goes out as soon as there is one. */
export const useAsked = create<{ id: string | null; text: string }>(() => ({ id: null, text: '' }))
