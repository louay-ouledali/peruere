/** Help with words in any program: marked text comes in, the new text goes back. Nothing is kept. */
export type HelpWay = 'better' | 'shorter' | 'friendlier' | 'formal' | 'translate' | 'explain' | 'own'
export const HELP_LIMITS = { text: 12_000, wish: 500 } as const
export interface HelpPiece { id: string; /** All of it so far. */ text: string; done?: true; problem?: string }
export interface RewriteApi {
  /** `wish`: what to do, for `own`. `to`: the language, for `translate`. */
  'rewrite.begin': { in: { text: string; way: HelpWay; wish?: string; to?: string }; out: { id: string } }
  'rewrite.stop': { in: { id: string }; out: void }
}
export interface RewritePush { rewrite: HelpPiece }
