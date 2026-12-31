import { RESEARCH_SOURCES, type ResearchCard, type ResearchSize } from '@app/shared'
import { z } from 'zod'
import { define, type Doing, type Tool } from '../agent/tool.ts'
import type { ResearchDesk } from './research.ts'

const desk = (d: Pick<Doing, 'research'>): ResearchDesk => { if (!d.research) throw new Error('A research can only be started in a chat with the web turned on.'); return d.research }
const SIZES = ['quick', 'normal', 'deep'] as const
export const RESEARCH_TOOLS: Record<string, Tool> = {
  start_research: define({
    free: true,
    about: 'Proposes a deep research: the app reads many web pages by itself and writes a long report with sources. The user sees the proposal and has to agree. It takes minutes to hours.',
    input: z.object({
      task: z.string().trim().min(1).max(8_000).describe('What the report should be about, complete: the research knows nothing about this chat. In the language of the user, with all their wishes'),
      size: z.preprocess((v) => (SIZES.includes(v as ResearchSize) ? v : undefined), z.enum(SIZES).optional()).describe(`quick: about ${RESEARCH_SOURCES.quick} pages. normal: ${RESEARCH_SOURCES.normal}. deep: ${RESEARCH_SOURCES.deep}. Default normal`),
    }),
    wish: () => ({}), line: (i) => `Start a research: ${i.task.slice(0, 200)}`,
    settle: async (i, d) => { const card = desk(d).card(i.task, i.size ?? 'normal'); return { line: `Start a ${card.size} research: ${i.task.replace(/\s+/g, ' ').slice(0, 200)}`, show: card, why: 'It reads many pages on the web and keeps this computer busy for a while.' } },
    run: async (_, d) => desk(d).begin(d.agreed as ResearchCard, d.instead as { task: string; size: ResearchSize } | undefined),
  }),
  save_report: define({
    free: true,
    about: 'Makes a file of the finished research report in this chat, exactly as it stands there. The ending of the name decides the kind: .pdf, .docx, .html or .md.',
    input: z.object({ name: z.string().trim().min(3).max(200).describe('For example heat-pumps.pdf') }),
    wish: () => ({}), line: (i) => `Save the report as ${i.name}`,
    run: async (i, d) => { if (!d.files) throw new Error('Files don\'t work here.'); return desk(d).save(i.name, d.files, d) },
  }),
}
export const RESEARCH_NAMES = Object.keys(RESEARCH_TOOLS)
/** The same words in every chat, so the engine can keep what it read. */
export const WITH_RESEARCH = '\n\nFor a report that needs many sources, such as a comparison, a market or the state of a field, propose a research with start_research. For a single question one search is enough. When the user wants a finished report as a file, use save_report.'
