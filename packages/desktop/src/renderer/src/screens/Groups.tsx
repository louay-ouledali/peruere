import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { create } from 'zustand'
import type { ConnectedModel, Group, GroupMember, GroupsApi, GroupWay } from '@app/shared'
import { client } from '../lib/client.ts'
import { size } from '../lib/format.ts'
import { freeName, groupLine, moved, placeName, roomOf, stateOf, todayOf } from '../lib/groups.ts'
import { attempt, forgetGrids, into, notify, up, useApp, useParts, ways } from '../lib/store.ts'
import { Button, Page, Sure, Switch } from '../ui/basics.tsx'
import { useClock } from '../ui/Held.tsx'
import { IconButton } from '../ui/Icons.tsx'
import type { Way } from '../ui/Shown.tsx'

/** How many members the service takes. */
const FULL = 100
type Change = Pick<Group, 'name' | 'way' | 'waits'> & { members: string[] }
const plain = (g: Group): Change => ({ name: g.name, way: g.way, waits: g.waits, members: g.members.map((m) => m.modelId) })
const same = (a: Change, b: Change): boolean => a.name === b.name && a.way === b.way && a.waits === b.waits && a.members.join('\n') === b.members.join('\n')

/** What the user changed and the service doesn't know yet, by group. The window saves at once. On the phone each save asks for the finger, so there it waits for a button. */
const useDrafts = create<Record<string, Change | undefined>>(() => ({}))
let turn = 0
async function save(id: string, c: Change): Promise<void> {
  const mine = ++turn
  const out = await attempt(() => client.ask('groups.save', { id, ...c }))
  if (out) { useApp.setState({ outside: out }); forgetGrids() }
  // A later change is on its way already, and brings everything along. After a no on the phone the changes stay, so nothing has to be done twice.
  if (mine === turn && (out || ways.door)) useDrafts.setState({ [id]: undefined })
}
function useGroup(g: Group): { now: Change; open: boolean; set: (c: Partial<Change>) => void } {
  const draft = useDrafts((s) => s[g.id]), kept = plain(g), now = draft ?? kept
  return {
    now, open: !ways.door && !!draft && !same(draft, kept),
    // Read again, so that two quick presses both count.
    set: (c) => { const next = { ...(useDrafts.getState()[g.id] ?? kept), ...c }; useDrafts.setState({ [g.id]: next }); if (ways.door) void save(g.id, next) },
  }
}
/** On the phone: everything that was changed goes with one finger. */
function Unsaved({ g }: { g: Group }): ReactNode {
  const { now, open } = useGroup(g), [busy, setBusy] = useState(false)
  return open && <div className="group-save"><Button look="quiet" disabled={busy} onClick={() => useDrafts.setState({ [g.id]: undefined })}>Undo</Button><Button look="main" disabled={busy} onClick={() => { setBusy(true); void save(g.id, now).finally(() => setBusy(false)) }}>Save the changes</Button></div>
}

/** The groups on the Cloud page. */
export const groupWays = (groups: Group[], now: Date): Way[] => groups.map((g) => ({ icon: 'layers', title: g.name, text: groupLine(g, now), go: () => into(g.id) }))

const WAYS: Record<GroupWay, { name: string; text: string }> = {
  turns: { name: 'They take turns', text: 'Each message goes to the next model, so all limits last longer.' },
  order: { name: 'The first that can', text: 'The one at the top answers. The next one helps out when it can’t.' },
}
const WAITS = [{ on: true, name: 'Wait and go on', text: 'The answer goes on by itself, even if that takes hours.' }, { on: false, name: 'Stop and say when', text: 'It waits two minutes at most, then you read when it can go on.' }]
function Ways({ value, onChange }: { value: GroupWay; onChange: (w: GroupWay) => void }): ReactNode {
  return <div><h3>Who answers</h3><div className="pace two" role="radiogroup" aria-label="Who answers">{(Object.keys(WAYS) as GroupWay[]).map((w) => <button key={w} type="button" role="radio" aria-checked={w === value} onClick={() => w !== value && onChange(w)}><b>{WAYS[w].name}</b><span>{WAYS[w].text}</span></button>)}</div></div>
}
function Waits({ value, onChange }: { value: boolean; onChange: (w: boolean) => void }): ReactNode {
  return <div><h3>When all are at their limit</h3><div className="pace two" role="radiogroup" aria-label="When all are at their limit">{WAITS.map((w) => <button key={w.name} type="button" role="radio" aria-checked={w.on === value} onClick={() => w.on !== value && onChange(w.on)}><b>{w.name}</b><span>{w.text}</span></button>)}</div></div>
}

