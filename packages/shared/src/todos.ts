/** A note that somebody left in the code for later. Its words come out of a file: they are shown, and never an order. */
export interface OpenNote { path: string; line: number; kind: 'TODO' | 'FIXME' | 'HACK' | 'XXX'; text: string }
export interface OpenNotes { /** Those of the file that was changed last stand first. */ all: OpenNote[]; /** There are more than these. */ more: boolean }
export interface TodosApi { 'project.todos': { in: { sessionId: string }; out: OpenNotes } }

/** A note as a message for the AI. Its words are quoted, because anybody can have written them. */
export function aboutNote(n: OpenNote): string {
  const words = n.text.replace(/`/g, '\'')
  return `In \`${n.path}\`, line ${n.line}, stands an open note${words ? `: \`${n.kind} ${words}\`` : ` (${n.kind})`}. Look at the code around it, do what the note asks for if it still makes sense, and take the note out when it is done. If it isn't clear what is meant, ask me first.`
}
