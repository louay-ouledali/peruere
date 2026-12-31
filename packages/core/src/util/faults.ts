import { execFile } from 'node:child_process'
import { join } from 'node:path'

/** Drivers of graphics cards, faults of the hardware, and blue screens. */
const WHO = ['nvlddmkm', 'amdkmdag', 'amdwddmg', 'igfxnd', 'igfxn', 'Display', 'Microsoft-Windows-WHEA-Logger', 'Microsoft-Windows-WER-SystemErrorReporting', 'BugCheck']
/** What "Display" also writes down without anything being wrong. */
const HARMLESS = new Set(['Display 4107', 'Display 4123'])

/** `known: false` when the list can't be read. */
export interface Faults { known: boolean; at: string | null }
/** The newest fault in what Windows gave back. */
export function faultIn(xml: string): string | null {
  for (const e of xml.match(/<Event .*?<\/Event>/gs) ?? []) {
    const who = /Provider Name=['"]([^'"]+)/.exec(e)?.[1] ?? '', id = /<EventID[^>]*>(\d+)/.exec(e)?.[1] ?? '', at = /SystemTime=['"]([^'"]+)/.exec(e)?.[1]
    if (at && !HARMLESS.has(`${who} ${id}`)) return at
  }
  return null
}
/** Whether Windows noted a fault of the graphics card or the hardware since then. It only reads the list that Windows keeps anyway. */
export function faultsSince(from: number): Promise<Faults> {
  if (process.platform !== 'win32') return Promise.resolve({ known: false, at: null })
  const query = `*[System[Provider[${WHO.map((n) => `@Name='${n}'`).join(' or ')}] and (Level=1 or Level=2 or Level=3) and TimeCreated[@SystemTime>='${new Date(from).toISOString()}']]]`
  return new Promise((done) => {
    execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'wevtutil.exe'), ['qe', 'System', `/q:${query}`, '/rd:true', '/c:50', '/f:xml'], { windowsHide: true, timeout: 5_000, maxBuffer: 4e6 }, (error, out) => done(error ? { known: false, at: null } : { known: true, at: faultIn(out) }))
  })
}
