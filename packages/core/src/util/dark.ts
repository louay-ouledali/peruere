import { execFile } from 'node:child_process'
import { join } from 'node:path'

const LAST = "*[System[Provider[@Name='Microsoft-Windows-Kernel-Power'] and (EventID=506 or EventID=507)]]"

/** What the last entry says: 506 is the screen going off with Modern Standby, 507 is it coming back. */
export function wasDark(xml: string, from: number): boolean {
  const id = /<EventID[^>]*>(\d+)</.exec(xml)?.[1], at = Date.parse(/SystemTime=['"]([^'"]+)/.exec(xml)?.[1] ?? '')
  // Off now, or it came back while the answer was being written.
  return id === '506' || (id === '507' && at >= from)
}
/**
 * Whether the screen was off at some time since then. Laptops with Modern Standby slow the card down to a tenth in that time, so whatever is measured meanwhile
 * says nothing. Only read from the list Windows keeps, about 40 ms. Where there is no such list, the answer is no.
 */
export function darkSince(from: number): Promise<boolean> {
  if (process.platform !== 'win32') return Promise.resolve(false)
  return new Promise((done) => {
    execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wevtutil.exe'), ['qe', 'System', `/q:${LAST}`, '/rd:true', '/c:1', '/f:xml'], { windowsHide: true, timeout: 2_000 }, (error, out) => done(!error && wasDark(out, from)))
  })
}
