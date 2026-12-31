import { execFile } from 'node:child_process'
import path from 'node:path'

/** The names of the files of the programs out of what `tasklist /fo csv /nh` prints, or `ps -A -o comm=`. */
export const namesIn = (printed: string, windows: boolean): string[] => printed.split(/\r?\n/).flatMap((l) => { const n = windows ? /^"([^"]+)"/.exec(l)?.[1] : path.basename(l.trim()); return n ? [n] : [] })

/** What runs on this computer. Only read. */
export function running(): Promise<string[]> {
  const windows = process.platform === 'win32'
  return new Promise((ok, no) => execFile(windows ? 'tasklist' : 'ps', windows ? ['/fo', 'csv', '/nh'] : ['-A', '-o', 'comm='], { windowsHide: true, timeout: 15_000, maxBuffer: 8 * 2 ** 20 }, (e, out) => (e ? no(e) : ok(namesIn(out, windows)))))
}
