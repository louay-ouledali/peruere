import { useEffect, useState, type ReactNode } from 'react'
import { BRAND, type SharedChat, type TeamCard, type TeamInvitation, type TeamPerson, type TeamView, type TrialMerge } from '@app/shared'
import { client } from '../lib/client.ts'
import { copyText } from '../lib/copy.ts'
import { when } from '../lib/format.ts'
import { folderName } from '../lib/project.ts'
import { attempt, into, openFolder, up, useApp, ways, useParts } from '../lib/store.ts'
import { Button, Choice, Page, Row, Sure, Switch } from '../ui/basics.tsx'
import { Icon } from '../ui/Icons.tsx'
import { Ways } from '../ui/Shown.tsx'
import { Tiles } from '../ui/Tiles.tsx'
import { ClashCard, few, keep, openIn, useRun, type Run } from './TeamNote.tsx'

type Team = NonNullable<TeamView['team']>
/** People who work on the same project, each with their own computer and AI. */
export function TeamPage(): ReactNode {
  const { sessions, open, teams, connected, deep } = useParts('sessions', 'open', 'teams', 'connected', 'deep')
  const folders = [...new Set(sessions.flatMap((s) => (s.folder ? [s.folder] : [])))].slice(0, 12)
  const [chosen, setChosen] = useState<string | null>(() => sessions.find((s) => s.id === open)?.folder ?? null)
  const [top, setTop] = useState<string | null>(null)
  const folder = chosen && folders.includes(chosen) ? chosen : folders[0]
  // While the page is open, the app looks at the Git place about once a minute.
  useEffect(() => {
    if (!folder || !connected) return
    let here = true
    const look = (): void => void attempt(async () => { const v = await client.ask('team.look', { folder }); if (here) { keep(v); setTop(v.folder) } })
    setTop(null); look()
    const timer = setInterval(look, 60_000)
    return () => { here = false; clearInterval(timer) }
  }, [folder, connected])
  const view = top ? teams[top] : undefined
  return (
    <Page title={deep ? 'What you share' : undefined} lead={deep ? undefined : 'Several people on one project. Their AIs tell each other what they work on.'}>
      {!folder && <Row title="Open a project first" text="A team belongs to a project folder with a shared Git place, such as a repository at GitHub or GitLab.">{ways.door && <Button look="main" onClick={() => void openFolder()}>Open folder</Button>}</Row>}
      {folder && !deep && folders.length > 1 && <Row title="Project" text={folder}><select className="field" aria-label="Project" value={folder} onChange={(e) => setChosen(e.target.value)}>{folders.map((f) => <option key={f} value={f}>{folderName(f)}</option>)}</select></Row>}
      {view && (view.team ? <Inside view={view} team={view.team} /> : view.problem ? <p className="team-problem">{view.problem}</p> : <Begin key={view.folder} view={view} />)}
    </Page>
  )
}

