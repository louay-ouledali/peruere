import type { AppEvent } from '@app/shared'

/*
 * In a small memory what the tools say of themselves takes much of the room. So the seldom needed ones stay out until
 * they are wanted: named by the model (more_tools), used before in this chat, or asked for in plain words.
 */

/** What the tool that brings them says, with their names behind it. */
export const MORE = 'Loads tools that are left out to save room. Call it before you say you can\'t do something. Names:'

/** From this size on everything is there from the start. */
export const ROOMY = 32_768

const SELDOM_NEEDED = ['set_schedule', 'schedules', 'connect_service', 'change_app', 'make_bot', 'change_chat', 'start_chat', 'forget', 'look_back', 'tell_bot', 'make_chart', 'github', 'hand_out', 'get_model']
/** At work: what moves a browser. */
const BROWSER = ['look', 'open', 'open_tabs', 'close_tab', 'download', 'press', 'type', 'scroll', 'keys', 'wait', 'hand_over']
/** In the smallest memory, besides. */
const TINY = ['make_file', 'my_notes', 'remind_me', 'ask_user', 'start_work', 'look_in_mine', 'old_chats', 'kept_apps', 'kept_write', 'read_sheet', 'write_sheet']

/** What always stands in front of a model on this computer. Everything else goes through one tool, see `engine/few.ts`. */
export const FRONT: ReadonlySet<string> = new Set(['store', 'search', 'read_page', 'open_page', 'about_this_app', 'ask_user', 'remember', 'look_in_mine', 'make_file', 'start_work', 'list_files', 'search_files', 'read_file', 'edit_file', 'write_file', 'run_command', 'look', 'open', 'press', 'type', 'tasks'])
/** The same for work. What belongs to a talk with the app stands behind the one tool there, so the tools for the task are not lost among it. */
export const WORK_FRONT: ReadonlySet<string> = new Set([...FRONT].filter((t) => !['open_page', 'about_this_app', 'remember', 'look_in_mine'].includes(t)))

const WORDS: [RegExp, string[]][] = [
  [/remind|wake me|erinner|weck/i, ['remind_me', 'wake_me', 'set_schedule']],
  [/every (day|morning|evening|week|month|hour)|daily|weekly|schedule|jeden|jede woche/i, ['set_schedule', 'schedules']],
  [/colou?r|theme|setting|dark mode|light mode|farbe|einstellung/i, ['change_app']],
  [/\bbots?\b/i, ['make_bot', 'tell_bot']],
  [/did (we|i)\b|last (week|month|time)|yesterday|earlier chat|older chat|my (things|notes|files)|gestern|letzte woche/i, ['look_in_mine', 'old_chats', 'my_notes', 'look_back']],
  [/\b(?:make|write|prepare|summarize|draft)\b[^.!?\n]{0,80}\breport\b/i, ['look_back']],
  [/chart|graph|diagram/i, ['make_chart']],
  [/install|\bmodels?\b|télécharge|modell|herunterlad/i, ['get_model']],
  [/web ?site|web ?page|browser|https?:|www\.|click|screenshot/i, BROWSER],
  [/github|pull request|issue/i, ['github']],
  [/\b(file|document|pdf|spreadsheet)\b|datei|dokument/i, ['make_file', 'read_sheet', 'write_sheet']],
  [/forget|vergiss/i, ['forget']],
]

/** What this chat has asked for: by plain words of the user, by using it, or by name. */
export function wanted(log: AppEvent[]): ReadonlySet<string> {
  const names = new Set<string>()
  for (const e of log) {
    if (e.type === 'message.user') for (const [says, some] of WORDS) { if (says.test(e.text)) for (const n of some) names.add(n) }
    if (e.type !== 'answer.step') continue
    for (const c of e.calls) {
      names.add(c.tool)
      if (c.tool !== 'more_tools') continue
      try { for (const n of (JSON.parse(c.input) as { names?: string[] }).names ?? []) names.add(n) } catch { /* broken input loads nothing */ }
    }
  }
  return names
}

/** What stays out of a window of this size. The smallest work has its own rule for what it can do without. */
export function leftOut(window: number, work: boolean): ReadonlySet<string> {
  const small = window < ROOMY / 2
  // The smallest work keeps what moves a browser, because driving a program is what some of it is.
  // The instructions for work count on these.
  const out = new Set(window >= ROOMY ? [] : [...SELDOM_NEEDED, ...(work && !small ? BROWSER : []), ...(work || small ? TINY : [])])
  if (work && small) for (const n of ['make_file', 'make_chart', 'hand_out']) out.delete(n)
  else if (work) out.delete('make_file')
  return out
}
