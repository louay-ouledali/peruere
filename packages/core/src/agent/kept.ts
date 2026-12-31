import { statSync } from 'node:fs'
import path from 'node:path'
import type { Place } from './place.ts'

/** Where it really is, when a command may start there. Never outside the folder of the session, whatever links say. */
function usable(place: Place, folder: string): string | null {
  try { const s = place.look(folder); return s.inside && !s.app && statSync(s.full).isDirectory() ? s.full : null } catch { return null }
}
const shown = (place: Place, full: string): string => path.relative(place.root, full).replaceAll('\\', '/') || '.'

/**
 * The folder in which the next command of a chat starts. It is the only thing that lasts from one command to the next: each one gets a fresh shell, so no alias, variable or PATH does.
 * What a command says about its folder is only a wish. It is looked at here like every other path, and once more before the next command.
 */
export class Kept {
  #at: string | null = null
  /** From the log, after the app was closed. Not looked at yet. */
  #last: string | null
  /** The project it belongs to. In another one it means nothing. */
  #root: string | null = null
  /** `noted`: it goes into the log, so that it is still known after the app was closed. */
  readonly noted: boolean
  constructor(last: string | null = null, noted = true) { this.#last = last; this.noted = noted }

  /** Where the next command starts. Throws once when that folder is gone, because what was meant for it must not run somewhere else. */
  now(place: Place): string {
    if (this.#root !== null && this.#root !== place.root) this.#at = null
    this.#root = place.root
    if (this.#last !== null) { this.#at = path.resolve(place.root, this.#last); this.#last = null }
    const at = this.#at
    if (at === null) return place.root
    if (usable(place, at) === at) return at
    this.#at = null
    throw new Error(`The folder ${shown(place, at)} of your last command is no longer there or leads somewhere else now, so this was not run. The next command starts in the top folder of the project.`)
  }
  /** A command ended. `said`: the folder it was in then, null when it didn't say. Gives back where the next one starts, and a sentence for the model when that isn't clear by itself. */
  ended(place: Place, from: string, said: string | null, command: string): { folder: string; note: string } {
    const to = said === null ? null : usable(place, said), ran = from === place.root ? '' : `This ran in ${shown(place, from)}. `
    this.#root = place.root; this.#last = null
    this.#at = said === null ? from : to ?? place.root
    const folder = shown(place, this.#at), next = `The next command starts in ${folder === '.' ? 'the top folder' : folder}.`
    if (said !== null && to === null) return { folder, note: `\n[${ran}It ended outside the project or in a folder that is gone. The next command starts in the top folder.]` }
    if (this.#at !== from || (said === null && /\b(cd|chdir|pushd|popd|sl|set-location|push-location|pop-location)\b/i.test(command))) return { folder, note: `\n[${ran}${next}]` }
    return { folder, note: ran && `\n[${ran.trim()}]` }
  }
}
