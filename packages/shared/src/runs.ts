/** A command of the AI that the user can see while it runs: one that asks them something, or a server that goes on. Everything else stands in the chat with its output. */
export interface Running {
  /** The call it belongs to. */
  id: string
  sessionId: string
  command: string
  /** From the top folder of the project, `.` for the top itself. */
  folder: string
  kind: 'asks' | 'stays'
  /** How the AI calls a server. */
  name: string
  /** `waits`: it seems to wait for an answer of the user. */
  state: 'runs' | 'waits' | 'ended'
  code: number | null
  /** The end of what it printed, as one would see it. What is typed while a program hides it never stands here. */
  text: string
  /** It has left the list. */
  gone?: true
}
/** One way to start a project, as its own files say it. */
export interface StartWay { command: string; /** Its packages are not here yet, so it would only fail. */ lacks?: true }
export interface RunsApi {
  /** How the project of this chat can be started, the best way first. */
  'project.starts': { in: { sessionId: string }; out: StartWay[] }
  /** The user starts it with a click. Only a command that `project.starts` names. It goes on like a server of the AI. `address`: where it can be looked at, once it says so. */
  'project.start': { in: { sessionId: string; command: string }; out: { id: string; address: string | null } }
  'runs.list': { in: { sessionId: string }; out: Running[] }
  /** One line for a command that asks. It goes to this program and nowhere else, not into the chat and not into the log. */
  'runs.answer': { in: { sessionId: string; id: string; text: string }; out: void }
  /** Ends it. One that has ended already leaves the list. */
  'runs.stop': { in: { sessionId: string; id: string }; out: void }
}
/** Where a program says it can be looked at, and only on this computer. */
export const addressIn = (text: string): string | null => /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1?\])(?![\w.-])(?::\d{1,5})?(?:\/[\w./-]*)?/.exec(text)?.[0].replace(/0\.0\.0\.0|\[::1?\]/, 'localhost') ?? null
