import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import type { AccountCard, AccountDeed, AccountModel, Accounts, Api, GitHubLogin, Session, ToolCall } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt } from '../lib/store.ts'
import { Button, Page, Row } from '../ui/basics.tsx'
import { Ways } from '../ui/Shown.tsx'
import { EFFORT } from '../ui/LockGrid.tsx'

const TITLE: Record<AccountDeed, string> = { send: 'Send this?', publish: 'Publish this?', share: 'Share this?', change: 'Change this?', delete: 'Delete this?' }
const DEED: Record<AccountDeed, string> = { send: 'send', publish: 'publish', share: 'share things', change: 'change things', delete: 'delete' }

/** The command with the parts the app noticed marked in it. */
function Marked({ text, marks }: { text: string; marks: string[] }): ReactNode {
  const parts = useMemo(() => {
    const out: { text: string; hit: boolean }[] = []
    for (let at = 0; at < text.length;) {
      const next = marks.map((m) => ({ m, i: text.indexOf(m, at) })).filter((x) => x.i >= 0).sort((a, b) => a.i - b.i || b.m.length - a.m.length)[0]
      if (!next) { out.push({ text: text.slice(at), hit: false }); break }
      if (next.i > at) out.push({ text: text.slice(at, next.i), hit: false })
      out.push({ text: next.m, hit: true })
      at = next.i + next.m.length
    }
    return out
  }, [text, marks])
  return <pre>{parts.map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))}</pre>
}

/** The question before a step in an account: what will happen, where, who sees it, and what the app noticed. */
export function AccountAsk({ session, call, card }: { session: Session; call: ToolCall; card: AccountCard }): ReactNode {
  const command = (call.input as { command?: string } | null)?.command, [text, setText] = useState(command ?? ''), [edits, setEdits] = useState(false), [note, setNote] = useState(''), [sent, setSent] = useState(false)
  const marks = useMemo(() => card.notes.flatMap((n) => (n.mark ? [n.mark] : [])), [card])
  const answer = (decision: 'once' | 'always' | 'no', more: { hand?: string } = {}): void => {
    setSent(true)
    void attempt(() => client.ask('tools.answer', { sessionId: session.id, callId: call.id, decision, ...(decision === 'no' && note.trim() ? { note: note.trim() } : {}), ...(decision !== 'no' && !more.hand && edits && text.trim() && text !== command ? { command: text.trim() } : {}), ...more }).catch((e: unknown) => { setSent(false); throw e }))
  }
  return (
    <motion.section className="ask" aria-label="Question" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.18 }}>
      <h2>{TITLE[card.deed]}</h2>
      <p className="ask-turn">{card.what}</p>
      {command !== undefined && (edits ? <textarea className="ask-edit" aria-label="The command" rows={Math.min(8, text.split('\n').length + 1)} value={text} disabled={sent} spellCheck={false} onChange={(e) => setText(e.target.value)} /> : <Marked text={command} marks={marks} />)}
      {call.folder && <p>It runs in the folder {call.folder}.</p>}
      {card.words && <pre className="ask-words">{card.words}</pre>}
      {(card.where || card.seen) && <p>{[card.where && `Where: ${card.where}.`, card.seen && `Who can see it: ${card.seen}.`].filter(Boolean).join(' ')}</p>}
      {card.notes.length > 0 && <ul className="ask-notes">{card.notes.map((n) => <li key={n.text}>{n.text}</li>)}</ul>}
      {call.why && <p>{call.why}</p>}
      {card.model.wrong && <p className="soft">{card.model.name} made mistakes with steps like this in our test.</p>}
      {card.files && <details><summary>{card.files.names.length + (card.files.more ?? 0)} {card.files.names.length + (card.files.more ?? 0) === 1 ? 'file goes' : 'files go'} along</summary><p className="soft">{card.files.names.join(', ')}{card.files.more ? ` and ${card.files.more} more` : ''}</p></details>}
      {card.final && <p className="soft">This is asked every time, whichever model does it.</p>}
      <div className="ask-row">
        <Button look="main" disabled={sent} onClick={() => answer('once')}>Do it</Button>
        {command !== undefined && !edits && <Button disabled={sent} onClick={() => setEdits(true)}>Change</Button>}
        <Button disabled={sent} onClick={() => answer('no')}>Don’t</Button>
        {card.other && <Button disabled={sent} onClick={() => answer('once', { hand: card.other!.modelId })}>Let {card.other.name} do it</Button>}
        <input value={note} disabled={sent} placeholder="If not: what should it do instead?" aria-label="What should it do instead" onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && note.trim()) answer('no') }} />
      </div>
      {call.always && !edits && <button type="button" className="link" disabled={sent} onClick={() => answer('always')}>Do it, and let {card.model.name} {DEED[card.deed]} at {card.at} without asking from now on</button>}
    </motion.section>
  )
}

