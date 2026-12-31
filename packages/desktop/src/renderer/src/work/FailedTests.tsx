import { useEffect, useState, type ReactNode } from 'react'
import { mendTests, runTest, type TestsRun } from '@app/shared'
import { client } from '../lib/client.ts'
import { putToChat } from '../lib/put.ts'
import { atDesk, openFile } from '../lib/side.ts'
import { useApp } from '../lib/store.ts'
import { IconButton } from '../ui/Icons.tsx'
import './failed.css'

const FIRST = 10
/** What the last tests of this chat said. null: not known yet, or none ran. */
export function useTests(sessionId: string | null): TestsRun | null {
  const [got, setGot] = useState<{ id: string; is: TestsRun } | null>(null), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!connected || !sessionId) return
    let on = true, turn = 0
    const ask = (): void => { const mine = ++turn; client.ask('project.tests', { sessionId }).then((is) => { if (on && mine === turn) setGot({ id: sessionId, is }) }, () => { if (on && mine === turn) setGot(null) }) }
    ask()
    const offs = [client.on('project.changed', (p) => { if (p.sessionId === sessionId) ask() }), client.on('event', (e) => { if (e.sessionId === sessionId && (e.type === 'tool.done' || e.type === 'answer.undone')) ask() })]
    return () => { on = false; for (const off of offs) off() }
  }, [sessionId, connected])
  return got && got.id === sessionId && got.is.command !== null ? got.is : null
}
/** The tests that failed, one by one. Nothing when none did. Both buttons only write a message, and what they say runs like everything else the AI does. */
export function FailedTests({ sessionId, is }: { sessionId: string; /** From `useTests`, so it is asked only once. */ is: TestsRun }): ReactNode {
  const [all, setAll] = useState(false), desk = atDesk()
  if (!is.failed.length) return null
  const { failed } = is, shown = all ? failed : failed.slice(0, FIRST)
  return (
    <div className="failed-tests">
      {is.old && <p className="soft">Something changed after {is.kind === 'tests' || !is.kind ? 'these ran' : 'this ran'}.</p>}
      {shown.map((t) => {
// A compiler says it in one line, so that line is the name, and the place stands below. A test has a name of its own.
        const says = is.kind && is.kind !== 'tests' && t.text && !t.text.includes('\n') ? t.text.replace(/^[A-Z]+\d+: /, '') : null, place = t.path && `${t.path.split('/').at(-1)}${t.line ? `, line ${t.line}` : ''}`
        const words = says ? <><b>{says}</b><small>{place ?? t.name}</small></> : <><b>{t.name}</b>{place && t.name !== t.path && <small>{place}</small>}</>
        return (
          <section key={`${t.path ?? ''} ${t.name}`} className="failed-test" aria-label={t.name}>
            <div>
              {desk && t.path ? <button type="button" className="failed-place" title={t.path} onClick={() => openFile(sessionId, { path: t.path!, ...(t.line ? { from: t.line } : {}) })}>{words}</button> : <span className="failed-place">{words}</span>}
              <IconButton icon="wrench" look="small" tip="Mend it" tipAt="to-left" aria-label={`Mend it: ${t.name}`} onClick={() => putToChat(sessionId, mendTests([t], is.kind))} />
              {t.one && <IconButton icon="again" look="small" tip="Run this one" tipAt="to-left" aria-label={`Run this one: ${t.name}`} onClick={() => putToChat(sessionId, runTest(t.one!))} />}
            </div>
            {t.text && !says && <pre>{t.text}</pre>}
          </section>
        )
      })}
      {shown.length < failed.length ? <button type="button" className="link" onClick={() => setAll(true)}>Show {failed.length - shown.length} more</button> : is.more && <p className="soft">More failed than these. The output was too long to keep all of it.</p>}
    </div>
  )
}
