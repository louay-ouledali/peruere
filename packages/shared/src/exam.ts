/** What a model can do with code, measured with small made-up projects. Code judges, never a model. */
export const CODE_KINDS = ['function', 'failing', 'bug', 'files', 'rename', 'tests', 'page', 'explain'] as const
export type CodeKind = (typeof CODE_KINDS)[number]
export interface CodeResult { /** For each kind: how many were done, and how many of them were right. */ kinds: Partial<Record<CodeKind, { tried: number; right: number }>>; at: string }
export interface CodeModel {
  modelId: string
  name: string
  effort: string
  result: CodeResult | null
  done: number
  of: number
  /** It runs elsewhere, so the exam sends requests there. */
  elsewhere?: true
}
export interface CodeExams { models: CodeModel[]; /** The one that is being tested now. */ running: string | null }
export interface ExamApi {
  'exam.get': { in: void; out: CodeExams }
  /** Only the user starts it. Ends when it is finished or stopped, and goes on from there the next time. */
  'exam.start': { in: { modelId: string }; out: CodeExams }
  'exam.stop': { in: void; out: CodeExams }
}
export interface ExamPush { exam: CodeExams }