function Begin({ view }: { view: TeamView }): ReactNode {
  const [way, setWay] = useState<'start' | 'join'>('start'), [name, setName] = useState(view.suggested.name), [team, setTeam] = useState(folderName(view.folder)), [link, setLink] = useState('')
  const [place, setPlace] = useState(view.places.find((p) => p.name === 'origin')?.name ?? view.places[0]?.name ?? ''), [code, setCode] = useState(false), [from, setFrom] = useState<TeamInvitation | null>(null)
  const [busy, run] = useRun()
  useEffect(() => { setFrom(null); if (link.trim().length < 40) return; let here = true; client.ask('team.read', { link }).then((i) => { if (here) setFrom(i) }, () => {}); return () => { here = false } }, [link])
  const viewer = way === 'join' && from?.role === 'viewer', at = view.places.find((p) => p.name === place), ready = !!name.trim() && !!place && (way === 'start' ? !!team.trim() : !!from)
  const go = (): void => void run(() => (way === 'start' ? client.ask('team.start', { folder: view.folder, team, name, place, code }) : client.ask('team.join', { folder: view.folder, link, name, place, code: code && !viewer })))
  return (
    <>
      <div className="team-way"><Tiles name="How you begin" kind="pick" wide={150} all={[{ id: 'start', icon: 'plus', name: 'Start a team', say: 'You invite the others.', on: way === 'start', act: () => setWay('start') }, { id: 'join', icon: 'people', name: 'Join with a link', say: 'Somebody has invited you.', on: way === 'join', act: () => setWay('join') }]} /></div>
      {way === 'join' && <Row title="Invitation" text={from ? `To the team “${from.team}”, from ${from.from}. You can ${from.role === 'viewer' ? 'read along' : 'work with them'}. Good until ${new Date(from.until).toLocaleDateString()}.` : link.trim() ? 'This is not a complete invitation. Copy the whole link again.' : 'Paste the link you got.'}><input className="field" value={link} aria-label="Invitation link" placeholder={`${BRAND.id}-team:`} onChange={(e) => setLink(e.target.value)} /></Row>}
      {way === 'start' && <Row title="Name of the team"><input className="field" value={team} maxLength={60} aria-label="Name of the team" onChange={(e) => setTeam(e.target.value)} /></Row>}
      <Row title="Your name" text="Teammates see it next to your work."><input className="field" value={name} maxLength={40} aria-label="Your name" onChange={(e) => setName(e.target.value)} /></Row>
      <Row title="Git place" text={at?.address}>{view.places.length > 1 && <Choice name="team-place" value={place} onChange={setPlace} options={view.places.slice(0, 4).map((p) => ({ value: p.name, label: p.name }))} />}</Row>
      {!viewer && <Row title="Share changed files too" text={CODE}><Switch label="Share changed files too" on={code} onChange={setCode} /></Row>}
      <section className="block">
        <h2>{way === 'start' ? 'What starts now' : 'What happens when you join'}</h2>
        <div className="owns">
          <section><h3>{viewer ? 'You see' : 'The others see'}</h3><ul>{(viewer ? [['people', 'Who works on what']] as const : [['person', 'Your name'], ['list', 'A short card for each work in this project: goal, files, shared parts, model'], ...(code ? [['folder', 'The files your AI changed'] as const] : [])] as const).map(([i, t]) => <li key={t}><Icon name={i} />{t}</li>)}</ul></section>
          <section><h3>Stays here</h3><ul><li><Icon name="chat" />Your chats, unless you share one</li><li><Icon name="key" />Your sign-in. It uses your own Git</li>{viewer && <li><Icon name="folder" />All your own work</li>}</ul></section>
        </div>
        {!viewer && <p className="soft">Everybody who can read this repository can read the cards.</p>}
        <Button look="main" disabled={!ready || busy} onClick={go}>{busy ? 'One moment' : way === 'start' ? 'Start the team' : 'Join the team'}</Button>
      </section>
    </>
  )
}
const CODE = 'The files your AI changed, together with commits you haven’t pushed yet. Then the app can see early whether your work and theirs fit together. Files that may hold keys stay here.'
const ROLE = { owner: 'Owner', member: 'Member', viewer: 'Viewer' }

