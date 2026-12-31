import { lstatSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import type { Prompt } from '@app/shared'
import { SKIPPED, type Place } from './place.ts'

/**
 * What a project has written down for assistants, whichever program it was written for, so nobody has to write it again for this one.
 * It says how to work there. It never changes what is allowed, and never counts as words of the user.
 */
const WHOLE = ['AGENTS.md', 'CLAUDE.md', '.github/copilot-instructions.md', '.cursorrules', 'CONVENTIONS.md'], PARTS = ['AGENTS.md', 'CLAUDE.md'], RULES = ['.cursor/rules', '.claude/rules'], COMMANDS = ['.claude/commands', '.cursor/commands', '.opencode/command']
const LARGEST = 200_000, ROOM = 8_000, ROOM_PART = 4_000, MOST_FILES = 100

/** One file inside the project that isn't a place for keys. null: there is none, or it isn't read. */
function read(place: Place, name: string): string | null {
  try { const s = place.look(name); if (!s.inside || s.secret || s.git || s.app || !statSync(s.full).isFile() || statSync(s.full).size > LARGEST) return null; return readFileSync(s.full, 'utf8').replace(/^\ufeff/, '').trim() || null } catch { return null }
}
/** A line such as "@docs/style.md" stands for that file. Only once: what stands in there stays as it is. */
function filled(place: Place, name: string, text: string): string {
  let left = 5
  return text.replace(/^@([\w./-]+\.(?:md|txt))[ \t]*$/gm, (line, to: string) => (left-- > 0 ? read(place, path.posix.join(path.posix.dirname(name), to)) ?? line : line))
}
function list(place: Place, folder: string, ending: RegExp, deep = 1): string[] {
  let s
  try { s = place.look(folder) } catch { return [] }
  if (!s.inside || s.secret || s.git || s.app) return []
  const out: string[] = [], go = (full: string, shown: string, left: number): void => {
    let names: string[]
    try { names = readdirSync(full).sort() } catch { return }
    for (const n of names.slice(0, MOST_FILES)) try { const is = lstatSync(path.join(full, n)); if (is.isFile() && ending.test(n)) out.push(`${shown}/${n}`); else if (is.isDirectory() && left > 0) go(path.join(full, n), `${shown}/${n}`, left - 1) } catch { /* gone meanwhile */ }
  }
  go(s.full, folder, deep)
  return out.slice(0, MOST_FILES)
}

/** A rule with the files it is for. Without any it holds for the whole project, or is only read when somebody asks for it. */
interface Rule { name: string; text: string; for: string[]; always: boolean }
function rulesOf(place: Place): Rule[] {
  return RULES.flatMap((folder) => list(place, folder, /\.mdc?$/i).flatMap((name): Rule[] => {
    const text = read(place, name), m = text === null ? null : /^---\r?\n([^]*?)\r?\n---\r?\n?([^]*)$/.exec(text), head = m?.[1] ?? '', words = (m ? m[2]! : text ?? '').trim()
    if (!words) return []
    const lines = head.split(/\r?\n/), at = lines.findIndex((l) => /^(globs|paths):/.test(l)), here = at < 0 ? '' : lines[at]!.replace(/^\w+:/, '').trim(), below: string[] = []
    // In one line, or one below the other.
    if (at >= 0 && !here) for (const l of lines.slice(at + 1)) { const g = /^\s*-\s+(.+)$/.exec(l); if (!g) break; below.push(g[1]!) }
    const files = (here ? split(here.replace(/^\[|\]$/g, '')) : below).map((g) => g.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
    return [{ name, text: words, for: files, always: folder.startsWith('.cursor') ? /^alwaysApply:\s*true\s*$/m.test(head) : !files.length }]
  }))
}
/** At commas, but not at those inside braces such as in "*.{ts,tsx}". */
function split(text: string): string[] { const out = ['']; let deep = 0; for (const c of text) { if (c === '{') deep++; else if (c === '}') deep--; if (c === ',' && deep <= 0) out.push(''); else out[out.length - 1] += c } return out }
function meant(globs: string[], file: string): boolean { return globs.some((g) => { try { return path.posix.matchesGlob(file, g.replace(/^\.?\//, '')) || (!g.includes('/') && path.posix.matchesGlob(path.posix.basename(file), g)) } catch { return false } }) }
const cut = (text: string, most: number, name: string): string => (text.length > most ? `${text.slice(0, most)}\n[The rest is in ${name}.]` : text)

/** For the whole project. It stands in the instructions, the same during a session. */
export function projectNotes(place: Place): string {
  const out: string[] = []
  for (const name of WHOLE) { const text = read(place, name); if (text) { out.push(`\n\nNotes of the project about how to work on it, from ${name}:\n${cut(filled(place, name, text), ROOM, name)}`); break } }
  let room = ROOM_PART
  for (const r of rulesOf(place)) if (r.always && room > 200) { const text = cut(r.text, room, r.name); room -= text.length; out.push(`\n\nA rule of the project, from ${r.name}:\n${text}`) }
  return out.join('')
}
/** What holds only for the part of the project in which this file lies, the nearest last. `told` keeps what was said already. */
export function notesFor(place: Place, shown: string, told: Set<string>, room = ROOM_PART): string {
  const parts = shown.split('/').slice(0, -1), out: string[] = []
  // Packages of other people have a say in nothing.
  if (parts.some((p) => SKIPPED.has(p) || p === 'vendor')) return ''
  const say = (name: string, text: string | null, head: string): void => { if (told.has(name)) return; told.add(name); if (text && room > 200 && name !== shown) { const t = cut(text, room, name); room -= t.length; out.push(`\n[${head}, from ${name}:\n${t}]`) } }
  for (let n = 1; n <= parts.length; n++) for (const p of PARTS) { const name = `${parts.slice(0, n).join('/')}/${p}`; if (told.has(name)) break; const text = read(place, name); if (text) { say(name, filled(place, name, text), 'Notes of the project for this folder'); break } }
  for (const r of rulesOf(place)) if (!r.always && r.for.length && meant(r.for, shown)) say(r.name, r.text, 'A rule of the project for this file')
  return out.join('')
}

/** The commands a project brings for other programs. Only a sentence that names the file goes into the message field: what stands in the file comes from the project, so the model reads it there, and it never passes for words of the user. */
export function commandsOf(place: Place): Prompt[] {
  const had = new Set<string>()
  return COMMANDS.flatMap((folder) => list(place, folder, /^[\w][\w.-]{0,60}\.md$/).flatMap((file): Prompt[] => {
    const own = file.slice(folder.length + 1, -3), name = own.replaceAll('/', ' ')
    if (!/^[\w./-]+$/.test(own) || had.has(name)) return []
    had.add(name)
    const text = read(place, file)
    return text ? [{ id: `project ${file}`, name, from: 'project', work: true, text: `Read \`${file}\` in this project and do what it describes.${/\$(ARGUMENTS|\d)\b/.test(text) ? ' For its arguments take: {{what it should be about}}' : ''}` }] : []
  }))
}
