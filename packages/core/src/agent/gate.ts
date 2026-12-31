import { existsSync } from 'node:fs'
import path from 'node:path'
import type { PermissionLevel, Planning } from '@app/shared'
import { judge, type Verdict } from './command.ts'
import type { ShellKind } from './lines.ts'
import type { Place } from './place.ts'

type Ruling = 'go' | 'ask' | 'refuse'
export interface Wish { tool: string; path?: string; command?: string; /** The folder in which the command starts. Settled once for a call, and everything that judges it takes it from here. */ from?: string }

/** What a tool call would touch, and how risky that is. */
export function weigh(wish: Wish, place: Place, shell: ShellKind): Verdict {
  if (wish.command !== undefined) return judge(wish.command, shell, place, wish.from)
  if (wish.path === undefined) return { risk: 'read', runs: false, why: null, keys: [] }
  const changes = wish.tool === 'edit_file' || wish.tool === 'write_file'
  const s = place.look(wish.path)
  const ask = (why: string): Verdict => ({ risk: 'risky', runs: false, why, keys: null })
  if (s.app) return ask('This is the data of the app itself.')
  if (!s.inside) return ask(changes ? 'This file is outside the folder of this chat.' : 'This is outside the folder of this chat.')
  if (s.secret) return ask('This file may hold passwords or keys.')
  if (s.git) return ask(changes ? 'Files in here decide what git runs.' : 'Files in here can hold the key to your online copy.')
  return { risk: changes ? 'change' : 'read', runs: false, why: null, keys: [] }
}

const sameName = (a: string, b: string): boolean => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b)
/** Whether this call names this file of the folder, whatever way it is written. */
export function isFile(wish: Wish, place: Place, file: string): boolean { if (wish.path === undefined) return false; const s = place.look(wish.path); return s.inside && sameName(s.full, place.look(file).full) }
/** Whether this call writes the one file that may be written in plan mode: the plan of this session, or while it has none a new Markdown file right in `plans`. */
export function writesPlan(wish: Wish, place: Place, planning: Planning): boolean {
  if (wish.path === undefined || (wish.tool !== 'write_file' && wish.tool !== 'edit_file')) return false
  const s = place.look(wish.path)
  if (!s.inside || s.app || s.secret || s.git) return false
  // Where it really leads counts, not the name.
  const at = path.relative(place.root, s.full).replaceAll('\\', '/')
  if (planning.path !== null) return sameName(at, planning.path)
  return wish.tool === 'write_file' && /^plans\/[^/]+\.md$/i.test(at) && !existsSync(s.full)
}

/** The one place that decides whether something happens, is asked, or is refused. In plan mode it is `read-only`, and `plan` is true for the plan itself. */
export function rule(level: PermissionLevel, v: Verdict, allowed: ReadonlySet<string>, plan = false): Ruling {
  if (v.risk === 'read' || (plan && v.risk === 'change')) return 'go'
  const allows = v.keys !== null && v.keys.length > 0 && v.keys.every((k) => allowed.has(k))
  if (level === 'read-only') return !v.looks ? 'refuse' : allows ? 'go' : 'ask'
  if (level === 'ask-always') return 'ask'
  if (v.risk === 'change') return 'go'
  if (level === 'free-in-folder' && v.runs) return 'go'
  return allows ? 'go' : 'ask'
}
