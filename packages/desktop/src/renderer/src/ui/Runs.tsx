import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import type { Message, Running, ToolCall } from '@app/shared'
import { aboutCommand } from '../lib/ask.ts'
import { putToChat } from '../lib/put.ts'
import { client } from '../lib/client.ts'
import { useSide } from '../lib/side.ts'
import { attempt, useApp } from '../lib/store.ts'
import { Button } from './basics.tsx'

const NONE: Message[] = [], SHOWN = 60
const ran = (c: ToolCall): boolean => c.tool === 'run_command' && c.state !== 'waiting' && c.state !== 'asking' && c.state !== 'refused' && typeof (c.input as { command?: unknown } | null)?.command === 'string'

/** What the AI runs in this chat, like one terminal. Servers have a tab of their own. The user's own terminal is somewhere else. */
export function Runs({ of }: { /** A server, or null for the commands. */ of: string | null }): ReactNode {
  const open = useApp((s) => s.open), read = useApp((s) => !s.open || !!s.messages[s.open]), messages = useApp((s) => (s.open ? s.messages[s.open] : undefined) ?? NONE), all = useSide((s) => s.runs)
  const calls = useMemo(() => messages.flatMap((m) => m.steps?.flatMap((s) => s.calls) ?? []).filter(ran), [messages])
  const mine = Object.values(all).filter((r) => r.sessionId === open), server = mine.find((r) => r.id === of && r.kind === 'stays'), asks = mine.findLast((r) => r.kind === 'asks')
  return (
    <section className="runs" aria-label="Terminal">
      {server && <div className="runs-acts">{server.state === 'ended' && !!server.code && <Button small look="quiet" onClick={() => putToChat(server.sessionId, aboutCommand(server.command, `ended with code ${server.code}`, server.text))}>Ask the AI</Button>}{server && <Button small look="quiet" onClick={() => stop(server)}>{server.state === 'ended' ? 'Close' : 'Stop'}</Button>}</div>}
      <Screen key={`${open} ${server?.id ?? ''}`}>
        {server ? <><Line folder={server.folder} command={server.command} /><pre>{server.text}</pre>{server.state === 'ended' && <p>It has ended{server.code === null ? '' : ` with code ${server.code}`}.</p>}</>
          : calls.length === 0 ? read && <p>What the AI runs in this chat shows here.</p>
            : <>{calls.length > SHOWN && <p>Earlier commands stand in the chat.</p>}{calls.slice(-SHOWN).map((c) => <Call key={c.id} call={c} run={all[c.id]?.kind === 'asks' ? all[c.id] : undefined} />)}</>}
      </Screen>
      {!server && asks && <Answer key={asks.id} run={asks} />}
    </section>
  )
}
const stop = (r: Running): void => void attempt(() => client.ask('runs.stop', { sessionId: r.sessionId, id: r.id }))

function Line({ folder, command }: { folder?: string | undefined; command: string }): ReactNode { return <pre className="runs-line"><span>{folder && folder !== '.' ? `${folder}> ` : '> '}</span>{command}</pre> }
function Call({ call, run }: { call: ToolCall; run: Running | undefined }): ReactNode {
  const live = useApp((s) => s.live[call.id])
  return <><Line folder={call.folder} command={(call.input as { command: string }).command} /><pre>{call.output || run?.text || live}</pre></>
}

/** Stays at the end while something comes, unless the user has scrolled up. */
function Screen({ children }: { children: ReactNode }): ReactNode {
  const box = useRef<HTMLDivElement>(null), inner = useRef<HTMLDivElement>(null), end = useRef(true)
  useLayoutEffect(() => {
    const down = (): void => { const b = box.current; if (b && end.current) b.scrollTop = b.scrollHeight }
    const sizes = new ResizeObserver(down)
    sizes.observe(inner.current!); sizes.observe(box.current!)
    down()
    return () => sizes.disconnect()
  }, [])
  return <div className="runs-screen" ref={box} tabIndex={0} onScroll={(e) => { const b = e.currentTarget; end.current = b.scrollHeight - b.scrollTop - b.clientHeight < 24 }}><div ref={inner}>{children}</div></div>
}

/** One line for the program that asks. It is kept nowhere. */
function Answer({ run }: { run: Running }): ReactNode {
  const [text, setText] = useState(''), secret = /(pass(word|phrase|code)?|passwort|token|secret|pin|key|mot de passe)\b[^\n]*$/i.test(run.text.trimEnd())
  const send = (): void => void attempt(async () => { await client.ask('runs.answer', { sessionId: run.sessionId, id: run.id, text }); setText('') })
  return (
    <form className="runs-answer" onSubmit={(e) => { e.preventDefault(); send() }}>
      <input className="field" type={secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} aria-label="Your answer to the command" placeholder={run.state === 'waits' ? 'It waits for your answer' : 'Answer the command'} value={text} onChange={(e) => setText(e.target.value)} />
      <Button small type="submit">Send</Button>
      <Button small look="quiet" onClick={() => stop(run)}>Stop</Button>
    </form>
  )
}
