import { readFileSync } from 'node:fs'
import { textOf, Unfit } from './kinds.ts'
import { excel, MOST_LETTERS, powerpoint, word, type Doc } from './office.ts'
import { pageOf, readPdf } from './pdf.ts'
import { Zip } from './zip.ts'

export type Job = { do: 'read'; kind: string; file: string } | { do: 'page'; file: string; page: number }
export type Result = { doc: Doc & { eyes?: boolean } } | { picture: string | null } | { problem: string }

async function work(job: Job): Promise<Result> {
  const data = readFileSync(job.file)
  if (job.do === 'page') return { picture: (await pageOf(data, job.page))?.toString('base64') ?? null }
  if (job.kind === 'pdf') return { doc: await readPdf(data) }
  if (job.kind === 'word' || job.kind === 'excel' || job.kind === 'powerpoint') return { doc: { word, excel, powerpoint }[job.kind](new Zip(data)) }
  const text = (textOf(data) ?? '').replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
  return { doc: { sections: [{ title: '', text: text.slice(0, MOST_LETTERS) }], ...(text.length > MOST_LETTERS ? { note: 'It is so long that the end was left out.' } : {}) } }
}

/** One file, one process. Whatever a harmful file does to its reader ends with it. */
process.once('message', (job: Job) => {
  work(job).catch((e: unknown): Result => ({ problem: e instanceof Unfit ? e.message : 'This file could not be read, so get it again or save it anew.' })).then((r) => { process.send!(r, () => process.exit(0)) })
})
process.once('disconnect', () => process.exit(0))
