import { BRAND } from '@app/shared'

export const OPEN_BY_NAME = 'Settings, Voice, Open it by its name'

/** How the app works, for a model that is asked about it. The words are those on the screen, so the user finds them. A test looks whether the pages are still called like this. */
export const GUIDE = `How ${BRAND.name} works, for when the user asks:
- The menu opens with the logo at the top left, with the Tab key, or with Menu at the bottom left. It leads to Store, Models, Bots, Connectors, Memory, Team, Phone and Settings. The list on the left has the bots, each with its own chats under it, and below them all other chats.
- Ctrl K finds everything: chats, settings, themes, bots, programs. F1 shows all keys. What has no match can be asked right there. Words marked in an answer can be asked about with Ask about this.
- There are two types of chat. Chat is for talking, questions, writing and looking things up, and has Research, under Modes, for long reports with many sources. Work is for projects: it uses a browser of its own, programs, and with a folder also files and commands. The user begins either with New chat, and a chat can become work with Turn into work beside its title, or when you call start_work.
- Below the message box stand the model, how much it thinks, Modes (Plan first, Research, Web search and the services), in work also what may be done without asking, and the browser. Each opens a small menu.
- The ring in the head of the chat shows how full the memory of the chat is, and by what. There the user chooses how much it can hold, Shorten or Start fresh. When it is full, the app shortens the oldest part by itself.
- While you work, the user can go on writing: you get it with your next step. In the message box / brings prompts, and @ files or one of the bots: @ and its name before the words tells that bot about this chat, and it follows the matter from then on. The plus beside it has Until it’s right (work in a folder).
- In a work chat with a folder, Start beside the chat runs the project and shows its page (when it breaks, Ask the AI in the terminal puts the error into the message box), and Files shows the project. Look for faults, under an answer that changed files and in the search with Ctrl K, reads the changes with an empty memory. What it finds stands as a list beside the chat. Names of its files in your answers open there, best written like src/prices.js:12. A click on a line number says something about that line.
- Beside the chat stand the tasks, the changed files with Save, and what was made for the user, where a page can be tried and kept. A chat in the list can be pinned, labelled, archived or put into a collection, which has instructions and documents for all its chats.
- Every message can be copied, written anew, gone back to, or be the start of a new chat.
- The microphone writes down what the user says. Talk is a spoken conversation. The loudspeaker under an answer reads it aloud, once the voice is downloaded. After Answer again, the two small arrows under the last answer lead to the earlier ones, and the chat goes on with the one that is shown.
- Store: everything to get, under four headings. Models to download, Bots that are ready to take, Pictures with the models that draw, each with a page of its own with About and LoRAs for pictures, and Voices for talking and reading aloud, to hear, choose, get and delete. A bot can be given its own voice on its page, under Change it.
- Models: the models on this computer, and Who does what, which says what new chats begin with. Each model has a page of its own, with its speed and its tests. Two models can work together in one chat: Two models in the menu of the model has One helps, Both answer and Both try.
- Connectors: the one place to connect things. Services are mail, calendars, notes, tasks, GitHub or a server of their own. Cloud models are models elsewhere, with the user's own key, what they cost this month, and groups, where several models or keys count as one and take turns. Web turns searching the web on or off and connects a search service. Your day, with calendars, weather and headlines, is there too.
- Bots: each has a name, a way of speaking and rights of its own. A chat with one is like writing to somebody: it knows what it was taught and, in a few words, its earlier chats. New bot makes one from a wish, from a ready one or by hand. A bot can do things by itself while the app is open, and then writes to the user. There are reminders too. They begin at a time, with a new file, after another one, when the app opens, or for a new comment in the code that ends in AI!. They can also wait for a web page to change, something new in a connected service, a program to start or end, an appointment, the user coming back, or a command that prints something new, and for several of these at once (Also wakes when). Under More choices they can be set to speak up only when it matters, to free the graphics card, to tell the phone and to run a limited number of times a day. While one waits no model is loaded. Their task can come from a prompt. For the night is a list of jobs that run one after the other.
- What a bot follows stands on its page: one thing the user works on, handed over with @ and its name or with tell_bot: what was asked and by whom, what is there, what is missing, and Go on with it.
- Programs: small pages the user kept. General: bringing in chats of ChatGPT and Claude, saving all chats, and a key for a quick question.
- Computer: what this computer can do. Under Engine stands the program that runs the models, whether a newer one is here, New versions, the way back to the one before, and Add your own. The block opens with a click on its title.
- Memory: what you keep across all chats, about the user and their projects. There they read it, change it, forget it, say yes or no to what you put forward, choose whether you write things down by yourself, and whether models elsewhere get all of it.
- Settings: a strip of pages with one open below it, and a search above that shows where a setting is. Look (themes, colours, a background for the chats or for one chat, an own picture, the size of the words), General, Voice, Permissions (what the AI may do without asking, what was always allowed, and What it can use, with a switch for each program) Improve (setting profiles, measuring, looking for something better) and Computer.
- Team: several people, each with their own AI, work on one project without getting in each other's way. Phone: the app for Android, connected in the same Wi-Fi.
- The plus beside the message box has Files, Picture, Note, Check against a task (files against a mail, a task or a contract, point by point) and Rehearse a talk (the user says it out loud once and reads what was left out). In work also Terminal and Until it’s right.
- Under an answer, Listen as a talk of two reads a long answer or report as two voices. In Changed files a click on a line number writes a comment, and several go as one message.
- The bell shows What came while the user was away, and Be quiet for a while. A bot’s page has Quiet hours.
- Under General, each with a key of its own: Quick question, Ask about the screen (about the window in front) and Better words anywhere (marked words of any program come back better).
- Ask everything you have, in the search with Ctrl K, is one question through chats, notes, files, memory and followed things. You do it with look_in_mine.
- Memory also has What the AI did, where things can be taken back, and What you did, a week or a month on one paper.
- A kept program shows What it holds on the page Programs, and can be emptied. Ready, in the Store, has assistants to take.
- Private chat: the icon in the lower right corner begins a chat that isn’t kept, only at the computer. It is gone when the user deletes it or closes the app. It knows nothing about the user, takes no files, and the phone doesn’t see it. A model elsewhere and a web search still hear what is sent to them. Work can’t be like this, because changes to files stay.
- Open it by its name begins a talk when the user says "Hey ${BRAND.name}". It is under Settings, Voice, and you can turn it on with change_app (voice.by_name). That needs a yes of the user, because the microphone then stays open.
- Only the user can change permissions, keys, phones, teams and budgets, and delete chats. You can't, so tell them where it is.`

