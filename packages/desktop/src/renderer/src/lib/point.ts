import type { Pointed } from '@app/shared'
import { attach } from './files.ts'
import { putToChat } from './put.ts'

/** A path in the project is short. Everything else stays as it is. */
export function inFolder(file: string, folder: string | null): string {
  const f = file.replaceAll('\\', '/'), root = folder?.replaceAll('\\', '/').replace(/\/+$/, '')
  return root && f.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? f.slice(root.length + 1) : f
}
/** What was pointed at, as the beginning of a message. The user goes on writing below it. */
export function pointedWords(p: Pointed, folder: string | null): string {
  const long = Math.max(2, ...[...p.html.matchAll(/`+/g)].map((m) => m[0].length)) + 1, fence = '`'.repeat(long), code = (t: string): string => `\`${t.replaceAll('`', '')}\``
  const from = [p.parts.length ? `from ${p.parts.map(code).join(' in ')}` : '', p.file ? `made in ${code(inFolder(p.file, folder))}` : ''].filter(Boolean).join(', ')
  return `On ${p.url} I mean this part of the page: ${code(p.path)}, ${p.width} by ${p.height}${from ? `, ${from}` : ''}\n\n${fence}html\n${p.html}\n${fence}\n\n`
}
export function putPointed(p: Pointed, o: { sessionId: string | null; folder: string | null }): void {
  if (p.picture && o.sessionId) attach(o.sessionId, [new File([Uint8Array.from(atob(p.picture), (c) => c.charCodeAt(0))], 'Part of the page.png', { type: 'image/png' })])
  putToChat(o.sessionId ?? 'new', pointedWords(p, o.folder))
}
