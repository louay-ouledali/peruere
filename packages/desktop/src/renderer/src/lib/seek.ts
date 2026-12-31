import { create } from 'zustand'
import type { Screen } from './store.ts'

/** Finding a setting. What somebody types on any page of the settings lights up the pages that have it, and on the page the rows themselves. */
export type Topic = Exclude<Screen, 'chat'>
/**
 * Every row that stands on a page of the settings from the start: its page, its title as it is on the screen, and other words for the same thing, together with what lies below it.
 * A test looks whether the titles are still on the screen.
 */
export const SETTINGS: [Topic, string, string][] = [
  ['look', 'Theme', 'look design appearance skin style ready'], ['look', 'Colour', 'color accent red crimson purple blue green logo ring own'], ['look', 'Ground', 'dark light white black mode night day background'],
  ['look', 'By day', 'dark light mode windows automatic system night'], ['look', 'Background of the chats', 'wallpaper picture image photo stars night sky flame fade marble whatsapp'], ['look', 'How clearly it shows', 'wallpaper strength dim opacity'], ['look', 'It moves', 'animation effect motion drift live'], ['look', 'Behind the whole window', 'wallpaper everywhere list settings sidebar'],
  ['look', 'New words fade in', 'effect animation fade typing write appear motion'],
  ['look', 'Size of the words', 'font text letters bigger smaller zoom read'], ['look', 'Letters', 'font typeface serif georgia segoe book windows'],
  ['settings', 'How much to show', 'level simple advanced expert numbers details results'], ['settings', 'How it sounds', 'character tone style adviser plain personality own words system prompt instructions custom'], ['settings', 'Free the RAM', 'memory unload model idle minutes'],
  ['settings', 'Go on when the window is closed', 'background tray clock start close quit'], ['settings', 'Where files from the web go', 'downloads folder save path'], ['settings', 'Quick question', 'shortcut hotkey key small window anywhere'], ['settings', 'Ask about the screen', 'screenshot picture window look error explain read text shortcut hotkey key'], ['settings', 'Better words anywhere', 'rewrite translate shorter friendlier explain mark selection shortcut hotkey key correct mail'], ['settings', 'Save and bring in', 'import chatgpt claude export file history backup markdown text everything move new computer zip chats copy restore'], ['settings', 'Introduction', 'first steps start again tutorial over welcome'], ['settings', 'About Peruere', 'version licence license data folder privacy where are my chats'],
  ['voice', 'Language', 'speech dictate microphone english german french dictation'], ['voice', 'Names and rare words', 'dictate spelling vocabulary dictation'], ['voice', 'Where it runs', 'speech graphics card processor gpu cpu'], ['voice', 'Microphone', 'record input device sound mic dictation dictate'],
  ['voice', 'How fast it speaks', 'talk voice speed tempo'], ['voice', 'Pauses', 'talk wait silence turn'], ['voice', 'Cut in by speaking', 'talk interrupt'], ['voice', 'Quick answers', 'talk thinking speed'], ['voice', 'Open it by its name', 'wake word listen hey phrase'],
  ['permissions', 'New work', 'ask rights allowed folder free only look'], ['permissions', 'Always allowed', 'commands sites forget rights'], ['permissions', 'The AI’s browser', 'chrome edge cookies sign in pages web'], ['permissions', 'Programs', 'computer mouse windows control apps'],
  ['permissions', 'Your accounts', 'github google sign in publish send firebase vercel login password log out sign out'], ['permissions', 'What it can use', 'tools programs services install plugins skills abilities'], ['services', 'Your own server', 'mcp connect tools address'], ['services', 'GitHub', 'code repositories sign in account git'], ['permissions', 'Pay, send or delete on a page', 'money buy purchase paying buttons'],
  ['models', 'Who does what', 'main model roles chats simple work light helper easy questions'], ['models', 'How good they are with code', 'test exam programming'], ['models', 'For other programs', 'api server openai address key port editor local'], ['store', 'Runs well here', 'store download find hugging face new popular'], ['store', 'From other programs', 'ollama lm studio jan gpt4all bring import gguf add your own file folder'], ['store', 'Where models are kept', 'folder disk space path move storage'], ['computer', 'Engine', 'llama.cpp version cuda vulkan'],
  ['better', 'Profile', 'settings save file copy switch'], ['better', 'Measure', 'speed fast test benchmark tokens'], ['better', 'Something better', 'update newer engine suggestions ideas look'], ['better', 'Learning', 'auto picks learn answers'],
  ['connections', 'Another one', 'cloud api key openai anthropic claude gemini openrouter ollama server provider connect'], ['connections', 'When a task is too hard for this computer', 'stronger auto cloud cost'], ['connections', 'Who gets it', 'stronger model auto'], ['connections', 'Limit for each chat', 'money cost dollars budget spend price'], ['connections', 'A group of models', 'groups free limit keys turns'],
  ['services', 'Your day', 'calendar ics ical feed rss weather headlines news today'],
  ['web', 'Search the web', 'internet online off on'], ['web', 'The whole web', 'search service key exa brave tavily google engine provider'], ['web', 'Open sources', 'wikipedia maps news places'], ['web', 'Pages kept on your computer', 'cache empty history'],
  ['computer', 'Speed of your main model', 'fast tokens slow'], ['computer', 'All combinations', 'effort memory window context size'], ['computer', 'Optimizations', 'engine llama.cpp ik_llama.cpp ram gpu graphics card processor threads batch draft words compress tuning memory limit vram'], ['computer', 'Most time for thinking', 'effort long minutes limit wait'], ['computer', 'Keep the screen on while it works', 'sleep display power energy'], ['computer', 'Go past the limits', 'ram memory full heat temperature overload slow'],
  ['memory', 'What the AI did', 'undo take back changed files settings accounts commands history log'], ['memory', 'What you did', 'report week month pdf summary look back work boss days'], ['memory', 'It writes things down', 'remember facts about me privacy'], ['memory', 'Models elsewhere get all of it', 'cloud privacy remember'], ['memory', 'Forget everything', 'delete remember clear all reset erase'],
  ['bots', 'New bot', 'assistant task time daily every morning automatic repeat schedule cron agent timer trigger automation'], ['bots', 'Make your own', 'character persona assistant'], ['bots', 'A reminder', 'time remind'], ['bots', 'For the night', 'jobs overnight queue list sleep'], ['bots', 'From a file', 'load import bot share'], ['bots', 'Prompts', 'slash templates words commands snippets own shortcut'],
  ['programs', 'Small programs you keep', 'kept apps timer calculator page tools'],
  ['loras', 'Search the models that draw', 'image picture drawing model lora style'], ['voices', 'Search voices', 'more voices voice speak british american accent emma talk'],
  ['computer', 'New versions', 'engine update newer never ask'], ['computer', 'Add your own', 'own engine folder llama.cpp'],
  ['ready', 'Take one', 'assistant ready templates examples ideas'],
  ['phone', 'Let phones in', 'android wifi pair connect mobile'], ['phone', 'Network', 'wifi address router'], ['phone', 'What is protected', 'security encrypted finger'],
  ['team', 'Project', 'people share work together git invite colleagues members'],
]
/** Other words for a whole page, for whoever does not know what it is called here. */
export const PAGES: Partial<Record<Topic, string>> = {
  store: 'download get models hugging face', services: 'connect plugins integrations extensions mail email calendar notes tasks connectors', loras: 'image picture draw style lora loras', voices: 'voice voices speak read aloud english british accent', models: 'llm ai', connections: 'cloud api provider subscription',
  web: 'internet search google', bots: 'agents assistants automation schedules cron timer agenda', team: 'invite people colleagues share', phone: 'android mobile smartphone', look: 'theme design colours colors', settings: 'options preferences',
  voice: 'speech dictation talk microphone', memory: 'remember facts', computer: 'hardware gpu cpu', better: 'improve tune optimize', permissions: 'rights security safety allowed', programs: 'apps tools',
}
/** What was looked for comes into view as soon as it is there, also on a page that loads later. Only the first of a page does, and only when it does not show yet. */
export const toView = (el: HTMLElement | null): void => { if (el && el.closest('.page')?.querySelector('.row.hit, .way.hit') === el) el.scrollIntoView({ block: 'nearest' }) }
/** What is looked for right now. Empty: nothing, and every page looks as usual. */
export const useSeek = create<{ words: string }>(() => ({ words: '' }))
export const seek = (words: string): void => useSeek.setState({ words })