function Inside({ view, team }: { view: TeamView; team: Team }): ReactNode {
  const [busy, run] = useRun(), { folder } = view, owner = team.role === 'owner', writes = team.role !== 'viewer' && !team.removed
  const [link, setLink] = useState<{ link: string; until: string; role: string } | null>(null), [sure, setSure] = useState<string | null>(null), [branch, setBranch] = useState(''), [chat, setChat] = useState<SharedChat | null>(null), [stuck, setStuck] = useState(false)
  const invite = (role: 'member' | 'viewer'): void => void attempt(async () => { setLink({ ...await client.ask('team.invite', { folder, role }), role }) })
  const waits = openIn(team.clashes), deep = useApp((s) => s.deep)
  const leave = async (anyway: boolean): Promise<void> => { setSure(null); setStuck(false); try { keep(await client.ask('team.leave', { folder, ...(anyway ? { anyway } : {}) })); up() } catch (e) { setStuck(true); void attempt(() => Promise.reject(e as Error)) } }
  if (deep === 'share') return (
    <>
        {writes && <Row title="Changed files" text={CODE}><Switch label="Share changed files" on={team.code} onChange={(on) => { if (!busy) void run(() => client.ask('team.set', { folder, code: on })) }} /></Row>}
        {team.codeProblem && <p className="failed">Your files could not be shared. {team.codeProblem}</p>}
        {team.kept.length > 0 && <p className="soft">These changed files stayed here, because they may hold keys, are very large, or Git ignores them: {few(team.kept, 6)}</p>}
        <p className="soft">What is taken back goes away at the Git place. Copies that teammates already have stay with them. The roles here hold inside the app. Who can really write to the repository is decided at the Git place.</p>
        {sure === 'leave' ? <div className="ask-row"><Button look="danger" onClick={() => void leave(false)}>Leave for sure</Button><Button onClick={() => setSure(null)}>Stay</Button>{owner && <span className="soft">Without you nobody can invite or remove people any more.</span>}</div>
          : stuck ? <div className="ask-row"><Button look="danger" onClick={() => void leave(true)}>Leave anyway</Button><Button onClick={() => setStuck(false)}>Stay</Button><span className="soft">Your last cards stay at the Git place then.</span></div>
          : <Button small onClick={() => setSure('leave')}>Leave the team</Button>}
    </>
  )
  if (chat) return (
    <section className="block"><Row title={chat.goal} text={`Shared by ${chat.from}, as it was then.`}><Button small onClick={() => setChat(null)}>Back to the team</Button></Row>
      <div className="team-chat">{chat.lines.map((l, i) => <div key={i}><h3>{l.who === 'person' ? chat.from : 'Their AI'}</h3><p>{l.text}</p></div>)}</div>
    </section>
  )
  return (
    <>
      <Row title={team.name} text={team.removed ? 'The owner took you out of this team. You see its last state, and nothing goes out from here.' : team.sync.problem ?? (team.sync.busy ? 'Looking at the Git place' : team.sync.at ? `Up to date, ${when(team.sync.at).toLowerCase()}` : 'Not looked at since the start')}><Button small disabled={busy || team.sync.busy} onClick={() => void run(() => client.ask('team.sync', { folder }))}>Look now</Button></Row>
      {writes && view.branch && view.branch === view.main && <Row title={`You work on ${view.branch} directly`} text="Everybody starts from this branch. With a branch of your own nobody gets in your way. Your changes so far come along."><input className="field short" value={branch} placeholder="my-work" aria-label="Name of your branch" onChange={(e) => setBranch(e.target.value)} /><Button small disabled={busy || !branch.trim()} onClick={() => void run(() => client.ask('team.branch', { folder, name: branch }))}>Make it</Button></Row>}
      {waits.map((c) => <ClashCard key={c.key + c.sessionId} clash={c} link />)}

      <section className="block">
        <h2>Who works on what</h2>
        {team.people.map((p) => <Person key={p.id} p={p} owner={owner} busy={busy} run={run} folder={folder} onChat={(card) => void attempt(async () => setChat(await client.ask('team.chat', { folder, person: p.id, card })))} />)}
        {owner && <div className="ask-row"><Button look={team.people.length > 1 ? 'plain' : 'main'} onClick={() => invite('member')}>Invite someone</Button><Button onClick={() => invite('viewer')}>Invite to read along</Button></div>}
        {link && <div className="team-link"><textarea readOnly rows={3} value={link.link} aria-label="Invitation link" onFocus={(e) => e.currentTarget.select()} /><p className="soft">Send it only to {link.role === 'viewer' ? 'people who may read along' : 'people you want in the team'}: whoever holds this link can join until {new Date(link.until).toLocaleDateString()}. They also need the project and access to its Git place.</p><Button small onClick={() => void attempt(async () => { await copyText(link.link); setLink(null) })}>Copy and close</Button></div>}
      </section>

      {writes && <section className="block">
        <h2>Does it fit together?</h2>
        {!team.trials.length && <p className="soft">{team.code ? 'Nothing to compare yet. It needs changed files from you and from a teammate who shares theirs.' : 'You don’t share changed files, so the app can’t try to merge your work with theirs.'}</p>}
        {team.trials.map((t) => <Trial key={`${t.sessionId} ${t.card}`} t={t} folder={folder} command={team.command ?? ''} run={run} />)}
      </section>}

      <Ways all={[{ title: 'What you share', icon: 'people', text: `${team.code && writes ? 'Your cards and changed files' : writes ? 'Your cards, no files' : 'Nothing, you read along'}. You can also leave the team here.`, go: () => into('share') }]} />
    </>
  )
}

