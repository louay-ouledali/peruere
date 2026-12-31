import { useEffect, useState, type ReactNode } from 'react'
import { motion } from 'motion/react'
import { programName, type ControlStatus, type Message, type Session } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Button, Row, Sure } from '../ui/basics.tsx'

const ON_PAGES = new Set(['open', 'open_tabs', 'download', 'look', 'press', 'type', 'keys', 'scroll', 'wait', 'picture', 'click_at'])
export const usesPages = (m: Message): boolean => !!m.steps?.some((s) => s.calls.some((c) => ON_PAGES.has(c.tool) && c.state === 'done' && /^t\d+[, ]/m.test(c.output)))

const placeOf = (key: string): string => (key.startsWith('site:') ? key.slice(5) : programName(key.replace(/^program:/, '')))
/** What a lasting permission means, in words. */
export function meaning(key: string): string {
  const [, kind, rest] = /^(\w+):(.*)$/.exec(key) ?? []
  if (kind === 'site') return `Use ${rest}`
  if (kind === 'program') return `Use ${programName(rest!)}`
  if (kind === 'start') return `Start ${programName(rest!)}`
  if (kind === 'press') return `Press buttons on ${placeOf(rest!)} that the app doesn't know`
  if (kind === 'click') return `Click on ${placeOf(rest!)} where the app can't tell what is there`
  if (kind === 'keys') return `Save with the keyboard on ${placeOf(rest!.replace(/^save:/, ''))}`
  return key
}
export function Agreed({ keys }: { keys: string[] }): ReactNode {
  const what = keys.map(meaning).join(', ')
  return <p className="soft">Your yes means: {what.charAt(0).toLowerCase() + what.slice(1)}. Anything that pays, sends, deletes or agrees to something is still asked every time.</p>
}

/** The picture the AI looked at. */
export function Seen({ id }: { id: string }): ReactNode {
  const [src, setSrc] = useState<string | null>(null)
  const [gone, setGone] = useState(false)
  useEffect(() => { client.ask('pictures.get', { id }).then((p) => setSrc(`data:${p.type};base64,${p.data}`), () => setGone(true)) }, [id])
  return src ? <img className="seen" src={src} alt="What the AI saw" /> : gone ? <p className="soft output">This picture is gone.</p> : null
}

/** What is missing on this computer for pages and programs. Empty when all is there. */
export function useMissing(): string {
  const control = useApp((s) => s.control)
  if (!control) return ''
  return [control.browser.found.length || control.browser.beside ? '' : 'No browser was found. Install Chrome, Edge, Brave or Chromium to use pages.', control.programs.works ? '' : control.programs.why].filter(Boolean).join(' ')
}

/** The user took the mouse, so the AI waits. */
export function PausedCard({ session }: { session: Session }): ReactNode {
  const control = useApp((s) => s.control)
  if (control?.state !== 'paused' || control.sessionId !== session.id) return null
  return (
    <motion.section className="ask" aria-label="Paused" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.18 }}>
      <h2>You have the mouse, so the AI waits</h2>
      <p>Next it would: {control.doing}. Take your time.</p>
      <div className="ask-row"><Button look="main" onClick={() => void attempt(() => client.ask('control.resume'))}>Carry on</Button><Button onClick={() => void attempt(() => client.ask('chat.stop', { sessionId: session.id }))}>Stop</Button></div>
    </motion.section>
  )
}

export function BrowserSettings(): ReactNode {
  const control = useApp((s) => s.control)
  const [busy, setBusy] = useState(false)
  useEffect(() => { void attempt(async () => useApp.setState({ control: await client.ask('control.status') })) }, [])
  if (!control) return null
  const { found, chosen, used, open, beside } = control.browser
  const run = (what: () => Promise<ControlStatus>): void => { setBusy(true); void attempt(async () => useApp.setState({ control: await what() })).finally(() => { setBusy(false) }) }
  return (
    <>
      {beside && <><Row title="The AI’s browser" text="Its pages lie beside the chat. It never sees your own tabs or sign-ins, but it can act as you on sites where you sign in there, so choose them with care." />{used && <Row title="Forget everything in it" text="Deletes its sign-ins, cookies and history. Your own browser is not touched."><Sure label="Forget" yes="Forget it for good" disabled={busy} onYes={() => run(() => client.ask('control.browser.forget'))} /></Row>}</>}
      {beside ? (found.length > 1 && <Row title="The browser with a window of its own" text="For sites that refuse a sign-in beside the chat, and for work while this window is closed."><select className="field" aria-label="Browser" disabled={busy} value={chosen ?? ''} onChange={(e) => run(() => client.ask('control.browser.choose', { id: e.target.value }))}>{found.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Row>) : found.length === 0 ? <Row title="No browser found" text="Install Chrome, Edge, Brave or Chromium, then start the app again." /> : (
        <>
          <Row title="The AI’s browser" text="A window of its own. It never sees your tabs or sign-ins.">{found.length > 1 ? <select className="field" aria-label="Browser" disabled={busy} value={chosen ?? ''} onChange={(e) => run(() => client.ask('control.browser.choose', { id: e.target.value }))}>{found.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select> : <b>{found[0]!.name}</b>}</Row>
          <Row title="Sign in for it" text="Sign in there to the sites it should use for you. It can then act there as you, so choose them with care."><Button small disabled={busy} onClick={() => run(() => client.ask('control.browser.open'))}>{open ? 'Show it' : 'Open it'}</Button></Row>
          {used && <Row title="Forget everything in it" text="Deletes its sign-ins, cookies and history. Your own browser is not touched."><Sure label="Forget" yes="Forget it for good" disabled={busy} onYes={() => run(() => client.ask('control.browser.forget'))} /></Row>}
        </>
      )}
      {!control.programs.works && <Row title="Programs" text={control.programs.why} />}
    </>
  )
}