export const plain = (s: string): string => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[’']/g, '')
/** The names of a thousand chats are looked through at every letter, so each is taken apart once. */
export function once<T>(make: (s: string) => T): (s: string) => T {
  const had = new Map<string, T>()
  return (s) => { let x = had.get(s); if (x === undefined) { if (had.size > 20_000) had.clear(); had.set(s, (x = make(s))) } return x }
}
const parts = once((s): string[] => plain(s).split(/[^\p{L}\p{N}.]+/u).filter(Boolean))
/** One letter wrong, missing, too many, or two swapped. Only for words long enough that this can't be another word. */
function near(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  if (a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i)) return true
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2)
}
const fits = (want: string, word: string): boolean => word.startsWith(want) || (want.length >= 4 && word.includes(want)) || (want.length >= 5 && (near(want, word) || near(want, word.slice(0, want.length))))
/** Whether everything that was typed is found somewhere in these texts. */
export function hits(words: string, ...texts: string[]): boolean {
  const want = parts(words), there = texts.flatMap(parts)
  return want.length > 0 && want.every((w) => there.some((x) => fits(w, x)))
}
const ALSO = new Map(SETTINGS.map(([, title, also]) => [title, also]))
/** Whether a row of a page is one of those looked for. */
export const isHit = (words: string, title: string, text = ''): boolean => hits(words, title, text, ALSO.get(title) ?? '')
/** How many settings of each page fit. The name of a page counts as well. */
export function pagesWith(words: string, names: Record<string, string>): Map<Topic, number> {
  const out = new Map<Topic, number>()
  if (!parts(words).length) return out
  for (const [at, title, also] of SETTINGS) if (hits(words, title, also)) out.set(at, (out.get(at) ?? 0) + 1)
  for (const [at, name] of Object.entries(names)) if (!out.has(at as Topic) && hits(words, name, PAGES[at as Topic] ?? '')) out.set(at as Topic, 0)
  return out
}
/** The settings of a page that fit, by their names. */
export const rowsOf = (words: string, page: Topic): string[] => SETTINGS.filter(([at, title, also]) => at === page && hits(words, title, also)).map(([, title]) => title)
/** Cuts a text at the words that were typed, so they can be shown in colour. Every second piece is one of them. */
export function pieces(words: string, text: string): string[] {
  const want = parts(words).sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return want.length ? text.split(new RegExp(`((?<![\\p{L}\\p{N}])(?:${want.join('|')}))`, 'iu')) : [text]
}
