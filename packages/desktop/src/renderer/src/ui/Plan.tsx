import { createContext, memo, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { PlanGap, PlanText } from '@app/shared'
import { client } from '../lib/client.ts'
import { onWindowShown, windowShown } from '../lib/shown.ts'
import { linkedPlan } from '../lib/beside.ts'
import { wrong } from '../lib/format.ts'
import { choosePlan, setDraft, useSide } from '../lib/side.ts'
import { attempt, notify, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'
import { Insert, readPlanFile, type Brought } from './Insert.tsx'
import { PARTS } from './Markdown.tsx'
import { RunBar } from './PlanRun.tsx'
import { CopyBar, CopyOffer, LookAtChanges } from './Project.tsx'

/** How often the open file is looked at on the disk. */
const EVERY_MS = 1_500
/** From so many open tasks on a copy of the project is worth it. */
const LONG = 6

/** A Markdown file of the folder. Tasks can be ticked, and the text can be changed. */
export function Plan(): ReactNode {
  const id = useApp((s) => s.open), folder = useApp((s) => s.sessions.find((x) => x.id === s.open)?.folder), [files, setFiles] = useState<string[] | null>(null), chosen = useSide((s) => (id ? s.plans[id] : undefined))
  const [inserts, setInserts] = useState(false), [brought, setBrought] = useState<Brought | null>(null)
  useEffect(() => { setInserts(false); setBrought(null) }, [id])
  const list = useCallback((): void => { if (id && folder && windowShown()) void client.ask('plan.files', { sessionId: id }).then(setFiles, () => setFiles([])) }, [id, folder])
  useEffect(() => {
    setFiles(null)
    const first = (): void => {
      if (!windowShown()) return
      stop()
      list()
    }
    const stop = onWindowShown(first)
    first()
    return stop
  }, [list])
  const path = chosen ?? files?.[0]
  if (!id || !folder) return <section className="plan-page"><p className="plan-empty">This chat has no folder, so there is no plan to show.</p></section>
  return (
    <section className="plan-page" aria-label="Plan" onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault() }} onDrop={(e) => { if (!e.dataTransfer.files.length) return; e.preventDefault(); e.stopPropagation(); void readPlanFile(e.dataTransfer.files).then((b) => { if (b) { setBrought(b); setInserts(true) } }) }}>
      {inserts ? <Insert id={id} brought={brought} onBring={setBrought} onKept={(p) => { choosePlan(id, p); setInserts(false); setBrought(null); list() }} onClose={() => { setInserts(false); setBrought(null) }} />
        : path ? <File key={`${id} ${path}`} id={id} path={path} files={files ?? []} list={list} onInsert={() => setInserts(true)} />
          : files && <div className="plan-empty"><p>There is no Markdown file in this folder yet.</p><Button small onClick={() => setInserts(true)}>Insert a plan</Button></div>}
    </section>
  )
}

function File({ id, path, files, list, onInsert }: { id: string; path: string; files: string[]; list: () => void; onInsert: () => void }): ReactNode {
  const [plan, setPlan] = useState<PlanText | null>(null), [problem, setProblem] = useState(''), [clash, setClash] = useState(false), [busy, setBusy] = useState(false), working = useApp((s) => s.sessions.find((x) => x.id === id)?.state !== 'idle')
  const key = `${id} ${path}`, draft = useSide((s) => s.drafts[key]), known = useRef<string | undefined>(undefined)
  const take = useCallback((p: PlanText): void => { known.current = p.mark; setPlan(p); setProblem('') }, [])
  useEffect(() => {
    let turn = 0, timer: ReturnType<typeof setTimeout>
    const look = async (): Promise<void> => {
      if (!windowShown()) return
      const from = known.current, mine = turn
      try { const p = await client.ask('plan.read', { sessionId: id, path, ...(from ? { known: from } : {}) }); if (mine === turn && p && known.current === from) take(p); else if (mine === turn) setProblem('') } catch (e) { if (mine === turn) setProblem(wrong(e)) }
      if (mine === turn) timer = setTimeout(() => void look(), EVERY_MS)
    }
    let shown = windowShown()
    const stop = onWindowShown(() => {
      const now = windowShown()
      if (shown === now) return
      shown = now
      turn++
      clearTimeout(timer)
      if (shown) void look()
    })
    if (shown) void look()
    return () => { turn++; clearTimeout(timer); stop() }
  }, [id, path, take])
  const act = (run: () => Promise<void>): void => { setBusy(true); void attempt(run).finally(() => setBusy(false)) }
  const tick = useCallback((line: number, done: boolean): void => { const mark = known.current; if (mark) void attempt(async () => take(await client.ask('plan.tick', { sessionId: id, path, mark, line, done }))) }, [id, path, take])
  const save = (mark: string): void => { if (!draft) return; act(async () => {
    const r = await client.ask('plan.save', { sessionId: id, path, mark, text: draft.text })
    if ('clash' in r) { take(r.clash); setClash(true); return }
    take(r.saved); setClash(false); setDraft(key, null)
  }) }
  return (
    <>
      <div className="plan-bar">
        <select className="field" aria-label="File" value={path} onFocus={list} onChange={(e) => choosePlan(id, e.target.value)}>{[...new Set([path, ...files])].map((f) => <option key={f} value={f}>{f}</option>)}</select>
        {draft ? !clash && <><Button small look="quiet" disabled={busy} onClick={() => setDraft(key, null)}>Cancel</Button><Button small disabled={busy} onClick={() => save(draft.mark)}>Save</Button></> : <>{!working && <LookAtChanges id={id} />}<Button small look="quiet" onClick={onInsert}>Insert</Button><Button small look="quiet" disabled={!plan} onClick={() => plan && setDraft(key, { text: plan.text, mark: plan.mark })}>Edit</Button></>}
      </div>
      {problem && <p className="plan-note" role="status">{problem}</p>}
      {draft && clash && plan && <div className="plan-note" role="alert"><p>The file was changed on the disk too. Which one stays?</p><Button small disabled={busy} onClick={() => save(plan.mark)}>Mine</Button><Button small disabled={busy} onClick={() => { setDraft(key, null); setClash(false) }}>The one on the disk</Button></div>}
      {!draft && <CopyBar id={id} busy={working} />}
      {!draft && !working && plan && plan.tasks.filter((t) => !t.done).length >= LONG && <CopyOffer id={id} path={path} />}
      {!draft && plan && <RunBar id={id} plan={plan} />}
      {!draft && plan && <Gaps id={id} plan={plan} take={take} />}
      {draft ? <textarea className="plan-edit" aria-label="Text of the file" spellCheck={false} value={draft.text} onChange={(e) => setDraft(key, { ...draft, text: e.target.value })} /> : plan && <div className="plan-text"><Shown text={plan.text} path={plan.path} tick={tick} open={(p) => choosePlan(id, p)} /></div>}
    </>
  )
}

