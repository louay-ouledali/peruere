import { useState, type ReactNode } from 'react'
import { READY_SCHEDULES, readyFor, SCHEDULE_LIMITS, type Begins, type ReadySchedule, type Schedule, type ScheduleInput } from '@app/shared'
import { attempt, go, useApp } from '../lib/store.ts'
import { useWindows } from '../lib/system.ts'
import { beginsText, whenText } from '../lib/times.ts'
import { usualWhen } from '../ui/When.tsx'
import type { IconName } from '../ui/Icons.tsx'
import { ByKind, Ways, type Way } from '../ui/Shown.tsx'
import { useDay } from './Day.tsx'
import { useSchedules } from './schedules.ts'
import './begins.css'

const KINDS: [kind: Begins['kind'] | 'time', words: string][] = [['time', 'At a time'], ['file', 'When a file arrives'], ['after', 'After another bot'], ['page', 'When a web page changes'], ['service', 'When a connected service has news'], ['program', 'When a program starts or ends'], ['event', 'Before an appointment'], ['back', 'When you come back'], ['computer', 'When the computer needs a look'], ['start', 'When the app opens'], ['comment', 'For a comment in the code'], ['check', 'When a command prints something new']]
const folderOf = (path: string): string => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
/** A number with its words around it. */
function Count({ before, after, value, range, onChange }: { before: string; after: string; value: number; range: readonly [number, number]; onChange: (n: number) => void }): ReactNode {
  return <label className="begins-count">{before}<input className="field" type="number" min={range[0]} max={range[1]} value={value || ''} onChange={(e) => onChange(Math.min(range[1], Math.max(0, Math.round(Number(e.target.value)))))} />{after}</label>
}
/** What begins a schedule. With "At a time" it gives null, and the fields for times stand below it. `id` is the schedule itself, once it is there. `also`: one of the further things that wake it, which the clock is not. */
export function BeginsFields({ value, id, also, onChange }: { value: Begins | null | undefined; id?: string; also?: boolean; onChange: (b: Begins | null) => void }): ReactNode {
  const others = useSchedules().filter((s) => s.id !== id), [like, setLike] = useState(value?.kind === 'file' ? value.like?.join(', ') ?? '' : '')
  const watched = useApp((s) => s.services).filter((x) => x.state === 'on' && x.watch?.length), windows = useWindows()
  const pick = (then: (folder: string) => void): void => void attempt(async () => { const f = await window.bridge.pick('folder'); if (f) then(f) })
  const turn = (kind: string): void => {
    if (kind === 'time') onChange(null)
    else if (kind === 'start' || kind === 'comment') onChange({ kind })
    else if (kind === 'after' && others[0]) onChange({ kind, id: others[0].id })
    else if (kind === 'file') pick((folder) => onChange({ kind, folder }))
    else if (kind === 'page') onChange({ kind, url: '', every: 60 })
    else if (kind === 'program') onChange({ kind, name: '', does: 'ends' })
    else if (kind === 'event') onChange({ kind, before: 15 })
    else if (kind === 'back') onChange({ kind, after: 30 })
    else if (kind === 'computer') onChange({ kind, what: 'disk', below: 20 })
    else if (kind === 'service' && watched[0]) onChange({ kind, service: watched[0].id, what: watched[0].watch![0]!.id, every: 15 })
    else if (kind === 'check') pick((folder) => onChange({ kind, command: '', folder, every: 15 }))
  }
  const service = value?.kind === 'service' ? watched.find((x) => x.id === value.service) : undefined
  const endings = (text: string): void => { setLike(text); if (value?.kind !== 'file') return; const all = [...new Set(text.toLowerCase().split(/[\s,;]+/).map((x) => x.replace(/^\*?\./, '')).filter((x) => /^[a-z0-9]{1,10}$/.test(x)))].slice(0, 20); onChange({ kind: 'file', folder: value.folder, ...(all.length ? { like: all } : {}) }) }
  return (
    <div className="begins">
      <select className="field" aria-label={also ? 'What else wakes it' : 'What begins it'} value={value?.kind ?? 'time'} onChange={(e) => turn(e.target.value)}>{KINDS.filter(([k]) => (!also || k !== 'time') && (windows || k !== 'back' || value?.kind === 'back')).map(([k, words]) => <option key={k} value={k} disabled={(k === 'after' && !others.length) || (k === 'service' && !watched.length && value?.kind !== 'service')}>{words}</option>)}</select>
      {value?.kind === 'page' && <><input className="field" type="url" aria-label="Address of the page" placeholder="https://example.com/prices" value={value.url} onChange={(e) => onChange({ ...value, url: e.target.value })} /><Count before="Look every" after="minutes" value={value.every} range={SCHEDULE_LIMITS.pageEvery} onChange={(every) => onChange({ ...value, every })} /></>}
      {value?.kind === 'program' && <><input className="field" aria-label="Name of the program" placeholder={windows ? 'blender.exe' : 'blender'} value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} /><select className="field" aria-label="Starts or ends" value={value.does} onChange={(e) => onChange({ ...value, does: e.target.value as 'starts' | 'ends' })}><option value="starts">When it starts</option><option value="ends">When it ends</option></select></>}
      {value?.kind === 'event' && <Count before="" after="minutes before it begins" value={value.before} range={[0, SCHEDULE_LIMITS.before]} onChange={(before) => onChange({ ...value, before })} />}
      {value?.kind === 'back' && <Count before="After at least" after="minutes away" value={value.after} range={SCHEDULE_LIMITS.away} onChange={(after) => onChange({ ...value, after })} />}
      {value?.kind === 'computer' && <><select className="field" aria-label="What of it" value={value.what} onChange={(e) => onChange(e.target.value === 'heat' ? { kind: 'computer', what: 'heat', above: 85 } : { kind: 'computer', what: 'disk', below: 20 })}><option value="disk">The disk gets full</option><option value="heat">The graphics card gets hot</option></select>{value.what === 'disk' ? <Count before="Less than" after="GB free" value={value.below} range={[1, 2_000]} onChange={(below) => onChange({ ...value, below })} /> : <Count before="More than" after="degrees" value={value.above} range={[40, 110]} onChange={(above) => onChange({ ...value, above })} />}</>}
      {value?.kind === 'service' && <>
        <select className="field" aria-label="Which service" value={value.service} onChange={(e) => { const x = watched.find((y) => y.id === e.target.value); if (x) onChange({ ...value, service: x.id, what: x.watch![0]!.id }) }}>{!service && <option value={value.service}>One that is not connected</option>}{watched.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        {service && <select className="field" aria-label="News of what" value={value.what} onChange={(e) => onChange({ ...value, what: e.target.value })}>{service.watch!.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select>}
        <Count before="Look every" after="minutes" value={value.every} range={SCHEDULE_LIMITS.serviceEvery} onChange={(every) => onChange({ ...value, every })} />
      </>}
      {value?.kind === 'check' && <>
        <textarea className="field begins-command" aria-label="Command" rows={3} maxLength={SCHEDULE_LIMITS.command} placeholder="git ls-remote origin main" spellCheck={false} value={value.command} onChange={(e) => onChange({ ...value, command: e.target.value })} />
        <button type="button" className="field" title={value.folder} onClick={() => pick((folder) => onChange({ ...value, folder }))}>{folderOf(value.folder)}</button>
        <Count before="Run it every" after="minutes" value={value.every} range={SCHEDULE_LIMITS.checkEvery} onChange={(every) => onChange({ ...value, every })} />
        <p>It wakes when the command prints something else than before. Saving this allows it to run by itself.</p>
      </>}
      {value?.kind === 'after' && <select className="field" aria-label="After which one" value={value.id} onChange={(e) => onChange({ kind: 'after', id: e.target.value })}>{!others.some((s) => s.id === value.id) && <option value={value.id}>One that is gone</option>}{others.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}</select>}
      {value?.kind === 'comment' && <p>Write a comment that ends in AI! and save the file, such as: // this can be empty, check it AI!<br />Comments that are there already, that come with Git, or that are written while a chat works in the folder don’t count.</p>}
      {value?.kind === 'file' && <><button type="button" className="field" title={value.folder} onClick={() => pick((folder) => onChange({ ...value, folder }))}>{folderOf(value.folder)}</button><input className="field" aria-label="Only these endings" placeholder="All files, or pdf, docx" value={like} onChange={(e) => endings(e.target.value)} /><p>What lies in the folder now doesn’t count, and neither do the folders below it.</p></>}
    </div>
  )
}
/** What else wakes it, besides the time or the one thing above. */
export function AlsoWakes({ value, id, onChange }: { value: Begins[]; id?: string; onChange: (all: Begins[]) => void }): ReactNode {
  const windows = useWindows()
  return (
    <>
      {value.map((b, i) => (
        <div className="begins-also" key={`${i} of ${value.length}`}>
          <div className="said"><span>Also wakes when</span><button type="button" className="link" onClick={() => onChange(value.filter((_, n) => n !== i))}>Take it away</button></div>
          <BeginsFields also value={b} {...(id ? { id } : {})} onChange={(x) => { if (x) onChange(value.map((old, n) => (n === i ? x : old))) }} />
        </div>
      ))}
      {value.length < SCHEDULE_LIMITS.also && <p><button type="button" className="link alone" onClick={() => onChange([...value, windows ? { kind: 'back', after: 30 } : { kind: 'start' }])}>Also wakes when</button></p>}
    </>
  )
}
/** Why one of these can't be kept yet, or null. */
export const unfinished = (b: Begins): string | null => (b.kind === 'page' && !b.url.trim() ? 'Enter the address of the page.' : b.kind === 'program' && !b.name.trim() ? 'Enter the name of the program.' : b.kind === 'check' && !b.command.trim() ? 'Write the command.' : null)

const SIGNS: Record<string, IconName> = { morning: 'sun', mail: 'mail', answers: 'mail', appointment: 'calendar', deadlines: 'clock', back: 'person', missed: 'list', evening: 'moon', learn: 'bulb', page: 'globe', version: 'download', pipeline: 'fork', disk: 'disk', program: 'done', 'new-files': 'rename', papers: 'report', week: 'calendar', tests: 'done', comments: 'code', start: 'folder' }
const GROUPS: [string, string[]][] = [['Your day', ['morning', 'mail', 'answers', 'appointment', 'deadlines', 'back', 'missed', 'evening', 'learn']], ['Keeping watch', ['page', 'version', 'pipeline', 'disk', 'program']]]
type Taken = Pick<ScheduleInput, 'title' | 'task' | 'kind' | 'web' | 'when' | 'folder'> & Pick<Partial<ScheduleInput>, 'begins' | 'quietly' | 'rest'>
/** What wakes a ready one. The address of a page is still to be typed, so none is shown. */
const wakes = (r: ReadySchedule): string => (typeof r.begins === 'object' ? (r.begins.kind === 'page' ? 'When a web page changes' : r.begins.kind === 'service' ? 'When there is something new' : beginsText(r.begins)) : r.begins ? beginsText(r.begins === 'file' ? { kind: 'file', folder: '', ...(r.like ? { like: r.like } : {}) } : { kind: r.begins }).replace(/ in $/, '') : r.when ? whenText(r.when, new Date()) : '')
/** Assistants to begin with. A click fills the page for a new one, and nothing is kept before the user has looked at it. `most`: only the first few. */
/** A bot that lives from the day of the user has nothing to go by while no calendar is there. */
export function LacksDay({ s }: { s: Pick<Schedule, 'begins' | 'task' | 'also'> }): ReactNode {
  const dated = s.begins?.kind === 'event', needs = dated || !!s.also?.some((b) => b.kind === 'event') || s.task === READY_SCHEDULES.find((r) => r.id === 'morning')!.task
  return needs ? <Empty dated={dated} /> : null
}
function Empty({ dated }: { dated: boolean }): ReactNode {
  const d = useDay()
  if (!d || d.sources.some((x) => x.kind === 'calendar') || (!dated && d.place)) return null
  return <div className="soft said"><span>{dated ? 'It knows no calendar yet, so nothing wakes it.' : 'It knows neither your calendar nor your place yet.'}</span><button type="button" className="link" onClick={() => go('services', 'day')}>{dated ? 'Add a calendar' : 'Add them'}</button></div>
}
export function ReadySchedules({ onPick, most, shelves }: { onPick: (s: Taken) => void; most?: number; /** As the other parts of the store: rows with a title, and only those that have these words. */ shelves?: string }): ReactNode {
  const services = useApp((s) => s.services), windows = useWindows()
  // What would never wake here isn't offered, and a program has no ending in its name.
  const offered = READY_SCHEDULES.filter((r) => windows || typeof r.begins !== 'object' || r.begins.kind !== 'back').map((r) => (!windows && typeof r.begins === 'object' && r.begins.kind === 'program' ? { ...r, begins: { ...r.begins, name: r.begins.name.replace(/\.exe$/, '') } } : r))
  const choose = (r: ReadySchedule): void => void attempt(async () => {
    const folder = r.kind === 'work' || r.begins === 'file' ? await window.bridge.pick('folder') : null
    if (r.kind === 'work' && !folder) return
    onPick({ title: r.title, task: r.task, kind: r.kind, web: r.web, when: r.when ?? usualWhen(), folder: r.kind === 'work' ? folder : null, ...(r.quietly ? { quietly: r.quietly } : {}), ...(r.rest ? { rest: r.rest } : {}), ...(typeof r.begins === 'object' ? { begins: r.begins.kind === 'page' ? { ...r.begins, url: '' } : r.begins } : r.begins === 'start' || r.begins === 'comment' ? { begins: { kind: r.begins } } : r.begins === 'file' && folder ? { begins: { kind: 'file', folder, ...(r.like ? { like: r.like } : {}) } } : {}) })
  })
  const way = (as: ReadySchedule): Way => {
    const r = readyFor(as, services.filter((s) => s.state === 'on').map((s) => s.id))
    const lacks = r.needs ? services.find((s) => s.id === r.needs && s.state !== 'on') : undefined
    // Still `mail` here means that no mail service at all is connected, so none is named.
    return { icon: SIGNS[r.id] ?? 'clock', title: r.title, text: <>{r.does}<em>{lacks ? `Connect ${lacks.id === 'mail' ? 'a mail service' : lacks.name} first` : wakes(r)}</em></>, go: () => (lacks ? go('services', lacks.id === 'mail' ? undefined : `service ${lacks.id}`) : choose(r)) }
  }
  if (most) return <Ways all={offered.filter((r) => !r.needs).slice(0, most).map(way)} />
  const named = new Set(GROUPS.flatMap(([, ids]) => ids))
  if (shelves !== undefined) {
    const want = shelves.toLowerCase().split(/\s+/).filter(Boolean), fits = (r: ReadySchedule): boolean => want.every((w) => `${r.title} ${r.does}`.toLowerCase().includes(w))
    const rows = [...GROUPS.map(([name, ids]) => ({ name, all: offered.filter((r) => ids.includes(r.id) && fits(r)) })), { name: 'For your work', all: offered.filter((r) => !named.has(r.id) && fits(r)) }].filter((g) => g.all.length)
    return rows.length ? <>{rows.map((g) => <section key={g.name} className="shelf"><header><h3>{g.name}</h3></header><Ways all={g.all.map(way)} /></section>)}</> : <p className="shop-state soft">No ready bot has this in its name.</p>
  }
  return <ByKind all={[...GROUPS.map(([name, ids]) => ({ name, ways: offered.filter((r) => ids.includes(r.id)).map(way) })), { name: 'For your work', ways: offered.filter((r) => !named.has(r.id)).map(way) }]} />
}
