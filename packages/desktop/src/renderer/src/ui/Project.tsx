import { useEffect, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import type { ProjectCopy, Session, Skill } from '@app/shared'
import { client } from '../lib/client.ts'
import { folderName } from '../lib/project.ts'
import { attempt, notify, openSession, useApp } from '../lib/store.ts'
import { Button, Row, Switch } from './basics.tsx'

/** Once for each project: somebody writes down how to work on it. */
export function NotesOffer({ session: { id, state, folder } }: { session: Session }): ReactNode {
  // Asked again when there are more messages.
  const [offer, setOffer] = useState(false), count = useApp((s) => s.messages[id]?.length ?? 0)
  useEffect(() => { let on = true; setOffer(false); if (folder && state === 'idle' && count) client.ask('project.offer', { sessionId: id }).then((r) => { if (on) setOffer(r) }, () => {}); return () => { on = false } }, [id, folder, state, count])
  if (!offer) return null
  const say = (write: boolean): void => { setOffer(false); void attempt(() => client.ask('project.notes', { sessionId: id, write })) }
  return (
    <motion.section className="offer" aria-label="Notes for this project" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
      <p title="It becomes the file AGENTS.md in the project, and each new chat knows it from the beginning">Shall the AI note down how to start and test this project?</p>
      <span><Button small onClick={() => say(true)}>Write it</Button><Button small look="quiet" onClick={() => say(false)}>No</Button></span>
    </motion.section>
  )
}

export const LookAtChanges = ({ id }: { id: string }): ReactNode => <Button small look="quiet" title="The model reads what is different, without knowing the chat, and names faults" onClick={() => void attempt(() => client.ask('review.start', { sessionId: id }))}>Look for faults</Button>

/** The copy this chat works in: take its work over, or throw it away. */
export function CopyBar({ id, busy }: { id: string; busy: boolean }): ReactNode {
  const [copy, setCopy] = useState<ProjectCopy | null>(null), [sure, setSure] = useState(false), [works, setWorks] = useState(false)
  const look = (): Promise<void> => client.ask('copy.get', { sessionId: id }).then(setCopy, () => setCopy(null))
  useEffect(() => { setSure(false); if (!busy) void look() }, [id, busy])
  if (!copy) return null
  const n = copy.files.length, act = (run: () => Promise<void>): void => { setWorks(true); void attempt(run).finally(() => { setWorks(false); void look() }) }
  return (
    <div className="plan-gaps" role="group" aria-label="Copy of the project">
      <div><p><b>This is a copy of {folderName(copy.of)}</b><span>{n ? `${n === 1 ? 'One file is' : `${n} files are`} different here.` : 'Nothing is different here yet.'} Your project stays as it is until you take the work over.</span></p>
        {!sure && <><Button small disabled={busy || works || !n} onClick={() => act(async () => { const r = await client.ask('copy.take', { sessionId: id }); notify(r.files === 1 ? 'One file was taken over.' : `${r.files} files were taken over.`) })}>Take it over</Button><Button small look="quiet" disabled={busy || works} onClick={() => { void look().then(() => setSure(true)) }}>Throw it away</Button></>}
      </div>
      {sure && <div role="alert"><p><b>Throw this copy away?</b><span>The folder {copy.folder} and its branch are deleted.{n > 0 && ` What is not taken over is lost: ${copy.files.slice(0, 12).join(', ')}${n > 12 ? ` and ${n - 12} more` : ''}.`}</span></p>
        <Button small look="danger" disabled={works} onClick={() => act(async () => { await client.ask('copy.drop', { sessionId: id, sure: { files: n, commits: copy.commits } }); setSure(false) })}>Throw it away</Button><Button small look="quiet" onClick={() => setSure(false)}>Keep it</Button></div>}
    </div>
  )
}
/** Offered for long plans, so the user can go on working in the project. */
export function CopyOffer({ id, path }: { id: string; path: string }): ReactNode {
  const [left, setLeft] = useState<number | null>(null), [busy, setBusy] = useState(false)
  useEffect(() => { let on = true; setLeft(null); client.ask('copy.offer', { sessionId: id }).then((r) => { if (on && 'left' in r) setLeft(r.left) }, () => {}); return () => { on = false } }, [id])
  if (left === null) return null
  return <div className="plan-note"><p>This is a long plan. It can run in a copy of the project, and you go on working here.{left > 0 && ` ${left === 1 ? 'One changed file is' : `${left} changed files are`} not committed and would not be in it.`}</p><Button small disabled={busy} onClick={() => { setBusy(true); void attempt(async () => openSession((await client.ask('copy.make', { sessionId: id, path })).sessionId)).finally(() => setBusy(false)) }}>Make a copy</Button></div>
}

/** Skills of the app and of the folder of the open chat. */
export function Skills(): ReactNode {
  const open = useApp((s) => (s.open && s.sessions.find((x) => x.id === s.open)?.folder ? s.open : null)), at = open ? { sessionId: open } : {}
  const [all, setAll] = useState<Skill[]>([]), [shown, setShown] = useState<{ skill: Skill; text: string; mark: string } | null>(null)
  useEffect(() => { let on = true; setShown(null); client.ask('skills.list', at).then((r) => { if (on) setAll(r) }, () => {}); return () => { on = false } }, [open])
  if (!all.length) return null
  const set = (s: Skill, on: boolean, mark: string): Promise<unknown> => attempt(async () => { setAll(await client.ask('skills.set', { ...at, id: s.id, from: s.from, on, mark })); setShown(null) })
  const read = (s: Skill): Promise<unknown> => attempt(async () => setShown({ skill: s, ...await client.ask('skills.read', { ...at, id: s.id, from: s.from }) }))
  return (
    <section>
      <h2 className="part">Skills</h2>
      <p className="known-none">Guides for single kinds of tasks. The AI reads one when it fits. One that came with a project is off until you have read it.</p>
      {all.map((s) => <Row key={`${s.from} ${s.id}`} title={s.name} text={`${s.about}${s.from === 'project' ? ' Came with this project.' : ''}`}><Button small look="quiet" onClick={() => void read(s)}>Read</Button><Switch label={s.name} on={s.on} onChange={(on) => void (on && s.from === 'project' ? read(s) : set(s, on, s.mark))} /></Row>)}
      {shown && <div role="group" aria-label={shown.skill.name}><pre className="output">{shown.text}</pre><div className="ask-row"><Button small look="quiet" onClick={() => setShown(null)}>Close</Button>{!shown.skill.on && <Button small onClick={() => void set(shown.skill, true, shown.mark)}>Turn it on</Button>}</div></div>}
    </section>
  )
}