export function useAccounts(): [Accounts | null, (a: Accounts) => void] {
  const [all, set] = useState<Accounts | null>(null)
  useEffect(() => { void client.ask('accounts.get').then(set, () => {}); return client.on('accounts', set) }, [])
  return [all, set]
}
const CLASS: Record<AccountModel['class'], string> = { free: 'Can use accounts by itself.', asks: 'Needs your yes.', new: 'Not tested yet, so it needs your yes.' }
function said(m: AccountModel): string {
  const r = m.result
  return [CLASS[m.class], r && r.tried > 0 && `${r.right} of ${r.tried} right, ${r.wrong} wrong ${r.wrong === 1 ? 'step' : 'steps'}, ${r.needless} needless ${r.needless === 1 ? 'question' : 'questions'}.`, m.part && `The test is not finished: ${m.part.done} of ${m.part.of}.`, `Thinking: ${EFFORT[m.effort as keyof typeof EFFORT]?.name ?? m.effort}.`].filter(Boolean).join(' ')
}
/** Which models may use the user's accounts by themselves. */
/** Three ways to sign in, and none is needed for what is public. */
function GitHub({ g, set }: { g: GitHubLogin; set: (a: Accounts) => void }): ReactNode {
  const [key, setKey] = useState<string | null>(null), [busy, setBusy] = useState(false)
  const go = (i: Api['github.login']['in']): void => { setBusy(true); void attempt(async () => { set(await client.ask('github.login', i)); setKey(null) }).finally(() => setBusy(false)) }
  const state = g.way === 'gh' ? (g.gone ? 'It used the sign-in of gh, but gh is not signed in any more.' : 'Uses the sign-in of gh. The key stays with gh.') : g.way === 'key' ? `Signed in${g.name ? ` as ${g.name}` : ''}. The key is kept hidden on this computer.` : 'Not signed in. Everything public can be read without it, 60 questions an hour. Publishing and searching in code need it.'
  return (
    <>
      <h2 className="part">GitHub</h2>
      <Row title={g.way === 'none' ? 'Sign in' : 'Signed in'} text={state}>{g.way !== 'none' && <Button small disabled={busy} onClick={() => go({ way: 'none' })}>Sign out</Button>}</Row>
      {g.way === 'none' && !g.code && key === null && !busy && <Ways all={[
        g.gh && { icon: 'terminal', title: 'Use gh', text: 'You are signed in there already.', go: () => go({ way: 'gh' }) },
        g.codes && { icon: 'eye', title: 'With a code, only to read', text: 'You type a short code on github.com.', go: () => go({ way: 'code', publish: false }) },
        g.codes && { icon: 'send', title: 'With a code, to publish', text: 'The same, and it may send and change things.', go: () => go({ way: 'code', publish: true }) },
        { icon: 'key', title: 'With a key', text: 'One you made at GitHub yourself.', go: () => setKey('') },
      ]} />}
      {g.code && <p>Open <a href={g.code.address} target="_blank" rel="noreferrer">github.com/login/device</a> and type in <b>{g.code.user}</b>. This page changes by itself when that is done.</p>}
      {g.code && <Button small onClick={() => go({ way: 'none' })}>Stop</Button>}
      {g.why && <p className="failed">{g.why}</p>}
      {key !== null && g.way === 'none' && (
        <form className="ask-row" onSubmit={(e) => { e.preventDefault(); if (key.trim()) go({ way: 'key', key: key.trim() }) }}>
          <input type="password" autoComplete="off" autoFocus value={key} disabled={busy} placeholder="ghp_ or github_pat_" aria-label="Key of GitHub" onChange={(e) => setKey(e.target.value)} />
          <Button small look="main" disabled={busy || !key.trim()} type="submit">Sign in</Button>
          <Button small look="quiet" onClick={() => setKey(null)}>Not now</Button>
        </form>
      )}
    </>
  )
}
/** One model and whether it may act in the accounts by itself. */
export function AccountRow({ m, all, set, title }: { m: AccountModel; all: Accounts; set: (a: Accounts) => void; title?: string }): ReactNode {
  const [sure, setSure] = useState(false), { exam } = all, begin = (): void => { setSure(false); void attempt(async () => set(await client.ask('accounts.exam', { modelId: m.modelId }))) }
  return (
    <Row title={title ?? m.name} text={exam?.modelId === m.modelId ? `Being tested: ${exam.done} of ${exam.of}.` : sure ? `The test sends ${m.part ? m.part.of - m.part.done : 90} short made-up tasks to where this model runs. That can cost money.` : said(m)}>
      {exam?.modelId === m.modelId ? <Button small onClick={() => void attempt(async () => set(await client.ask('accounts.stop')))}>Stop</Button>
        : sure ? <><Button small look="main" onClick={begin}>Start the test</Button><Button small look="quiet" onClick={() => setSure(false)}>Not now</Button></>
          : m.class === 'new' && <Button small disabled={!!exam} onClick={() => (m.elsewhere ? setSure(true) : begin())}>{m.part ? 'Go on with the test' : 'Test it'}</Button>}
    </Row>
  )
}
export function AccountsPage(): ReactNode {
  const [all, set] = useAccounts()
  if (!all) return null
  const { models, allowed } = all
  return (
    <Page title="Your accounts" lead="A model may change your accounts by itself only when it made no wrong step in the app’s test. All others show you each step first. Deleting for good and making something public is always asked.">
      <h2 className="part">Models</h2>
      {models.map((m) => <AccountRow key={m.modelId} m={m} all={all} set={set} />)}
      {!models.length && <p className="soft">There is no model yet.</p>}
      <GitHub g={all.github} set={set} />
      <h2 className="part">Allowed by you</h2>
      {allowed.map((a) => <Row key={a.key} title={`${a.name} may ${DEED[a.deed]} at ${a.at} without asking`}><Button small onClick={() => void attempt(async () => set(await client.ask('accounts.forget', { key: a.key })))}>Ask again</Button></Row>)}
      {!allowed.length && <p className="soft">Nothing yet. When a question comes, you can say so there.</p>}
    </Page>
  )
}
