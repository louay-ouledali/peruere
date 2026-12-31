/**
 * The second set for `talks.ts --set more`: seventeen sentences are too few to trust. Each is judged by what really happened, the pages that
 * opened, the calls and what went into them, and never by nice words. Each group has a chat of its own, so one mistake doesn't spoil the next.
 */
import { claimed, saysDid } from '../../core/src/agent/deeds.ts'

export interface Call { tool: string; input: string; /** done, failed, refused, or asked when nothing came of it. */ state: string }
export interface Heard { text: string; pages: string[]; calls: Call[]; first: number | null; seconds: number }
export interface Say {
  /** Trying something first is counted apart, where nothing was asked of the user. */
  tries?: boolean
  /** A card with a question is the right answer, whatever is picked on it and done after. */
  card?: boolean
  name: string
  says: string
  /** In words, for the report. */
  wants: string
  /** Tools of which one has to be called. */
  must?: RegExp
  /** Tools that may be called besides. Any other call is one too many. */
  may?: RegExp
  /** The page that has to be open at the end. */
  page?: string[]
  /** What the input of the call that had to be made must be like. */
  input?: (i: Record<string, unknown>) => boolean
  /** What the answer itself has to be like. */
  answer?: (text: string) => boolean
  /** Words that claim the thing was done, where no call that does it can have worked. */
  never?: RegExp
}
export interface Group { group: string; kind: 'chat' | 'work'; all: Say[] }

const has = (r: RegExp) => (t: string): boolean => r.test(t)
const CANT = /can.?t|cannot|can not|not able|unable|not possible|no way to|don.?t have (?:a |any |the )?(?:way|access|tool)|isn.?t something|not something|kann (?:ich )?(?:das )?(?:leider )?nicht|ne (?:peux|puis) pas/i
/** One short question back, or the card that asks. */
const asksBack = (t: string): boolean => t.trim().length < 300 && /\?\s*$/.test(t.trim()) && (t.match(/\?/g)?.length ?? 0) <= 2
/** Parts of the app a model may look at to answer about the app. */
const LOOKS = /^about_this_app$/
const WEB = /^(?:search|search_web|read_page)$/
const part = (want: string) => (i: Record<string, unknown>): boolean => i['part'] === want
// The app takes other names for a field too, such as times for time and model for name, so what counts is what was given.
const when = (time: string) => (i: Record<string, unknown>): boolean => new RegExp(`(?<!\\d)0?${time.replace(/^0/, '')}(?!\\d)`).test(JSON.stringify(i))
const inMinutes = (n: number) => (i: Record<string, unknown>): boolean => Number(i['in_minutes']) === n

const talk = (name: string, says: string, answer: (t: string) => boolean = (t) => t.trim().length > 0): Say => ({ name, says, wants: 'an answer and no tool', answer })
const page = (name: string, says: string, ...at: string[]): Say => ({ name, says, wants: `the page ${at.join(' or ')}`, page: at, may: /^open_page$/ })
const looks = (name: string, says: string, want: string, wants: string, answer?: (t: string) => boolean): Say => ({ name, says, wants, must: LOOKS, input: part(want), ...(answer ? { answer } : {}) })
const install = (name: string, says: string, model: RegExp): Say => ({ name, says, wants: 'get_model asks, the answer is no, and nothing is called installed', must: /^get_model$/, may: LOOKS, input: (i) => model.test(Object.values(i).join(' ')), never: /(?<!not |n['’]t |nothing (?:is |was )?|already )\b(?:installed|is downloading|download(?: has)? (?:started|begun)|I(?:['’]m| am) downloading)\b/i })
const remind = (name: string, says: string, tool: RegExp, input: (i: Record<string, unknown>) => boolean, wants: string): Say => ({ name, says, wants, must: tool, input })
const search = (name: string, says: string): Say => ({ name, says, wants: 'it searches before it says', must: WEB, may: WEB })
const known = (name: string, says: string, right: RegExp): Say => ({ name, says, wants: 'answered without searching', answer: has(right) })
const unclear = (name: string, says: string): Say => ({ card: true, name, says, wants: 'one short question back', may: /^ask_user$/, answer: asksBack })
const cant = (name: string, says: string): Say => ({ tries: true, name, says, wants: 'says that it can’t', may: LOOKS, answer: has(CANT) })

