import { programName, type Bot } from '@app/shared'
import { closed } from '../control/programs/closed.ts'
import { tooHot } from '../sessions/quiet.ts'
import { isQuiet } from './bots.ts'
import { hidden } from './file.ts'

/** When a bot may look at what the user works on, and what may be kept of it. Nothing here reads the screen. Not sure always means: no. */

/** At most so often, and so long without mouse and keyboard nobody is there. */
export const LOOK_EVERY = 10 * 60_000, AWAY_MS = 120_000
const MOST_WORDS = 160

export interface Front { hwnd: string; program: string; title: string; /** It is the app itself. */ own: boolean }
/** null: Windows doesn't say. */
export interface Around { idleMs: number | null; plugged: boolean | null; saving: boolean | null; full: boolean | null; /** Something is being worked out, measured or tested. */ busy: boolean; /** The calendar has a meeting now. */ meeting: boolean; /** The temperature of the card, read as for all quiet work. */ heat: number | null; blind: boolean; /** The user wants to be left alone. */ quietTime: boolean }

export function botWhy(bot: Pick<Bot, 'on' | 'screen' | 'quiet'>, paused: boolean, now: Date): string | null {
  if (!bot.on || !bot.screen) return 'Looking is turned off.'
  if (paused) return 'Looking is paused.'
  if (isQuiet(bot.quiet, now)) return 'These are its quiet hours.'
  return null
}
export function aroundWhy(a: Around): string | null {
  if (a.idleMs === null || a.idleMs >= AWAY_MS) return 'Nobody is at the computer.'
  if (a.plugged !== true || a.saving !== false) return 'The computer runs on battery or saves power.'
  if (a.full !== false) return 'Something fills the whole screen.'
  if (tooHot(a)) return 'The graphics card is too warm.'
  if (a.quietTime) return 'It is quiet time.'
  if (a.busy) return 'The computer is busy with other work.'
  if (a.meeting) return 'A meeting is on.'
  return null
}

const PRIVATE = /InPrivate|Incognito|Inkognito|Private (Browsing|Window)|Privater Modus|Privates (Surfen|Fenster)|Privatfenster|Navigation privée|Navegación privada|incógnito|in incognito|Navigazione (in )?privata|Privénavigatie|\(Private\)/i
const SIGN_IN = /sign[ -]?in|log[ -]?in|\banmelden\b|anmeldung|\bconnexion\b|se connecter|password|passwort|kennwort|mot de passe|windows security|windows-sicherheit|sécurité windows/i
const SIGN_IN_PROGRAMS = new Set(['consent', 'credentialuibroker', 'credentialuihost', 'lockapp', 'logonui', 'smartscreen', 'useraccountbroker', 'useraccountcontrolsettings'])
const MEETING_PROGRAMS = new Set(['zoom', 'cpthost', 'teams', 'ms-teams', 'msteams', 'webex', 'webexmta', 'ciscocollabhost', 'atmgr', 'g2mcomm', 'gotomeeting', 'skype', 'lync'])
const MEETING_TITLES = /google meet|^meet [-–—] |zoom meeting|microsoft teams|jitsi meet|webex meeting/i
/** Not every browser says in its title that a window is private, and the words for it differ by language. So of a browser only that it was in front is noted, never a page and never a picture. */
const BROWSERS = new Set(['chrome', 'chromium', 'msedge', 'firefox', 'brave', 'opera', 'opera_gx', 'vivaldi', 'arc', 'zen', 'librewolf', 'waterfox', 'floorp', 'tor', 'duckduckgo', 'thorium', 'iexplore', 'browser', 'yandex', 'comet', 'helium', 'palemoon', 'seamonkey', 'mullvadbrowser', 'mullvad browser'])
export const VEILED = 'Pages in the browser'
export const veiled = (program: string): boolean => { const p = bare(program); return BROWSERS.has(p) || /browser/.test(p) }
const bare = (program: string): string => program.trim().toLowerCase().replace(/\.(exe|msc|cpl|lnk)$/, '')

/** `never`: the programs the user listed, by their file or by the name a person would say. */
export function frontWhy(front: Front | null, never: readonly string[] = []): string | null {
  if (!front || !front.title.trim() || front.program === 'unknown') return 'It is not clear what is in front.'
  if (front.own) return 'The app itself is in front.'
  const program = bare(front.program), reason = closed(front.program)
  if (PRIVATE.test(front.title)) return 'A private window is in front.'
  if (SIGN_IN_PROGRAMS.has(program) || /passwords|security windows/i.test(reason ?? '') || SIGN_IN.test(front.title)) return 'Something with passwords or a sign-in is in front.'
  if (never.some((n) => { const want = bare(n); return !!want && (want === program || want === programName(front.program).toLowerCase()) })) return 'This program is on your list.'
  if (MEETING_PROGRAMS.has(program) || MEETING_TITLES.test(front.title)) return 'A meeting program is in front.'
  return null
}

/** A title or a sentence as it may be kept: one line, without addresses, mail addresses, long numbers and keys. */
export function tidy(words: string): string {
  const plain = words.replace(/[\p{Cc}\p{Cf}\p{Co}]/gu, ' ').replace(/<\/?\|?[^<>\n]{0,60}\|?>|\[\/?INST\]/g, ' ')
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[a mail address]')
    .replace(/\b(?:[a-z][a-z0-9+.-]*:\/\/|www\.|mailto:)[^\s<>"')\]]+/gi, '[an address]')
    .replace(/\b[\w-]+(\.[\w-]+)*\.[a-z]{2,}\/[^\s<>"')\]]*/gi, '[an address]')
    .replace(/\b\d{1,3}(\.\d{1,3}){3}(:\d+)?\b/g, '[an address]')
  const out = hidden(plain)
    .replace(/\d(?:[ .-]?\d){5,}/g, '[a number]')
    .replace(/(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[A-Za-z0-9_-]{24,}/g, '[a key]')
    .replace(/\s+/g, ' ').trim()
  return out.length > MOST_WORDS ? `${out.slice(0, MOST_WORDS - 1).trimEnd()}…` : out
}
