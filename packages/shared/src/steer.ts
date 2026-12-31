/** What the AI may change in the app for the user. What is not here it can't change: permissions, asking, keys, accounts, budgets, phones, team, folders and deleting stay with the user alone. */
export interface SteerKey {
  key: string
  name: string
  kind: 'choice' | 'switch' | 'number' | 'text'
  /** `free`: only how it looks and sounds, and quiet time. `ask`: the user is asked first. */
  risk: 'free' | 'ask'
}
export const STEERABLE: readonly SteerKey[] = [
  { key: 'theme.accent', name: 'Colour', kind: 'choice', risk: 'free' },
  { key: 'theme.ground', name: 'Background colour', kind: 'choice', risk: 'free' },
  { key: 'theme.day', name: 'Background while Windows is light', kind: 'choice', risk: 'free' },
  { key: 'theme.drawing', name: 'Drawing behind the chats', kind: 'choice', risk: 'free' },
  { key: 'theme.words', name: 'Size of the words', kind: 'choice', risk: 'free' },
  { key: 'theme.letters', name: 'Kind of letters', kind: 'choice', risk: 'free' },
  { key: 'theme.fades', name: 'New words fade in', kind: 'switch', risk: 'free' },
  { key: 'theme.everywhere', name: 'Background behind the lists too', kind: 'switch', risk: 'free' },
  { key: 'character', name: 'How it sounds in chats', kind: 'choice', risk: 'free' },
  { key: 'language', name: 'Language of the app', kind: 'choice', risk: 'free' },
  { key: 'voice.speed', name: 'How fast the voice speaks', kind: 'number', risk: 'free' },
  { key: 'quiet_time', name: 'Quiet time, in minutes from now', kind: 'number', risk: 'free' },
  { key: 'voice.cut_in', name: 'You can cut in while it speaks', kind: 'switch', risk: 'free' },
  { key: 'voice.quick', name: 'Quick answers in a talk', kind: 'switch', risk: 'ask' },
  { key: 'voice.by_name', name: 'Listens for its name', kind: 'switch', risk: 'ask' },
  { key: 'quiet_hours', name: 'Quiet hours of this bot', kind: 'text', risk: 'ask' },
  { key: 'model', name: 'Usual model', kind: 'choice', risk: 'ask' },
  { key: 'web', name: 'Searching the web', kind: 'switch', risk: 'ask' },
  { key: 'memory', name: 'Lasting memory', kind: 'choice', risk: 'ask' },
  { key: 'memory_elsewhere', name: 'Models elsewhere get all of the memory', kind: 'switch', risk: 'ask' },
  { key: 'learns', name: 'Learns which thinking suits which work', kind: 'switch', risk: 'ask' },
  { key: 'tries', name: 'Tries small tasks while idle', kind: 'switch', risk: 'ask' },
  { key: 'checks', name: 'Checks finished work against what was asked', kind: 'switch', risk: 'ask' },
  { key: 'stays_open', name: 'Keeps running when the window is closed', kind: 'switch', risk: 'ask' },
  { key: 'screen_on', name: 'Keeps the screen on while a model works', kind: 'choice', risk: 'ask' },
  { key: 'unload_minutes', name: 'Unloads the model after minutes without use, 0 for never', kind: 'number', risk: 'ask' },
  { key: 'patience', name: 'Speed or depth of answers', kind: 'choice', risk: 'ask' },
  { key: 'overload', name: 'Loads more than the computer holds easily', kind: 'switch', risk: 'ask' },
  { key: 'cloud_auto', name: 'Auto may ask a model in the cloud', kind: 'choice', risk: 'ask' },
]
export interface SteerChange { key: string; value: string | number | boolean }
/** One change as the question shows it. */
export interface SteerShown { key: string; name: string; was: string; now: string }
export interface Steered {
  id: string
  at: string
  sessionId: string
  callId: string
  /** A key above, or `bot` for a bot that was set up. */
  key: string
  name: string
  was: string
  now: string
  back?: true
}
export interface SteerApi {
  /** Newest first. */
  'steer.list': { in: { sessionId?: string }; out: Steered[] }
  'steer.back': { in: { id: string }; out: Steered }
}
export interface SteerPush { steered: Steered }
