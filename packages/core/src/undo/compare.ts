import { createTwoFilesPatch, FILE_HEADERS_ONLY } from 'diff'
import type { FileChange } from '@app/shared'
import { withEndsOf } from '../project/pieces.ts'

const LIMIT = { bytes: 1e6, ms: 1_000 }

/** Compares two versions of a file. null stands for a file that wasn't there, undefined for a copy that can't be read. */
export function compare(name: string, before: Buffer | null | undefined, after: Buffer | null | undefined): FileChange {
  const kind = before === null ? 'added' : after === null ? 'deleted' : 'changed'
  const none: FileChange = { path: name, kind, addedLines: 0, removedLines: 0, diff: null }
  if (before === undefined || after === undefined || Math.max(before?.length ?? 0, after?.length ?? 0) > LIMIT.bytes) return none
  const was = textOf(before)
  const b = textOf(after)
  if (was === null || b === null) return none
  // Other line ends are only shown when nothing else is different. Otherwise they would hide it.
  const same = withEndsOf(was, b), a = same === b ? was : same
  const diff = createTwoFilesPatch(before ? `a/${name}` : '/dev/null', after ? `b/${name}` : '/dev/null', a, b, undefined, undefined, { context: 3, timeout: LIMIT.ms, headerOptions: FILE_HEADERS_ONLY })
  if (diff === undefined) return none // too different to compare in reasonable time
  let addedLines = 0
  let removedLines = 0
  let inside = false
  for (const line of diff.split('\n')) {
    if (line.startsWith('@@')) inside = true
    else if (inside && line.startsWith('+')) addedLines++
    else if (inside && line.startsWith('-')) removedLines++
  }
  return { path: name, kind, addedLines, removedLines, diff }
}

/** Only for looking at. The files themselves are kept and brought back byte by byte. */
function textOf(data: Buffer | null): string | null {
  if (data === null) return ''
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder('utf-16le').decode(data)
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder('utf-16be').decode(data)
  if (data.includes(0)) return null
  try { return new TextDecoder('utf-8', { fatal: true }).decode(data) } catch { return new TextDecoder('windows-1252').decode(data) }
}
