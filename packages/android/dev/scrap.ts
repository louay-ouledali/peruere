/**
 * All that a walk leaves in the temporary folder goes into one folder of its own, which goes away when the run ends, also when it fails or is stopped.
 * Programs it starts inherit the place. A run that was killed hard can't tidy, so the next one does it for it.
 */
import { mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const MINE = /^app-walk-(\d+)-/
const runs = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM' } }
const away = (folder: string): void => { try { rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }) } catch { /* something still holds it: the next run takes it */ } }

const real = tmpdir()
for (const name of readdirSync(real)) { const pid = MINE.exec(name)?.[1]; if (pid && !runs(Number(pid))) away(join(real, name)) }
export const scrap = mkdtempSync(join(real, `app-walk-${process.pid}-`))
process.env['TEMP'] = process.env['TMP'] = process.env['TMPDIR'] = scrap
const holders: (() => void)[] = []
/** Something that keeps files in there, such as a browser: it is ended before they are taken away. */
export function endsFirst(end: () => void): void { holders.push(end) }
process.on('exit', () => { for (const end of holders) try { end() } catch { /* over already */ } away(scrap) })
// Without this a stop from the keyboard or another program would end it with no word to the line above.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP'] as const) process.on(signal, () => process.exit(1))
