/*
 * The names of the app's tools are for the model. Where one still slips into an answer, the person reads and hears plain words instead.
 * Only names with an underscore: "open" or "search" are words of everyday.
 */
export const TOOL_WORDS: Record<string, string> = {
  about_this_app: 'a look at the app', ask_helper: 'a question to a helper', ask_user: 'a question to you', change_app: 'a change to the app', change_chat: 'a change to this chat',
  click_at: 'a click', close_tab: 'closing a tab', compact_memory: 'making notes of the chat', connect_service: 'connecting a service', edit_file: 'a change to a file', follow_note: 'following a note',
  get_model: 'downloading a model', give_work: 'handing on work', hand_out: 'handing over a file', hand_over: 'handing over to you', kept_apps: 'your small programs', kept_write: 'writing into a small program', list_files: 'a look through the files',
  look_back: 'a look back', look_in_mine: 'a search in your things', make_bot: 'making a bot', make_chart: 'drawing a chart', make_file: 'making a file', make_pictures: 'making pictures', more_tools: 'more abilities',
  my_day: 'your day', my_notes: 'your notes', old_chats: 'your earlier chats', open_page: 'opening a page', open_tabs: 'the open tabs', pin_beside: 'pinning it beside the chat', read_document: 'reading a document', read_file: 'reading a file',
  read_page: 'reading a page', read_sheet: 'reading a table', remind_me: 'a reminder', run_command: 'a command', save_report: 'saving the report', search_files: 'a search in the files', see_side: 'a look beside the chat',
  set_schedule: 'a task for later', start_chat: 'a new chat', start_research: 'a research', start_work: 'work on this computer', team_card: 'a card for the team', team_propose: 'a proposal to the team',
  tell_bot: 'a word to a bot', tell_user: 'a message to you', unpin_beside: 'taking it from beside the chat', wake_me: 'a wake-up', write_file: 'writing a file', write_sheet: 'writing a table',
}
const NAME = /(?<![\w./\\-])[a-z]+(?:_[a-z]+)+(?![\w/\\]|\.\w|\()/g

/** For words that are no code. "the about_this_app tool" becomes "a look at the app". */
export function plainTools(text: string): string {
  return text.replace(new RegExp(`(?:\\b(?:the|a|my) )?[\`]?(${NAME.source})[\`]?(?: (?:tool|function))?`, 'gi'), (all, name: string) => TOOL_WORDS[name] ?? all)
}
/** While an answer is written: the end that may still become a name is held back until it is one, or isn't. */
export function withoutHalfName(text: string): string {
  const end = /[a-z]+_[a-z_]*$/.exec(text)
  return end && Object.keys(TOOL_WORDS).some((n) => n.startsWith(end[0])) ? text.slice(0, end.index).replace(/`$/, '') : text
}

const FENCED = /(^ {0,3}(?:`{3,}|~{3,})[^\n]*\n[^]*?(?:^ {0,3}(?:`{3,}|~{3,})[ \t]*$|(?![^])))/m
/** An answer as it is shown. Code blocks stay as they are, and in work all of it does: there such a name may be what the talk is about. */
export function shownWords(text: string, how: { work: boolean; grows: boolean }): string {
  if (how.work) return text
  return text.split(FENCED).map((part, i, all) => (i % 2 ? part : plainTools(how.grows && i === all.length - 1 ? withoutHalfName(part) : part))).join('')
}
