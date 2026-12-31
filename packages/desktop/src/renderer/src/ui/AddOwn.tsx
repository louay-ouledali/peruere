import { useEffect, useRef, useState, type ReactNode } from 'react'
import { wrong } from '../lib/format.ts'
import { atDesk } from '../lib/side.ts'
import { Button, Row } from './basics.tsx'

type What = 'weights' | 'lora' | 'voice' | 'folder' | 'model'

/** At the foot of each part of the store: bring what you have yourself, with a button or by dropping it onto the page. What goes wrong is said right here. */
export function AddOwn({ text, pick, take, children }: { text: string; pick: { label: string; what: What }[]; take: (path: string) => Promise<void>; /** What is still to be asked about the file. */ children?: ReactNode }): ReactNode {
  const [problem, setProblem] = useState<{ words: string; path: string } | null>(null), [busy, setBusy] = useState(false), now = useRef(take)
  now.current = take
  const give = async (path: string): Promise<void> => {
    setProblem(null); setBusy(true)
    try { await now.current(path) } catch (e) { setProblem({ words: wrong(e), path }) } finally { setBusy(false) }
  }
  useEffect(() => {
    if (!atDesk()) return
    const over = (e: DragEvent): void => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault() }
    const drop = (e: DragEvent): void => { const file = e.dataTransfer?.files[0]; if (!file) return; e.preventDefault(); void give(window.bridge.pathOf(file)) }
    document.addEventListener('dragover', over); document.addEventListener('drop', drop)
    return () => { document.removeEventListener('dragover', over); document.removeEventListener('drop', drop) }
  }, [])
  if (!atDesk()) return null
  return (
    <div className="add-own">
      <Row title="Add your own" text={text}>{pick.map((p) => <Button key={p.label} small disabled={busy} onClick={() => void window.bridge.pick(p.what).then((path) => { if (path) void give(path) })}>{p.label}</Button>)}</Row>
      {problem && <div className="shop-state" role="alert"><p className="failed">{problem.words}</p><Button small onClick={() => void give(problem.path)}>Try again</Button></div>}
      {children}
    </div>
  )
}
