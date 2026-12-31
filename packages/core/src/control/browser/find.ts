import { accessSync, constants, existsSync } from 'node:fs'
import path from 'node:path'
import type { BrowserChoice } from '@app/shared'

/** Browsers built on Chromium, which all speak the same language for being controlled. The first one found is the usual choice. */
const KNOWN: { id: string; name: string; win: string; mac: string; linux: string[] }[] = [
  { id: 'chrome', name: 'Google Chrome', win: 'Google\\Chrome\\Application\\chrome.exe', mac: 'Google Chrome.app/Contents/MacOS/Google Chrome', linux: ['google-chrome', 'google-chrome-stable'] },
  { id: 'chromium', name: 'Chromium', win: 'Chromium\\Application\\chrome.exe', mac: 'Chromium.app/Contents/MacOS/Chromium', linux: ['chromium', 'chromium-browser'] },
  { id: 'brave', name: 'Brave', win: 'BraveSoftware\\Brave-Browser\\Application\\brave.exe', mac: 'Brave Browser.app/Contents/MacOS/Brave Browser', linux: ['brave-browser', 'brave'] },
  { id: 'edge', name: 'Microsoft Edge', win: 'Microsoft\\Edge\\Application\\msedge.exe', mac: 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge', linux: ['microsoft-edge', 'microsoft-edge-stable'] },
]
export interface FoundBrowser extends BrowserChoice { program: string }

export function findBrowsers(env: NodeJS.ProcessEnv = process.env, platform = process.platform): FoundBrowser[] {
  const usable = (p: string): boolean => { try { accessSync(p, platform === 'win32' ? constants.F_OK : constants.X_OK); return true } catch { return false } }
  return KNOWN.flatMap((b) => {
    const places = platform === 'win32' ? [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA].filter((p): p is string => !!p && existsSync(p)).map((p) => path.win32.join(p, b.win))
      : platform === 'darwin' ? ['/Applications', path.join(env.HOME ?? '/', 'Applications')].map((p) => path.join(p, b.mac))
        : (env.PATH ?? '').split(':').filter((p) => path.isAbsolute(p)).flatMap((p) => b.linux.map((n) => path.join(p, n)))
    const program = places.find(usable)
    return program ? [{ id: b.id, name: b.name, program }] : []
  })
}
