import type { AppEvent } from '@app/shared'
import { CONTROL_TOOLS } from '../control/tools.ts'
import { SERVICE_TOOLS } from '../connect/tools.ts'
import { GITHUB_TOOLS } from '../github/tools.ts'
import { WEB_TOOLS } from '../web/tools.ts'

/** Tools of the app itself that also bring in what others wrote: dates and headlines, documents, mails among one's own things, words of the team. */
export const ALSO_OUTSIDE = ['my_day', 'read_document', 'look_in_mine', 'team_card'] as const
/** Tools that bring in what others wrote. */
const OUTSIDE = new Set<string>([...[WEB_TOOLS, CONTROL_TOOLS, SERVICE_TOOLS, GITHUB_TOOLS].flatMap((t) => Object.keys(t)), ...ALSO_OUTSIDE])
/** Whether words of others, from pages, mails or programs, reached the model since the user last wrote. What it then wants to begin or change waits for a yes. */
export const tookIn = (events: AppEvent[]): boolean => events.slice(events.findLastIndex((e) => e.type === 'message.user') + 1).some((e) => e.type === 'tool.asked' && OUTSIDE.has(e.tool))
