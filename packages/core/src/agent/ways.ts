import type { Missing } from '@app/shared'
import { gaveUp } from './first.ts'

/** What could still be used for a request. */
export interface Ways { /** Programs that fit it and are here. */ here: string[]; /** Known ones that fit it and could be installed. */ installable: string[]; /** Services that fit it and are not connected. */ services: { id: 'web' | 'github'; name: string }[]; /** It may look at pages in a browser of its own. */ browser: boolean; /** The request is about files, and the user chose no folder. */ folder: boolean; /** It can only do more after start_work. */ starts: boolean }

const FROM = 'This note comes from the app, and the user doesn\'t see it or your last words.', MOST = 2
/**
 * It tried, a tool failed, and it wants to say that it can't. It hears once more which ways are left for this request.
 * `failed`: tools that failed in this answer. `denied`: the user said no to a step, and then nobody looks for a way around it.
 */
export function otherWays(answer: string, o: { ways: Ways; failed: string[]; denied: boolean; sent: number; since: number | null }): string | null {
  if (o.denied || !o.failed.length || o.sent >= MOST || o.since === 0 || gaveUp(answer) !== 'cannot') return null
  const { here, installable, services, browser, starts } = o.ways
  const left = [here.length && `programs that are here: ${here.join(', ')}`, installable.length && `programs you can offer to install: ${installable.join(', ')}`, starts && 'start_work, for files, programs and commands', browser && 'your own browser', services.length && `services the user can connect: ${services.map((s) => s.name).join(', ')}`].filter((x) => typeof x === 'string')
  if (!left.length) return null
  return `(${FROM} ${[...new Set(o.failed)].slice(0, 4).join(', ')} failed, and you said that you can't do it. These ways are left: ${left.join('; ')}. Take the first one that can do it. If none can, say in one sentence what is missing. If you said no because it would hurt somebody, stay with that.)`
}
/** What a button under the last words offers, when the model gave up although something would help. Chosen by the app, not by the model. */
export function missingFor(answer: string, ways: Ways, denied: boolean): Missing | null {
  if (denied || gaveUp(answer) !== 'cannot') return null
  if (ways.folder) return { kind: 'folder' }
  if (ways.services[0]) return { kind: 'connect', ...ways.services[0] }
  if (ways.installable[0]) return { kind: 'install', name: ways.installable[0] }
  return ways.browser ? { kind: 'browser' } : null
}
/** Whether a request is about files or folders of the user. */
export const aboutFiles = (text: string): boolean => /\b(my|this|the|all|these|meine[mnrs]?|diese[mnrs]?|mes|mon|ces|le|les) (?:\S+ ){0,2}(files?|folders?|documents?|photos|pictures|downloads|desktop|project|repo|dateien|datei|ordner|fotos|projekt|fichiers?|dossiers?|projet)\b/i.test(text.slice(0, 4_000))
export const aboutPages = (text: string): boolean => /https?:\/\/|\bwww\.|\b(web ?site|web ?page|webseite|internetseite|site web|online form|browser)\b/i.test(text.slice(0, 4_000))
