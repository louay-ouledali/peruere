/** Using the computer: pages in a browser of its own, and the programs of the user. */

export interface BrowserChoice { id: string; name: string }
export interface ControlStatus {
  /** The session that works with pages or programs right now. */
  sessionId: string | null
  /** paused: the user touched the mouse while the AI was using it. It waits until they say go on. */
  state: 'idle' | 'working' | 'paused'
  /** What it does right now, in a few words. */
  doing: string
  browser: {
    /** Browsers found on this computer that can be used. */
    found: BrowserChoice[]
    /** null when there is none. */
    chosen: string | null
    open: boolean
    /** It has pages, sign-ins or cookies from before. */
    used: boolean
    /** Its pages lie beside the chat, not in a window of their own. Missing in older versions. */
    beside?: boolean
  }
  /** Programs with windows. Today only on Windows. */
  programs: { works: boolean; why: string }
  /** Pressing Esc twice stops the AI from everywhere, not only in this window. */
  escape: boolean
}

export interface ControlApi {
  'control.status': { in: void; out: ControlStatus }
  /** Goes on after a pause. */
  'control.resume': { in: void; out: void }
  /** Opens the AI's own browser, so the user can sign in to a site there. */
  'control.browser.open': { in: void; out: ControlStatus }
  /** Leaves the place beside the chat and goes on in Chrome or another browser, at this address. */
  'control.browser.outside': { in: { url?: string }; out: ControlStatus }
  'control.browser.choose': { in: { id: string }; out: ControlStatus }
  /** Deletes everything the AI's browser remembers: sign-ins, cookies, history. */
  'control.browser.forget': { in: void; out: ControlStatus }
  /** A picture the AI looked at. */
  'pictures.get': { in: { id: string }; out: { type: string; data: string } }
}
export interface ControlPush { control: ControlStatus }

/** Names people know, for files whose name says little. */
const NAMES: Record<string, string> = { winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint', outlook: 'Outlook', olk: 'Outlook', onenote: 'OneNote', msteams: 'Teams', 'ms-teams': 'Teams', mspaint: 'Paint', calculatorapp: 'Calculator', vlc: 'VLC', soffice: 'LibreOffice', acrord32: 'Acrobat Reader', acrobat: 'Acrobat' }
export const programName = (program: string): string => { const n = program.replace(/\.exe$/i, ''); return NAMES[n.toLowerCase()] ?? `${n.charAt(0).toUpperCase()}${n.slice(1)}` }
