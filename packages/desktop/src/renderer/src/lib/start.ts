import { useEffect, useState } from 'react'
import { addressIn, type Running, type Session, type StartWay } from '@app/shared'
import { aboutCommand } from './ask.ts'
import { putToChat } from './put.ts'
import { client } from './client.ts'
import { wrong } from './format.ts'
import { hasSide, openSide, useSide } from './side.ts'
import { attempt, notify, useApp } from './store.ts'

/** Opens it beside the chat, when that chat is still the one on the screen. */
const show = async (sessionId: string, address: string): Promise<void> => { if (useApp.getState().open !== sessionId) return; if (await window.bridge.side!.open(address)) openSide('browser'); else notify('This could not be opened.') }
export const openRun = (r: Running): void => { const at = addressIn(r.text); if (at) void attempt(() => show(r.sessionId, at)); else openSide('terminal') }
/** Some programs name their address only after they have built everything. */
function whenItSaysWhere(sessionId: string, id: string): void {
  const end = (): void => { stop(); clearTimeout(late) }, look = (): void => { const r = useSide.getState().runs[id], at = r && addressIn(r.text); if (at) { end(); void attempt(() => show(sessionId, at)) } else if (r?.state === 'ended') end() }
  const stop = useSide.subscribe(look), late = setTimeout(end, 120_000)
  // It may have said so already, and some programs say nothing after that.
  look()
}
/** Starts the project and shows it, once it says where. Without its packages the AI is asked to get them, because that is a download. */
export async function startProject(sessionId: string, way: StartWay): Promise<void> {
  if (way.lacks) { putToChat(sessionId, 'Install the packages of this project, then start it.'); return }
  let r
  try { r = await client.ask('project.start', { sessionId, command: way.command }) } catch (e) { const why = wrong(e); notify(why, { name: 'Ask the AI', run: () => putToChat(sessionId, aboutCommand(way.command, 'did not start', why)) }); return }
  const { id, address } = r
  if (address) await attempt(() => show(sessionId, address)); else { openSide('terminal'); whenItSaysWhere(sessionId, id) }
}
/** How the project of this chat starts. Looked at again after each answer, because the AI may have made it startable. */
export function useStarts(session: Session | undefined): StartWay[] {
  const [ways, setWays] = useState<StartWay[]>([]), id = session?.folder && session.kind !== 'chat' && hasSide() ? session.id : null, idle = session?.state === 'idle'
  useEffect(() => { setWays([]) }, [id])
  useEffect(() => { if (!id || !idle) return; let here = true; client.ask('project.starts', { sessionId: id }).then((w) => { if (here) setWays(w) }, () => {}); return () => { here = false } }, [id, idle])
  return ways
}
