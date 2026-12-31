import { execFile } from 'node:child_process'

/** Runs a program that only reads, and gives back what it printed. null when it's missing, fails or takes too long. */
export function run(file: string, args: string[], timeoutMs = 8_000): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (error, out) => resolve(error ? null : out))
  })
}