/** What the tasks lack. The strong model proposes it, and each line is written only after a click. */
function Gaps({ id, plan, take }: { id: string; plan: PlanText; take: (p: PlanText) => void }): ReactNode {
  const [gaps, setGaps] = useState<PlanGap[] | null>(null), [busy, setBusy] = useState(false), { path, mark } = plan
  const act = (run: () => Promise<void>): void => { setBusy(true); void attempt(run).finally(() => setBusy(false)) }
  // Lines move when one is added, so a proposal belongs to its task and not to its line.
  const now = (g: PlanGap): PlanText['tasks'][number] | undefined => { const same = plan.tasks.filter((t) => t.title === g.title); return same.length === 1 ? same[0] : plan.tasks.find((t) => t.line === g.line && t.title === g.title) }
  const open = plan.tasks.filter((t) => !t.done && t.box), bare = open.filter((t) => !t.check).length, shown = gaps?.filter((g) => { const t = now(g); return t && (g.field === 'check' ? !t.check : !t.files.length) }) ?? []
  if (shown.length) return (
    <div className="plan-gaps" role="group" aria-label="Proposals">
      {shown.map((g) => <div key={`${g.title} ${g.field}`}><p><b>{g.title}</b><span>{g.field === 'check' ? 'Check' : 'Files'}: {g.value.replaceAll('`', '')}</span></p><Button small disabled={busy} onClick={() => act(async () => take(await client.ask('plan.field', { sessionId: id, path, mark, line: now(g)!.line, field: g.field, value: g.value })))}>Add</Button><Button small look="quiet" disabled={busy} onClick={() => setGaps(gaps!.filter((x) => x !== g))}>No</Button></div>)}
    </div>
  )
  if (!bare || (gaps && !shown.length)) return null
  return <div className="plan-note"><p>{bare === 1 ? 'One task doesn\'t say how to check it.' : `${bare} tasks don't say how to check them.`}</p><Button small disabled={busy} onClick={() => act(async () => { const g = await client.ask('plan.gaps', { sessionId: id, path, mark }); setGaps(g); if (!g.length) notify('The model had nothing to propose.') })}>{busy ? 'Asking' : 'Propose checks'}</Button></div>
}

const Line = createContext<{ line: number; tick: (line: number, done: boolean) => void } | null>(null)
/** The box of a task. It belongs to the item it stands in. */
function Box({ checked }: { checked?: boolean | undefined }): ReactNode { const at = useContext(Line); return <input type="checkbox" checked={!!checked} disabled={!at} aria-label="Done" onChange={(e) => at?.tick(at.line, e.target.checked)} /> }
/** The whole file in one piece, so the numbers of the lines are right. No HTML, and pictures from outside are links, as in an answer. */
const Shown = memo(function Shown({ text, path, tick, open }: { text: string; path: string; tick: (line: number, done: boolean) => void; open: (path: string) => void }): ReactNode {
  const go = useRef(open)
  go.current = open
  const parts = useMemo((): Components => ({
    ...PARTS,
    li: ({ node, className, children }) => { const line = node?.position?.start.line, item = <li className={className}>{children}</li>; return line ? <Line.Provider value={{ line, tick }}>{item}</Line.Provider> : item },
    input: ({ checked }) => <Box checked={checked} />,
    a: ({ href, children }) => { const to = linkedPlan(path, href); return to ? <button type="button" className="link" onClick={() => go.current(to)}>{children}</button> : /^(https?|mailto):/i.test(href ?? '') ? <a href={href} target="_blank" rel="noreferrer">{children}</a> : <>{children}</> },
  }), [path, tick])
  return <div className="prose"><ReactMarkdown remarkPlugins={[remarkGfm]} components={parts}>{text}</ReactMarkdown></div>
})
