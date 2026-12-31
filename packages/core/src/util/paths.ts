import { homedir } from 'node:os'
import { join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { BRAND } from '@app/shared'

/** Where the app keeps its log, settings and models. APP_DATA_DIR wins, so tests and development never touch the real folder. */
export function dataFolder(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (env.APP_DATA_DIR) return env.APP_DATA_DIR
  if (platform === 'win32') return join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), BRAND.dataFolder)
  if (platform === 'darwin') return join(homedir(), 'Library', 'Application Support', BRAND.dataFolder)
  return join(env.XDG_DATA_HOME ?? join(homedir(), '.local', 'share'), BRAND.dataFolder)
}

export function ensure(folder: string): string {
  mkdirSync(folder, { recursive: true })
  return folder
}