function Person({ p, owner, busy, run, folder, onChat }: { p: TeamPerson; owner: boolean; busy: boolean; run: Run; folder: string; onChat: (card: string) => void }): ReactNode {
  const role = (r: 'member' | 'viewer' | null): void => { void run(() => client.ask('team.role', { folder, person: p.id, role: r })) }
  return (
    <div className="team-person">
      <Row title={p.me ? `${p.name}, you` : p.name} text={`${ROLE[p.role]}${p.me ? '' : `, last sign ${when(p.at).toLowerCase()}`}`}>
        {owner && !p.me && <><Button small disabled={busy} onClick={() => role(p.role === 'viewer' ? 'member' : 'viewer')}>{p.role === 'viewer' ? 'Let them work' : 'Only let them read'}</Button><Sure label="Remove" yes="Remove for sure" disabled={busy} onYes={() => role(null)} /></>}
      </Row>
      {p.cards.map((c) => <Card key={c.id} c={c} me={p.me} busy={busy} run={run} onChat={() => onChat(c.id)} />)}
      {!p.cards.length && p.role !== 'viewer' && <p className="soft">Nothing right now.</p>}
    </div>
  )
}
const STATE = { working: 'Working', resting: 'Paused', done: 'Done' }
function Card({ c, me, busy, run, onChat }: { c: TeamCard; me: boolean; busy: boolean; run: Run; onChat: () => void }): ReactNode {
  const id = useApp((s) => (me ? Object.values(s.teams).flatMap((v) => v.team?.mine ?? []).find((m) => m.card === c.id)?.sessionId : undefined))
  return (
    <div className="team-card">
      <h3>{c.goal}</h3>
      <p>{STATE[c.state]}, {when(c.at).toLowerCase()}{c.ai && `, with ${c.ai}`}{c.code && ', files shared'}</p>
      {c.files.length > 0 && <p className="path">{few(c.files, 5)}</p>}
      {c.parts.map((x, i) => <p key={i}>{x.how === 'changes' ? 'Changes' : 'Relies on'} <b>{x.name}</b>{x.change && `: ${x.change}`}</p>)}
      <div className="ask-row">
        {!me && c.chat && <Button small onClick={onChat}>Read their chat</Button>}
        {id && <Button small onClick={() => void attempt(() => ways.open(id))}>Open the chat</Button>}
        {id && c.state !== 'done' && <><Button small disabled={busy} onClick={() => void run(() => client.ask('team.finish', { sessionId: id }))}>It is finished</Button><Button small disabled={busy} onClick={() => void run(() => client.ask('team.share', { sessionId: id, on: !c.chat }))}>{c.chat ? 'Stop sharing the chat' : 'Share this chat'}</Button></>}
      </div>
    </div>
  )
}

function Trial({ t, folder, command: usual, run }: { t: TrialMerge; folder: string; command: string; run: Run }): ReactNode {
  const [asking, setAsking] = useState(false), [command, setCommand] = useState(usual), going = t.tests?.state === 'running'
  const say = t.state === 'clean' ? 'Git can put your changes and theirs together. Whether it works, only tests can tell.' : t.state === 'clash' ? `You both changed the same lines in ${few(t.files)}.` : t.why
  return (
    <div className="team-person">
      <Row title={`${t.person}: ${t.goal}`} text={<span className={t.state === 'clash' ? 'failed' : ''}>{say}</span>}>
        {going ? <Button small onClick={() => void run(() => client.ask('team.test.stop', { folder }))}>Stop the tests</Button> : t.state === 'clean' && !asking && <Button small onClick={() => setAsking(true)}>Run the tests</Button>}
      </Row>
      {asking && !going && (
        <section className="ask" aria-label="Question">
          <h2>Run code from {t.person}?</h2>
          <p>The tests run on a merged copy in a folder of its own, which is deleted afterwards. But this code was written by {t.person} and their AI, and while it runs it can do on your computer whatever you can do. Say yes only if you trust them.</p>
          <input className="field wide" value={command} placeholder="For example npm test" aria-label="Command that runs the tests" onChange={(e) => setCommand(e.target.value)} />
          <div className="ask-row"><Button look="main" disabled={!command.trim()} onClick={() => { setAsking(false); void run(() => client.ask('team.test', { folder, card: t.card, sessionId: t.sessionId, command })) }}>Run it once</Button><Button onClick={() => setAsking(false)}>No</Button></div>
        </section>
      )}
      {t.tests && <><p className={t.tests.state === 'failed' ? 'failed' : 'soft'}>{going ? `Running ${t.tests.command}` : t.tests.state === 'passed' ? 'The tests passed on the merged copy.' : 'The tests failed on the merged copy.'}</p>{t.tests.output && <pre className="output">{t.tests.output}</pre>}</>}
    </div>
  )
}
