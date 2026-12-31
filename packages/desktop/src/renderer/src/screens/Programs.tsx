import type { ReactNode } from 'react'
import { hasSide } from '../lib/side.ts'
import { Page } from '../ui/basics.tsx'
import { KeptList } from '../work/index.ts'

/** What the user kept of the pages the AI made. */
export function ProgramsPage(): ReactNode {
  return <Page lead="Small programs you keep. They work without the internet, remember what you enter, and can reach nothing else.">{hasSide() ? <KeptList /> : <p className="soft">They open at the computer.</p>}</Page>
}
