import { z } from 'zod'
import type { MixPiece } from '@app/shared'
import { define, type Tool } from '../agent/tool.ts'

export type Order = Pick<MixPiece, 'title' | 'what' | 'where' | 'check'>
/** The light half of a pair, as the strong one gets to use it. */
export interface Crew { work(orders: Order[], call?: string): Promise<string> }

const text = (...all: unknown[]): string => all.map((v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').join(', ') : typeof v === 'string' ? v : '')).find((t) => t.trim())?.trim() ?? ''
const read = (v: unknown): unknown => { if (typeof v !== 'string' || !/^\s*[[{]/.test(v)) return v; try { return JSON.parse(v) as unknown } catch { return v } }
/** One piece in whatever words a model puts it. */
function order(v: unknown): Order | null {
  if (typeof v === 'string') return v.trim() ? { title: v.trim().split('\n', 1)[0]!.slice(0, 80), what: v.trim(), where: '', check: '' } : null
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>, what = text(o.what, o.task, o.instructions, o.instruction, o.description, o.do, o.work, o.title)
  return what ? { title: text(o.title, o.name, what.split('\n', 1)[0]).slice(0, 80), what, where: text(o.where, o.files, o.file, o.path, o.place), check: text(o.check, o.verify, o.test, o.how_to_check) } : null
}
function mend(input: unknown): unknown {
  const v = read(input)
  if (!v || typeof v !== 'object') return v
  const o = v as Record<string, unknown>, all = read(Array.isArray(v) ? v : o.pieces ?? o.tasks ?? o.steps ?? o.plan ?? o.work ?? v), list = Array.isArray(all) ? all : [all]
  return { pieces: list.map((p) => order(read(p))).filter((p) => p !== null) }
}

export const MIX_TOOLS: Record<string, Tool> = {
  give_work: define({
    about: 'Gives pieces of work to the light model on this computer. It does them one after the other. It knows nothing about this conversation or the other pieces, so write into each piece all it needs. You get a short report about each piece. When one fails, the later ones are not begun.',
    input: z.object({ pieces: z.array(z.object({
      title: z.string().max(200).describe('A few words'), what: z.string().min(1).max(12_000).describe('What to do, exactly and completely. Name what must stay as it is'),
      where: z.string().max(2_000).optional().default('').describe('The files, folders, pages or places it is about, if you know them'), check: z.string().max(2_000).optional().default('').describe('How to see that it worked, for example a command and what it should print'),
    })).min(1, 'Write at least one piece, with what to do.').max(12) }),
    free: true, mend, wish: () => ({}), line: (i) => (i.pieces.length === 1 ? `Give away: ${i.pieces[0]!.title}` : `Give away ${i.pieces.length} pieces of work`),
    run: (i, d) => { if (!d.crew) throw new Error('There is nobody to give work to here.'); return d.crew.work(i.pieces, d.callId) },
  }),
}
