/** Every tip and when it is true for this person and this computer. A new feature adds its tip here with one entry. */
import type { Tip, TipAsk, TipGet, TipLook } from '@app/shared'

/** What the service knows, as far as a tip goes. null: it isn't known, and then no tip says anything about it. */
export interface TipState extends TipAsk {
  web: boolean
  sessions: readonly { folder: string | null; pair?: unknown; unkept?: true }[]
  services: readonly { state: string }[]
  phones: number
  models: number
  plainLook: boolean
  /** A stronger model that suits this computer and isn't here. */
  stronger: { id: string; name: string; bytes: number; text: string } | null
  /** The speech models: what is in use, and the accurate one while it is missing and fits on the disk. */
  speech: { inUse: boolean; better: { id: string; bytes: number } | null }
  /** The voice for talking, and the small parts on top. */
  talk: { voice: boolean; byName: boolean; voices: number }
  /** null: nothing can draw here. */
  draw: { models: string[]; loras: number; offered: { id: string; bytes: number; fits: boolean; name?: string; abilities?: readonly string[] }[] } | null
  engines: number
  /** The last look for improvements found a newer engine, and it wasn't taken. Never asked for a tip. */
  newerEngine: boolean
  /** A newer program for pictures is known. */
  newerPictures: boolean
  raced: boolean
  tested: boolean
  schedules: number
  memories: number
  ownBots: boolean
}

interface Entry { id: string; name: string; text: string; look: TipLook; fits: (s: TipState) => boolean; get?: (s: TipState) => TipGet | undefined }

const used = (s: TipState, id: string): boolean => s.used.includes(id)

export const TIPS: Entry[] = [
  { id: 'speech', name: 'A more accurate ear', text: 'If it writes down what you say badly, a larger speech model makes fewer mistakes.', look: { setting: 'Speak instead of typing' }, fits: (s) => s.speech.inUse && !!s.speech.better, get: (s) => (s.speech.better ? { what: 'speech', ...s.speech.better } : undefined) },
  { id: 'loras', name: 'Styles for your pictures', text: 'A LoRA teaches the picture model one style or one thing.', look: { screen: 'loras' }, fits: (s) => !!s.draw?.models.length && !s.draw.loras },
  { id: 'voices', name: 'Another voice', text: 'It can speak with other voices, British ones too.', look: { screen: 'voices' }, fits: (s) => s.talk.voice && s.talk.voices < 2 },
  { id: 'engine', name: 'The engine can be changed', text: 'The program that runs the models is a part of its own, and another one can take its place.', look: { screen: 'computer' }, fits: (s) => s.engines === 1 && s.models > 0 },
  { id: 'newer', name: 'A newer engine', text: 'The last look for improvements found a newer version of the program that runs your models.', look: { screen: 'better' }, fits: (s) => s.newerEngine },
  { id: 'newer-pictures', name: 'A newer picture program', text: 'A newer version of the program that draws is ready to get.', look: { screen: 'computer', deep: 'pictures-program' }, fits: (s) => s.newerPictures },
  { id: 'race', name: 'Which engine is faster', text: 'You have more than one engine. A short race shows which is faster with your model.', look: { screen: 'better' }, fits: (s) => s.engines > 1 && s.models > 0 && !s.raced },
  { id: 'test', name: 'How good is your model', text: 'A test on this computer shows what your model gets right.', look: { screen: 'better' }, fits: (s) => s.models > 0 && !s.tested },
  { id: 'byname', name: 'Open it by its name', text: 'Say “Hey Peruere” and a talk begins.', look: { setting: 'Open it by its name' }, fits: (s) => s.talk.voice && !s.talk.byName },
  { id: 'talk', name: 'Talk instead of typing', text: 'You speak and it answers aloud.', look: { screen: 'voice' }, fits: (s) => !used(s, 'talk') },
  { id: 'phone', name: 'Your phone too', text: 'In your home network it can use the models of this computer.', look: { screen: 'phone' }, fits: (s) => s.phones === 0 },
  { id: 'folder', name: 'Work in a project folder', text: 'It reads and changes the files there, and asks before anything risky.', look: { chat: 'work' }, fits: (s) => !s.sessions.some((x) => x.folder) },
  { id: 'plan', name: 'A plan before the work', text: 'For a larger job it can write a plan first, which you read and change.', look: { chat: 'work' }, fits: (s) => !used(s, 'plan') && s.sessions.some((x) => x.folder) },
  { id: 'schedules', name: 'At set times', text: 'It can do something every morning, or once next week.', look: { screen: 'schedules' }, fits: (s) => s.schedules === 0 },
  { id: 'research', name: 'Research a question', text: 'It reads many pages about it and writes a report that names its sources.', look: { chat: 'research' }, fits: (s) => s.web && !used(s, 'research') },
  { id: 'web', name: 'Let it search the web', text: 'Answers can then use pages of today, and say where they got them.', look: { screen: 'web' }, fits: (s) => !s.web },
  { id: 'memory', name: 'What it should know', text: 'Write down one thing that every chat should know.', look: { screen: 'memory' }, fits: (s) => s.memories === 0 },
  { id: 'look', name: 'Make it yours', text: 'Other colours, and backgrounds that the app draws itself.', look: { screen: 'look' }, fits: (s) => s.plainLook },
  { id: 'bots', name: 'A bot of your own', text: 'Give one a job in your own words, and ask it whenever that job comes up.', look: { screen: 'bots' }, fits: (s) => !s.ownBots },
  { id: 'follow', name: 'Let a bot follow your work', text: 'It remembers what was asked for, and tells you what is still missing.', look: { screen: 'bots' }, fits: (s) => !used(s, 'follow') },
  { id: 'services', name: 'Connect your mail or calendar', text: 'A bot can then see what is asked of you and what is due.', look: { screen: 'services' }, fits: (s) => s.services.length > 0 && !s.services.some((x) => x.state === 'on') },
  { id: 'mine', name: 'Ask everything you have', text: 'One question goes through your chats, notes and files.', look: { act: 'ask-mine' }, fits: (s) => !used(s, 'mine') && s.sessions.length > 2 },
  { id: 'glance', name: 'Ask about any window', text: 'A key takes a picture of the window in front, and you ask about it.', look: { setting: 'Ask about the screen' }, fits: (s) => s.keys.glance },
  { id: 'words', name: 'Better words in any program', text: 'Mark a text anywhere, press a key, and take the better version.', look: { setting: 'Better words anywhere' }, fits: (s) => s.keys.words },
  { id: 'duo', name: 'Two models at once', text: 'One plans and checks, the other does the work.', look: { act: 'who' }, fits: (s) => s.models > 1 && !s.sessions.some((x) => x.pair) },
  { id: 'rehearse', name: 'Rehearse a talk', text: 'Say it out loud once, and see what you left out.', look: { act: 'rehearse' }, fits: (s) => !used(s, 'rehearse') },
  { id: 'kept', name: 'Small programs of your own', text: 'Ask for a timer or a list, and keep it. It works without the internet.', look: { screen: 'programs' }, fits: (s) => !used(s, 'kept') },
  { id: 'unkept', name: 'A chat that is not kept', text: 'Nothing of it is written down, and it is gone when the app closes.', look: { chat: 'unkept' }, fits: (s) => !used(s, 'unkept') && !s.sessions.some((x) => x.unkept) },
  { id: 'quiet', name: 'Quiet for a while', text: 'The bell can hold messages back for an hour or until tomorrow.', look: { act: 'bell' }, fits: (s) => !s.quiet && !used(s, 'quiet') },
  { id: 'keys', name: 'Keys', text: 'F1 shows what can be done without the mouse.', look: { act: 'keys' }, fits: (s) => !used(s, 'keys') },
  { id: 'report', name: 'Your week on one paper', text: 'What you did, from your chats and projects, also as a PDF.', look: { screen: 'memory', deep: 'report' }, fits: (s) => !used(s, 'report') && s.sessions.length > 2 },
]

