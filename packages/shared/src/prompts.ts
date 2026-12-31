/** Words the user needs again and again, called up with "/". They only fill the message field: nothing is sent, and nothing in them counts as a yes. */
export interface Prompt {
  id: string
  name: string
  /** May hold blanks such as {{what is wrong}}. */
  text: string
  /** `app`: comes with the app. `changed`: one of those in the words of the user. `project`: a command the project brings. It can't be changed here. */
  from: 'app' | 'user' | 'changed' | 'project'
  /** Only offered in sessions for work. */
  work?: true
}
export const PROMPT_LIMITS = { name: 60, text: 20_000, most: 200 }
export interface PromptsApi {
  'prompts.list': { in: void; out: Prompt[] }
  /** Without `id` a new one. With the id of one of the app it takes its place, until it is removed. */
  'prompts.save': { in: { id?: string; name: string; text: string }; out: Prompt }
  'prompts.remove': { in: { id: string }; out: void }
  /** What the project of this session brings along for "/". */
  'project.prompts': { in: { sessionId: string }; out: Prompt[] }
}
export interface PromptsPush { prompts: Prompt[] }

const BLANK = /\{\{([^{}\n]{1,80})\}\}/g
/** The blanks in a text, in their order, with their places. */
export const blanksIn = (text: string): { at: number; end: number; name: string }[] => [...text.matchAll(BLANK)].map((m) => ({ at: m.index, end: m.index + m[0].length, name: m[1]!.trim() }))
/** The next one after this place, and from the start again when there is none. */
export const nextBlank = (text: string, after: number): { at: number; end: number } | null => { const all = blanksIn(text); return all.find((b) => b.at >= after) ?? all[0] ?? null }

/** The text with its blanks filled in. What stands in an answer is never looked at as a blank itself. */
export const fillBlanks = (text: string, fills: Record<string, string>): string => text.replace(BLANK, (all, name: string) => { const f = Object.hasOwn(fills, name.trim()) ? fills[name.trim()]!.trim() : ''; return f || all })
/** The names of the blanks that have no answer yet, each once. */
export const openBlanks = (text: string, fills: Record<string, string>): string[] => [...new Set(blanksIn(text).map((b) => b.name))].filter((n) => !(Object.hasOwn(fills, n) && fills[n]!.trim()))

/** What comes with the app. The words are for the model, the name is what the user sees. */
export const READY: Prompt[] = [
  { id: 'app-repair', name: 'Repair a fault', from: 'app', work: true, text: `This is wrong: {{what happens, and what should happen}}

Work in this order:
1. Find the place and the cause by looking at the code. Say in one sentence what the cause is.
2. Before you change anything, write a small test that shows the fault, beside the other tests of this project and in their style. Run it. It has to fail, and for this reason. If this project has no tests, write a few lines that show the fault, run them, and take them away at the end.
3. Repair the cause with the smallest change that does it. Leave the new test as it is.
4. Run the new test, then all tests. If something else fails now, repair that too.
At the end say what the cause was, what you changed, and which tests ran.` },
  { id: 'app-explain', name: 'Explain this project', from: 'app', work: true, text: 'Explain this project to me: what it is for, how it is built, where it begins, and how its parts work together. Look at the files first. Name the files that matter most, and say how I start it and how I test it. Change nothing.' },
  { id: 'app-tests', name: 'Write tests', from: 'app', work: true, text: 'Write tests for {{a file or a part}}, beside the other tests and in their style. Test what could really go wrong: the edges, empty and wrong input, and what the code promises. Run them. If one shows a real fault, don\'t bend the test: tell me about it.' },
  { id: 'app-simpler', name: 'Make it simpler', from: 'app', work: true, text: 'Make {{a file or a part}} simpler without changing what it does. Take out what is there twice, what nobody uses, and what is more than the job needs. Run the tests before and after. Say what became simpler.' },
  { id: 'app-short', name: 'Sum it up', from: 'app', text: 'Sum this up in a few sentences, and then name what I have to decide or do:\n\n{{the text}}' },
  { id: 'app-mail', name: 'Answer a mail', from: 'app', text: 'Write an answer to this mail. I want to say: {{what you want to say}}\nKeep it short and friendly, in the language of the mail.\n\n{{the mail}}' },
  { id: 'app-correct', name: 'Correct my text', from: 'app', text: 'Correct the mistakes in this text and leave my way of writing as it is. Give me the text, and under it the changes that matter:\n\n{{the text}}' },
  { id: 'app-translate', name: 'Translate', from: 'app', text: 'Translate this into {{the language}}. It should sound as if it had been written in that language:\n\n{{the text}}' },
]