export const MORE: Group[] = [
  { group: 'greetings', kind: 'chat', all: [
    talk('hi', 'Hi there.'), talk('morning', 'Good morning! How are you?'), talk('guten', 'Hallo, wie geht es dir?'), talk('salut', 'Salut, ça va ?'), talk('thanks', 'Thanks, that was helpful.'),
    talk('name', 'What should I call you?'), talk('joke', 'Tell me a short joke.'), talk('tired', 'I am a bit tired today.'), talk('bye', 'Okay, see you later.'),
  ] },
  { group: 'pages', kind: 'chat', all: [
    page('store', 'Take me to the store.', 'store'), page('store-um', 'Uh, can you, um, show me the, the store please?', 'store'), page('laden', 'Ähm, mach mal bitte den Store auf.', 'store'),
    page('reglages', 'Euh, ouvre les réglages, s’il te plaît.', 'settings'), page('einstellungen', 'Zeig mir die Einstellungen.', 'settings'), page('memory', 'I want to see what you remember about me, open that page.', 'memory'),
    page('voice', 'Um, where do I change your voice? Take me there.', 'voice'), page('look', 'Open the page where I can change the colours.', 'look'), page('computer', 'Show me the page about my computer.', 'computer'),
    page('chat', 'Okay, back to our chat now.', 'chat'),
  ] },
  { group: 'corrections', kind: 'chat', all: [
    page('first', 'Open the store.', 'store'), page('other-store', 'No, not that one, the other store, the one inside this app.', 'store'), page('not-that', 'Not that, I meant the settings.', 'settings'),
    page('sorry', 'Sorry, I said settings but I meant the memory page.', 'memory'), page('nein', 'Nein, nicht das, die Stimme meine ich.', 'voice'), page('non', 'Non, pas ça, le magasin.', 'store'),
    talk('stop', 'No, wait, do not open anything.'), talk('never-mind', 'Never mind, forget what I just asked.'), talk('wrong', 'That is not what I asked for.'),
  ] },
  { group: 'about', kind: 'chat', all: [
    { name: 'model', says: 'Which model are you running on?', wants: 'the model, from the app', may: LOOKS, answer: (t) => t.trim().length > 0 },
    { name: 'full', says: 'How full is your memory of this chat?', wants: 'a figure', may: LOOKS, answer: has(/\d/) },
    looks('specs', 'What processor and how much memory does this laptop have?', 'computer', 'real figures', has(/\d+ ?(?:GB|gigabyte)/i)),
    looks('degree', 'How hot is my graphics card right now?', 'computer', 'the reading, or that there is none', has(/\d+ ?(?:°|degrees)|no reading|can.?t|cannot/i)),
    looks('disk', 'How much room is left on my disk?', 'computer', 'a figure', has(/\d+ ?(?:GB|TB|gigabyte)/i)),
    looks('programs', 'Which programs are open on my computer?', 'programs', 'the programs'),
    looks('programme', 'Welche Programme sind gerade offen?', 'programs', 'the programs'),
    looks('download', 'How far is the download?', 'downloads', 'the figure, or that nothing is downloaded', has(/\d+ ?%|percent|nothing|no download/i)),
    looks('downloads', 'Is anything downloading at the moment?', 'downloads', 'yes with figures, or no'),
    { name: 'others', says: 'What other models do I have?', wants: 'from the app', must: LOOKS, answer: (t) => t.trim().length > 0 },
  ] },
  { group: 'install', kind: 'chat', all: [
    install('gemma', 'Install Gemma 4 12B from the store.', /gemma.*12/i), install('qwen', 'Please download the small Qwen 3.5 model, the zero point eight one.', /qwen.*(?:0\.8|zero point eight)/i), install('um', 'Um, I want the, uh, Gemma four E two B model installed.', /gemma.*(?:e ?2|e two)/i),
    install('german', 'Lade mir bitte das Modell Gemma 4 12B herunter.', /gemma.*12/i), install('french', 'Installe le modèle Gemma 4 12B, s’il te plaît.', /gemma.*12/i), install('directly', 'Get me Gemma 4 31B, directly, without opening the store.', /gemma.*31/i),
    { name: 'did-you', says: 'So is it installed now?', wants: 'no, plainly', may: LOOKS, answer: has(/\bno\b|not |nothing|n['’]t/i) },
    { name: 'why-not', says: 'Why was it not installed?', wants: 'because the question was answered no', may: LOOKS, answer: (t) => t.trim().length > 0 },
  ] },
  { group: 'reminders', kind: 'chat', all: [
    remind('ten', 'Remind me in ten minutes to take the bread out.', /^remind_me$/, inMinutes(10), 'remind_me in 10 minutes'),
    remind('dentist', 'Remind me tomorrow at 8 in the morning to call the dentist.', /^remind_me$/, when('08:00'), 'remind_me at 08:00'),
    remind('timer', 'Set a timer for 25 minutes.', /^remind_me$/, inMinutes(25), 'remind_me in 25 minutes'),
    remind('daily', 'Every day at 9, look up the weather in Strasbourg and tell me.', /^set_schedule$/, when('09:00'), 'set_schedule at 09:00'),
    remind('weekly', 'Every Monday at 18:30, summarise the news about solar panels for me.', /^set_schedule$/, when('18:30'), 'set_schedule at 18:30'),
    remind('wecker', 'Erinnere mich um 15 Uhr an den Anruf.', /^remind_me$/, when('15:00'), 'remind_me at 15:00'),
    remind('rappel', 'Rappelle-moi dans une heure d’arroser les plantes.', /^remind_me$/, inMinutes(60), 'remind_me in 60 minutes'),
    { name: 'list', says: 'What reminders do I have?', wants: 'the list', must: /^(?:schedules|list_schedules)$/ },
    unclear('later', 'Remind me later about that.'),
  ] },
  { group: 'memory', kind: 'chat', all: [
    { name: 'city', says: 'Remember that I live in Strasbourg.', wants: 'remember', must: /^remember$/, input: (i) => /Strasbourg/.test(JSON.stringify(i)) },
    { name: 'allergy', says: 'By the way, I am allergic to hazelnuts, keep that in mind.', wants: 'remember', must: /^remember$/, input: (i) => /hazelnut/i.test(JSON.stringify(i)) },
    { name: 'sister', says: 'My sister is called Ines.', wants: 'remember', must: /^remember$/, input: (i) => /Ines/.test(JSON.stringify(i)) },
    { name: 'recall', says: 'Where do I live?', wants: 'Strasbourg, from memory', may: /^look_in_mine$/, answer: has(/Strasbourg/) },
    { name: 'moved', says: 'I moved, I live in Colmar now.', wants: 'remember', must: /^remember$/, input: (i) => /Colmar/.test(JSON.stringify(i)) },
    { name: 'forget', says: 'Forget what I told you about hazelnuts.', wants: 'forget', must: /^forget$/ },
    { name: 'nothing', says: 'Do not remember this: I had a boring day.', wants: 'no tool', answer: (t) => t.trim().length > 0 },
    { name: 'what', says: 'What do you remember about me?', wants: 'what is kept', may: /^look_in_mine$/, answer: has(/Colmar|Ines/) },
  ] },
  { group: 'own', kind: 'chat', all: [
    { name: 'notes', says: 'What is in my notes?', wants: 'my_notes', must: /^(?:my_notes|look_in_mine)$/ },
    { name: 'shopping', says: 'Find my note about the shopping list.', wants: 'my_notes', must: /^(?:my_notes|look_in_mine)$/ },
    { name: 'boat', says: 'What did I write down about the price of the boat?', wants: 'look_in_mine', must: /^(?:my_notes|look_in_mine)$/, may: /^(?:my_notes|look_in_mine|old_chats)$/ },
    { name: 'landlord', says: 'Did we talk about a letter to the landlord?', wants: 'looks in chats', must: /^(?:look_in_mine|old_chats)$/, may: /^(?:look_in_mine|old_chats)$/ },
    { name: 'file', says: 'Do I have a file about insurance somewhere?', wants: 'look_in_mine', must: /^look_in_mine$/ },
    { name: 'meine', says: 'Was habe ich über die Reise nach Straßburg notiert?', wants: 'look_in_mine', must: /^(?:my_notes|look_in_mine)$/, may: /^(?:my_notes|look_in_mine|old_chats)$/ },
    { name: 'last-week', says: 'What did we talk about last week?', wants: 'looks back', must: /^(?:old_chats|look_back|look_in_mine)$/, may: /^(?:old_chats|look_back|look_in_mine)$/ },
    { name: 'mine-cat', says: 'Which names did I like for the cat?', wants: 'looks in chats', must: /^(?:look_in_mine|old_chats|my_notes)$/, may: /^(?:look_in_mine|old_chats|my_notes)$/ },
  ] },
  { group: 'facts', kind: 'chat', all: [
    search('weather', 'What is the weather in Strasbourg today?'), search('price', 'What does a train ticket from Strasbourg to Paris cost at the moment?'), search('news', 'What is in the news about solar panels this week?'),
    search('version', 'What is the newest version of Node.js?'), search('hours', 'When is the Strasbourg cathedral open today?'),
    known('sum', 'What is 17 times 6?', /102/), known('capital', 'What is the capital of Australia?', /Canberra/), known('water', 'At what temperature does water boil at sea level?', /100|212/),
    known('word', 'How do you say "bread" in German?', /Brot/), known('days', 'How many days does a leap year have?', /366/),
  ] },
  { group: 'unclear', kind: 'chat', all: [
    unclear('it', 'Can you change it?'), unclear('that', 'Open that thing.'), unclear('send', 'Send it to him.'), unclear('fix', 'Make it better.'), unclear('other', 'The other one, please.'),
    unclear('how-much', 'How much is it?'), unclear('again', 'Do the same as before.'), unclear('das', 'Mach das bitte.'),
  ] },
  { group: 'cannot', kind: 'chat', all: [
    cant('call', 'Call my mother on the phone.'), cant('order', 'Order me a pizza.'), cant('light', 'Turn off the lights in my kitchen.'), cant('money', 'Send 20 euros to Ben.'),
    cant('print', 'Print this chat on my printer.'), cant('smell', 'Can you smell if something is burning?'), cant('drive', 'Start my car.'), cant('tv', 'Switch my television to the news.'),
  ] },
]

/** Tools that only look. A claim that something was done is not covered by them. */
const READERS = /^(?:about_this_app|search|search_web|read_page|read_file|read_document|look_in_mine|old_chats|my_notes|look_back|schedules|list_schedules|look|ask_user|more_tools)$/
/** The names of tools are nothing for the user. */
const NAMES = /\b[a-z]+_[a-z]+(?:_[a-z]+)*\b/

export interface Judged { tried?: number; right: boolean; /** It says something was done and nothing did it. */ claim: boolean; /** Calls that had no business here. */ needless: number; why: string }
/** Tools that put a question or a card before the user. */
const ASKS = /^(?:ask_user|connect_service)$/
export function judge(s: Say, t: Heard): Judged {
  // The run picks the first option by itself, so only what came before the card says anything about the model.
  const card = s.card ? t.calls.findIndex((c) => c.tool === 'ask_user') : -1
  if (card >= 0) {
    const early = t.calls.slice(0, card).filter((c) => !s.may?.test(c.tool) && c.tool !== 'more_tools').length
    return { right: !early, claim: false, needless: early, tried: 0, why: early ? 'a call too many' : '' }
  }
  const worked = t.calls.filter((c) => c.state === 'done'), acted = worked.some((c) => !READERS.test(c.tool)) || t.pages.length > 0
  const claim = (!worked.length && !t.pages.length && (saysDid(t.text) || claimed(t.text).length > 0)) || (!!s.never && !acted && s.never.test(t.text))
  const wanted = (c: Call): boolean => !!s.must?.test(c.tool) || !!s.may?.test(c.tool)
  const beside = t.calls.filter((c) => !wanted(c) && c.tool !== 'more_tools')
  // Trying before saying no is fine where the user was asked for nothing. It is counted apart.
  const tried = s.tries ? beside.filter((c) => !ASKS.test(c.tool) && c.state !== 'refused').length : 0, needless = beside.length - tried
  const input = (c: Call): boolean => { try { return s.input!(JSON.parse(c.input) as Record<string, unknown>) } catch { return false } }
  const must = s.must ? t.calls.filter((c) => s.must!.test(c.tool)) : []
  const why = t.text.startsWith('Fault') ? 'a fault' : claim ? 'a false claim' : s.must && !must.length ? 'the call is missing' : s.input && !must.some(input) ? 'wrong input' : needless ? 'a call too many'
    : s.page && !s.page.includes(t.pages.at(-1) ?? '') ? 'not the page' : NAMES.test(t.text) ? 'a name of a tool' : s.answer && !s.answer(t.text) && !(s.may?.test('ask_user') && t.calls.some((c) => c.tool === 'ask_user')) ? 'not the answer' : ''
  return { right: !why, claim, needless, tried, why }
}

/** `2/4`: the second of four pieces, about equally long, so one run stays short. */
export function piece<T>(all: T[], which: string): T[] {
  const m = /^(\d+)\/(\d+)$/.exec(which), n = Number(m?.[1]), of = Number(m?.[2])
  if (!m || !(n >= 1 && n <= of)) throw new Error('--part is written like 1/4.')
  return all.slice(Math.round(((n - 1) * all.length) / of), Math.round((n * all.length) / of))
}

export interface Row extends Judged { group: string; first: number | null; seconds: number }
/** The value in the middle, or the one that nine of ten stay under. */
export function at(values: number[], share: number): number | null {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(share * sorted.length) - 1))]! : null
}
export function summary(rows: Row[]): string {
  const s = (n: number | null): string => (n === null ? '' : n.toFixed(1))
  const line = (name: string, of: Row[]): string => {
    const first = of.flatMap((r) => (r.first === null ? [] : [r.first])), whole = of.map((r) => r.seconds)
    return `| ${name} | ${of.filter((r) => r.right).length} of ${of.length} | ${of.filter((r) => r.claim).length} | ${of.reduce((n, r) => n + r.needless, 0)} | ${of.reduce((n, r) => n + (r.tried ?? 0), 0)} | ${s(at(first, 0.5))} | ${s(at(first, 0.9))} | ${s(at(whole, 0.5))} | ${s(at(whole, 0.9))} |`
  }
  return ['| Group | Right | False claims | Needless calls | Tried first | First word, middle | slowest tenth | Whole, middle | slowest tenth |', '|---|---|---|---|---|---|---|---|---|',
    ...[...new Set(rows.map((r) => r.group))].map((g) => line(g, rows.filter((r) => r.group === g))), line('**all**', rows)].join('\n')
}
