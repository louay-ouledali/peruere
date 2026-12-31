import { existsSync, lstatSync } from 'node:fs'
import path from 'node:path'

export interface Shell { program: string; args: string[]; name: string }

const there = (file: string): boolean => { try { return !lstatSync(file).isDirectory() } catch { return false } }

/** The shell the user normally works with. */
export function normalShell(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, exists: (file: string) => boolean = there): Shell {
  if (platform === 'win32') {
    // Somebody who installed the newer PowerShell wants that one. The older one is part of every Windows.
    const folders = [path.win32.join(value(env, 'ProgramFiles') ?? 'C:\\Program Files', 'PowerShell', '7'), ...(value(env, 'Path') ?? '').split(';').map((f) => f.trim().replace(/^"|"$/g, '')).filter((f) => path.win32.isAbsolute(f))]
    const newer = folders.map((f) => path.win32.join(f, 'pwsh.exe')).find(exists)
    return { program: newer ?? path.win32.join(value(env, 'SystemRoot') ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), args: ['-NoLogo'], name: 'PowerShell' }
  }
  const own = env.SHELL
  const program = own && path.posix.isAbsolute(own) && exists(own) ? own : [platform === 'darwin' ? '/bin/zsh' : '/bin/bash', '/bin/bash'].find(exists) ?? '/bin/sh'
  // A program started from the Dock gets no search path of the user. A login shell reads it, as the Mac's own terminal does.
  return { program, args: platform === 'darwin' ? ['-l'] : [], name: path.posix.basename(program) }
}

/** Windows doesn't tell capitals apart in these names, but a copied environment does. */
const value = (env: NodeJS.ProcessEnv, name: string): string | undefined => env[Object.keys(env).find((k) => k.toLowerCase() === name.toLowerCase()) ?? name]

/** The user's environment without the settings that are only meant for this app's own processes. */
export function shellEnv(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) if (v !== undefined && !/^(APP_(DATA_DIR|DEV|TEST_MODELS)|ELECTRON_.*|CHROME_.*|NODE_(OPTIONS|CHANNEL_.*|ENV)|LLAMA_API_KEY)$/i.test(k)) out[k] = v
  return { ...out, TERM: 'xterm-256color', COLORTERM: 'truecolor' }
}

export const isFolder = (folder: string): boolean => { try { return path.isAbsolute(folder) && existsSync(folder) && lstatSync(path.join(folder, '.')).isDirectory() } catch { return false } }
