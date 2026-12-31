import type { ToolCall } from '@app/shared'
import type { IconName } from '../ui/Icons.tsx'

const SIGNS: [RegExp, IconName][] = [
  [/picture|draw|image|photo/, 'picture'], [/look_back|remember|forget|memory|recall/, 'brain'], [/web|search|page|browser|url|internet/, 'globe'], [/command|terminal|process/, 'terminal'], [/write|edit|make_file|note/, 'write'], [/read|file|folder|list|find/, 'folder'],
  [/remind|schedule|time|wait/, 'clock'], [/calendar|event|appointment/, 'calendar'], [/mail|letter|message/, 'mail'], [/chart|table|count/, 'gauge'], [/screen|computer|click|window/, 'screen'], [/bot|helper|agent/, 'bot'], [/store|download|model|lora/, 'download'], [/app|setting/, 'tune'],
]
/** The icon that says what a tool does. A tool nobody has thought of here shows the wrench. */
export const signOf = (tool: string): IconName => SIGNS.find(([like]) => like.test(tool))?.[1] ?? 'wrench'
/** The tool that works right now, the last one of them. */
export const workingTool = (calls: ToolCall[] | undefined): string | null => calls?.findLast((c) => c.state === 'running')?.tool ?? null
