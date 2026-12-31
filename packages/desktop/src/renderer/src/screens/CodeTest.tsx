import { useEffect, useState, type ReactNode } from 'react'
import { CODE_KINDS, type CodeExams, type CodeKind, type CodeModel } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt } from '../lib/store.ts'
import { Button, Page, Row } from '../ui/basics.tsx'

const KIND: Record<CodeKind, string> = { function: 'a function', failing: 'a failing test', bug: 'a bug', files: 'several files', rename: 'renaming', tests: 'writing tests', page: 'a web page', explain: 'explaining' }
function said({ result, done, of }: CodeModel): string {
  if (!result || !done) return 'Not tested yet.'
  const all = CODE_KINDS.flatMap((k) => { const r = result.kinds[k]; return r ? [{ k, ...r }] : [] }), right = all.reduce((n, r) => n + r.right, 0), weak = all.filter((r) => r.right < r.tried)
  return `${right} of ${done} right.${weak.length ? ` Not always right: ${weak.map((r) => `${KIND[r.k]} (${r.right} of ${r.tried})`).join(', ')}.` : ''}${done < of ? ` The test is not finished: ${done} of ${of}.` : ''}`
}
export function useCodeExams(): [CodeExams | null, (x: CodeExams) => void] {
  const [all, set] = useState<CodeExams | null>(null)
  useEffect(() => { void client.ask('exam.get').then(set, () => {}); return client.on('exam', set) }, [])
  return [all, set]
}
/** One model and what it can do with code. */
export function CodeRow({ m, all, set, title }: { m: CodeModel; all: CodeExams; set: (x: CodeExams) => void; title?: string }): ReactNode {
  const [sure, setSure] = useState(false), begin = (): void => { setSure(false); void attempt(async () => set(await client.ask('exam.start', { modelId: m.modelId }))) }
  return (
    <Row title={title ?? m.name} text={all.running === m.modelId ? `Being tested: ${m.done} of ${m.of}.` : sure ? `The test sends ${m.of - m.done} made-up tasks to where this model runs. That can cost money.` : said(m)}>
      {all.running === m.modelId ? <Button small onClick={() => void attempt(async () => set(await client.ask('exam.stop')))}>Stop</Button>
        : sure ? <><Button small look="main" onClick={begin}>Start the test</Button><Button small look="quiet" onClick={() => setSure(false)}>Not now</Button></>
          : m.done < m.of && <Button small disabled={!!all.running} onClick={() => (m.elsewhere ? setSure(true) : begin())}>{m.done ? 'Go on with the test' : 'Test it'}</Button>}
    </Row>
  )
}
/** What each model can do with code. */
export function CodeTest(): ReactNode {
  const [all, set] = useCodeExams()
  if (!all) return null
  return (
    <Page title="How good they are with code" lead="Each model works on small made-up projects, and the app checks what came out. Your own files are not used. It can take long, and you can stop and go on later.">
      {all.models.map((m) => <CodeRow key={m.modelId} m={m} all={all} set={set} />)}
      {!all.models.length && <p className="soft">There is no model yet.</p>}
    </Page>
  )
}
