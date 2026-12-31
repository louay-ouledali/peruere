import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { ControlStatus, Message, PermissionLevel, Session, ToolCall } from '@app/shared'
import { Rules } from '../../src/agent/rules.ts'
import { Control, type ControlOptions } from '../../src/control/control.ts'
import { Pictures } from '../../src/control/pictures.ts'
import type { Turn } from '../../src/engine/engine.ts'
import { Chat } from '../../src/sessions/chat.ts'
import { EventLog } from '../../src/sessions/log.ts'
import { Sessions } from '../../src/sessions/sessions.ts'

type Say = string | [tool: string, input: unknown][]
export type Script = ((see: { text: string; n(what: string): number }) => Say)[]
export const until = async (ok: () => boolean, what = 'something'): Promise<void> => { for (let i = 0; i < 700; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 15)) } throw new Error(`It took too long: ${what}.`) }

/** A session with a scripted model, for real pages and windows. */
export function setUp(options: Partial<ControlOptions>, sees = false) {
  const folder = mkdtempSync(path.join(tmpdir(), 'desk-'))
  // Never the real folder of whoever runs the tests.
  const downloads = path.join(folder, 'downloads')
  mkdirSync(downloads)
  const log = new EventLog(path.join(folder, 'app.db')), sessions = new Sessions(log), rules = new Rules(log.db)
  const states: ControlStatus[] = [], asked: Turn[][] = [], sight: boolean[] = []
  let script: Script = [], wrong: unknown = null, loaded = false
  const control: Control = new Control({ folder, onChange: (s) => states.push(s), stop: (id) => chat.stop(id), browser: () => null, headless: true, ...options })
  const pictures = new Pictures(path.join(folder, 'pictures'))
  const chat: Chat = new Chat({
    log, sessions, onDelta: () => {}, code: { rules, undo: null, appFolder: folder, onOutput: () => {} }, computer: { control, pictures, downloads: () => downloads },
    engine: {
      prepare: async (_m, _c, pictures) => { loaded ||= !!pictures }, sees: () => sees, count: async (turns) => Math.ceil(JSON.stringify(turns).length / 4),
      chat: async (turns) => {
        asked.push(structuredClone(turns)); sight.push(loaded)
        const text = turns.at(-1)!.content
        const n = (what: string): number => { const m = new RegExp(`\\[(\\d+)\\] ${what.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).exec(text); if (!m) throw new Error(`no ${what} in:\n${text}`); return Number(m[1]) }
        let say: Say = 'Done.'
        try { say = script.shift()?.({ text, n }) ?? 'Done.' } catch (e) { wrong = e; throw e }
        const stats = { readTokens: 1, cachedTokens: 0, writtenTokens: 1, readPerSecond: 1, writePerSecond: 1, seconds: 1 }
        return { text: typeof say === 'string' ? say : '', thinking: '', calls: typeof say === 'string' ? [] : say.map(([tool, input], i) => ({ id: `c${i}`, tool, input: JSON.stringify(input) })), stats, cut: false }
      },
    },
  })
  const start = (permission: PermissionLevel = 'ask-risky'): Session => { const s = sessions.create({ kind: 'work', modelId: 'm' }); return sessions.update(s.id, { permission }) }
  const calls = (s: Session): ToolCall[] => (sessions.messages(s.id).at(-1) as Message).steps?.flatMap((x) => x.calls) ?? []
  return {
    control, chat, sessions, rules, states, asked, /** For each request, whether the part that sees was loaded. */ sight, pictures, folder, downloads, start, calls,
    /** Sends a message and lets the model follow the script. */
    go: async (s: Session, text: string, steps: Script): Promise<void> => { script = steps; wrong = null; await chat.send(s.id, text).finished; if (wrong) throw wrong; if (script.length) throw new Error(`The answer ended ${script.length} steps early: ${JSON.stringify(sessions.messages(s.id).at(-1)).slice(0, 1_500)}`) },
    calm: async (): Promise<void> => { chat.stopAll(); await until(() => !chat.busy, 'the end of the answer') },
    asking: async (s: Session): Promise<ToolCall> => { await until(() => calls(s).some((c) => c.state === 'asking') || !chat.working(s.id), 'a question'); return calls(s).find((c) => c.state === 'asking')! },
    close: async (): Promise<void> => { chat.stopAll(); await control.close(); log.close(); rmSync(folder, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }) },
  }
}