/** One group: who is in it, how it goes round, and what happens when nobody can answer. */
export function GroupPage({ g }: { g: Group }): ReactNode {
  const { now, set } = useGroup(g), [name, setName] = useState<string | null>(null)
  const list = useRef<HTMLUListElement>(null), focus = useRef<{ id: string; by: -1 | 1 } | null>(null)
  // A row that moved keeps the focus, so somebody with a keyboard can press again. At the end the other arrow has it.
  useLayoutEffect(() => {
    const f = focus.current
    if (!f) return
    focus.current = null
    const row = [...(list.current?.children ?? [])].find((r) => (r as HTMLElement).dataset['id'] === f.id), all = [...(row?.querySelectorAll<HTMLButtonElement>('.group-move button') ?? [])]
    ;(all[f.by < 0 ? 0 : 1]?.disabled ? all[f.by < 0 ? 1 : 0] : all[f.by < 0 ? 0 : 1])?.focus()
  })
  const rename = (): void => {
    if (name === null) return
    const t = name.trim()
    setName(null)
    if (!t) return notify('A group needs a name.')
    if (t !== now.name) set({ name: t })
  }
  const move = (id: string, by: -1 | 1): void => { focus.current = { id, by }; set({ members: moved(now.members, id, by) }) }
  const remove = (): void => void attempt(async () => { useApp.setState({ outside: await client.ask('groups.remove', { id: g.id }) }); useDrafts.setState({ [g.id]: undefined }); forgetGrids(); useApp.setState({ settings: await client.ask('settings.get') }); up() })
  // One that was just chosen is known to the service only after saving.
  const members = now.members.map((id) => ({ id, m: g.members.find((x) => x.modelId === id) }))
  return (
    <Page title={now.name} lead={<GroupLead g={g} />}>
      <div className="one group-page">
        <label className="group-name"><span>Name</span><input className="field" maxLength={60} value={name ?? now.name} onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
        <div>
          <div className="picker-head"><h3>Models</h3><Button small onClick={() => into(`${g.id}/add`)}>Add models</Button></div>
          {!members.length && <p className="soft">Nobody is in this group yet, so it can’t answer.</p>}
          <ul className="group-list" ref={list}>
            {members.map(({ id, m }, i) => (
              <li key={id} data-id={id}>
                <Member m={m} id={id} />
                <div className="group-acts">
                  {m && (m.state === 'resting' || m.state === 'stuck') && <Button small look="quiet" onClick={() => void attempt(async () => useApp.setState({ outside: await client.ask('groups.wake', { id: g.id, modelId: id }) }))}>Ask again</Button>}
                  {members.length > 1 && <span className="group-move"><IconButton icon="up" look="small" tip="Move up" tipAt="above" disabled={i === 0} onClick={() => move(id, -1)} /><IconButton icon="down" look="small" tip="Move down" tipAt="above" disabled={i === members.length - 1} onClick={() => move(id, 1)} /></span>}
                  <Button small look="quiet" onClick={() => set({ members: now.members.filter((x) => x !== id) })}>Take out</Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <Ways value={now.way} onChange={(way) => set({ way })} />
        <Waits value={now.waits} onChange={(waits) => set({ waits })} />
        <div className="model-actions"><Sure quiet label="Delete the group" yes="Delete" say="Delete this group? The connections and their keys stay." onYes={remove} /></div>
        <Unsaved g={g} />
      </div>
    </Page>
  )
}
const GroupLead = ({ g }: { g: Group }): ReactNode => `${groupLine(g, useClock())}.`

function Member({ m, id }: { m: GroupMember | undefined; id: string }): ReactNode {
  const now = useClock()
  if (!m) return <div><b>{id.replace(/^@[^/]+\//, '')}</b><p>Joins when you save.</p></div>
  const room = m.state === 'ready' ? roomOf(m, now) : ''
  return (
    <div>
      <b>{m.label}</b>
      <p>{placeName(m.connection, m.where)}{m.contextMax ? `, ${size(m.contextMax)} window` : ''}, {todayOf(m.today).replace(/^N/, 'n')}</p>
      <p className={m.state === 'stuck' || m.state === 'gone' ? 'failed' : m.state === 'ready' ? 'ready' : ''}>{stateOf(m, now)}</p>
      {room && <p>{room}</p>}
    </div>
  )
}

const MOST = 60
/** Every model of every connection, also those that aren't next to the message box. */
function Members({ chosen, onChange }: { chosen: string[]; onChange: (ids: string[]) => void }): ReactNode {
  const connections = useApp((s) => s.outside.connections), [all, setAll] = useState<ConnectedModel[] | null>(null), [failed, setFailed] = useState<string[]>([]), [find, setFind] = useState('')
  const asked = connections.map((c) => `${c.id} ${c.models} ${c.state}`).join()
  useEffect(() => {
    let on = true
    void Promise.all(connections.map((c) => client.ask('connections.models', { id: c.id }).then((l) => ({ c, l }), () => ({ c, l: null })))).then((r) => { if (on) { setAll(r.flatMap((x) => x.l ?? [])); setFailed(r.filter((x) => !x.l).map((x) => x.c.name)) } })
    return () => { on = false }
  }, [asked])
  if (!all) return <p className="soft">Looking at your models.</p>
  const nameOf = (m: ConnectedModel): string => placeName(connections.find((c) => c.id === m.connectionId)?.name ?? '', m.where)
  const words = find.toLowerCase().split(/\s+/).filter(Boolean), found = all.filter((m) => words.every((w) => `${m.label} ${m.name} ${nameOf(m)}`.toLowerCase().includes(w)))
  const shown = found.slice(0, MOST), open = shown.filter((m) => !chosen.includes(m.id))
  const add = (ids: string[]): void => { if (chosen.length + ids.length > FULL) return notify(`A group can hold ${FULL} models.`); onChange([...chosen, ...ids]) }
  return (
    <div className="picker group-pick">
      <div className="picker-head"><input className="field" type="search" placeholder={`Search ${all.length} models`} aria-label="Search all models of your connections" value={find} onChange={(e) => setFind(e.target.value)} />{open.length > 1 && <Button small look="quiet" onClick={() => add(open.map((m) => m.id))}>Take all {open.length} shown</Button>}</div>
      {shown.map((m, i) => (
        <div key={m.id}>
          {nameOf(m) !== (i > 0 ? nameOf(shown[i - 1]!) : '') && <h3>{nameOf(m)}</h3>}
          <div className="picker-row"><div><b>{m.label}</b><p>{m.contextMax ? `${size(m.contextMax)} window` : 'Window unknown'}{m.tools ? '' : ', can’t use tools, so only for chats'}{m.sees ? ', sees pictures' : ''}</p></div><Switch on={chosen.includes(m.id)} label={`${m.label} at ${nameOf(m)} in the group`} onChange={(on) => (on ? add([m.id]) : onChange(chosen.filter((x) => x !== m.id)))} /></div>
        </div>
      ))}
      {found.length > MOST && <p>{found.length - MOST} more. Search to find them.</p>}
      {!found.length && <p>{all.length ? 'No model has this name.' : 'None of your connections offers a model.'}</p>}
      {failed.length > 0 && <p className="failed">{failed.join(', ')} did not say which models there are.</p>}
    </div>
  )
}
export function AddMembers({ g }: { g: Group }): ReactNode {
  const { now, set } = useGroup(g)
  return <Page title={`Models for ${now.name}`} lead={now.members.length ? `${now.members.length === 1 ? 'One is' : `${now.members.length} are`} in the group.` : 'Choose who may answer.'}><Members chosen={now.members} onChange={(members) => set({ members })} /><Unsaved g={g} /></Page>
}

export function NewGroup(): ReactNode {
  const { groups } = useParts('outside').outside, [name, setName] = useState(() => freeName('My group', groups.map((g) => g.name))), [way, setWay] = useState<GroupWay>('turns'), [members, setMembers] = useState<string[]>([]), [busy, setBusy] = useState(false)
  const make = (e: FormEvent): void => {
    e.preventDefault()
    const asks: GroupsApi['groups.save']['in'] = { name: name.trim(), way, waits: true, members }, before = new Set(groups.map((g) => g.id))
    setBusy(true)
    void attempt(async () => { const outside = await client.ask('groups.save', asks); useApp.setState({ outside }); forgetGrids(); const made = outside.groups.find((g) => !before.has(g.id)); if (made) into(made.id); else up() }).finally(() => setBusy(false))
  }
  return (
    <Page title="New group" lead="It counts as one model everywhere in the app. When a model is at its limit or fails, the next one goes on with the same answer.">
      <form className="one group-page" onSubmit={make}>
        <label className="group-name"><span>Name</span><input className="field" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} /></label>
        <Ways value={way} onChange={setWay} />
        <div><h3>Models</h3><Members chosen={members} onChange={setMembers} /></div>
        <div className="group-save"><span className="soft">{members.length ? `${members.length === 1 ? 'One model' : `${members.length} models`} chosen` : 'Choose at least one model'}</span><Button type="submit" look="main" disabled={busy || !name.trim() || !members.length}>Make the group</Button></div>
      </form>
    </Page>
  )
}