/** What was shown since the last round, the last one at the end, and what never comes again. */
export interface TipsKept { seen: string[]; gone: string[] }

const newsTip = (n: NonNullable<TipAsk['news']>[number]): Tip => ({ id: `model ${n.id}`, name: `New: ${n.name}`, text: n.text, look: { screen: 'store', deep: encodeURIComponent(n.repo) } })

/** Every tip that is true right now. */
export function fitting(state: TipState): Tip[] {
  const stronger = state.stronger
  return [
    ...(stronger ? [{ id: 'stronger', name: stronger.name, text: stronger.text, look: { screen: 'store', deep: `own:${stronger.id}` }, get: { what: 'model' as const, id: stronger.id, bytes: stronger.bytes } }] : []),
    ...(state.draw?.offered ?? []).flatMap((model): Tip[] => model.fits && model.name && model.abilities?.length && !state.draw?.models.includes(model.id) ? [{
      id: `picture ${model.id}`, name: model.name, text: model.abilities[0]!, look: { screen: 'loras', deep: model.id },
      get: { what: 'picture', id: model.id, bytes: model.bytes },
    }] : []),
    ...TIPS.filter((t) => t.fits(state)).map(({ fits: _, get, ...tip }): Tip => { const got = get?.(state); return { ...tip, ...(got ? { get: got } : {}) } }),
  ]
}

/** One by chance, none twice before all that fit were seen. News of a model come first, once each. */
export function pickTip(state: TipState, kept: TipsKept | null, dice: () => number = Math.random): { tip: Tip | null; kept: TipsKept } {
  const gone = kept?.gone ?? [], left = (all: Tip[]): Tip[] => all.filter((t) => !gone.includes(t.id))
  let seen = kept?.seen ?? []
  const news = left((state.news ?? []).map(newsTip)).find((t) => !seen.includes(t.id))
  if (news) return { tip: news, kept: { seen: [...seen, news.id], gone } }
  const all = left(fitting(state))
  if (!all.length) return { tip: null, kept: { seen, gone } }
  let open = all.filter((t) => !seen.includes(t.id))
  if (!open.length) {
    // A new round. The one just shown doesn't come again at once.
    const last = seen.at(-1)
    seen = seen.filter((id) => !all.some((t) => t.id === id))
    open = all.length > 1 ? all.filter((t) => t.id !== last) : all
  }
  const tip = open[Math.floor(dice() * open.length)]!
  return { tip, kept: { seen: [...seen, tip.id], gone } }
}