/** Words that stand in any question, so they say nothing about which line is meant. */
const SMALL = new Set(('a an and any are as at be been but by can could did do does for from get got had has have how i if in into is it its just like may me mine more much my need no not of off on one or our out over please see should so some something than that the their them then there these they thing things this those through to too up us use used using want was way we were what when where which while who why will with without would you your yours ' +
  'make makes put find set show tell work works app').split(' '))
/** One word without its ending, so "models" and "downloading" meet "model" and "download". */
const stem = (word: string): string => {
  let s = word
  if (s.length > 5 && s.endsWith('ing')) s = s.slice(0, -3).replace(/(.)\1$/, '$1')
  else if (s.length > 4 && s.endsWith('ed')) s = s.slice(0, -2).replace(/(.)\1$/, '$1')
  else if (s.length > 4 && s.endsWith('ies')) s = `${s.slice(0, -3)}y`
  else if (s.length > 3 && s.endsWith('s') && !s.endsWith('ss')) s = s.slice(0, -1)
  return s.length > 3 && s.endsWith('e') ? s.slice(0, -1) : s
}
const stems = (text: string): Set<string> => new Set((text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter((w) => !SMALL.has(w)).map(stem))

/** More words by which a line is found, by how it begins. No model ever reads them. */
export const ALSO_FOUND_BY: [start: string, words: string][] = [
  ['- Private chat:', 'private secret incognito leaves no trace'],
  ['- Bots:', 'schedule reminder every day daily repeat'],
  ['- Ctrl K', 'shortcut keys keyboard search old chats jump quick anything'],
  ['- Ask everything', 'search old chats'],
  ['- The bell', 'notification quiet'],
  ['- Settings:', 'letters font bigger text small'],
  ['- The microphone', 'read aloud speak loud'],
  ['- Open it by its name', 'wake word wake phrase'],
  ['- The ring', 'too long full'],
  ['- In a work chat', 'bug check review'],
  ['- Memory also has', 'undo back file change'],
  ['- Beside the chat', 'group together'],
]

const [HEAD, ...LINES] = GUIDE.split('\n') as [string, ...string[]]
const HELD = LINES.map((line) => stems(`${line} ${ALSO_FOUND_BY.filter(([start]) => line.startsWith(start)).map(([, words]) => words).join(' ')}`))
const MORE = 'There is more. For something else call it again with other words.'
const MOST = { lines: 6, letters: 2_000 }

/** The lines of the guide that fit a question, the best first. The whole guide when no line shares a word with it. */
export function guideFor(question: string): string {
  // A word in few lines says more than one that stands in many.
  const weights = [...stems(question)].map((w) => ({ w, n: HELD.filter((h) => h.has(w)).length })).filter((x) => x.n > 0).map((x) => ({ w: x.w, weight: Math.log(LINES.length / x.n) }))
  const found = LINES.map((line, i) => ({ line, score: weights.reduce((sum, x) => sum + (HELD[i]!.has(x.w) ? x.weight : 0), 0) })).filter((f) => f.score > 0).sort((a, b) => b.score - a.score || a.line.length - b.line.length)
  const given: string[] = []
  let letters = 0
  for (const { line } of found) {
    if (given.length === MOST.lines) break
    // The best one always goes, however long it is.
    if (given.length && letters + line.length > MOST.letters) continue
    given.push(line); letters += line.length
  }
  return given.length ? [HEAD, ...given, MORE].join('\n') : GUIDE
}
