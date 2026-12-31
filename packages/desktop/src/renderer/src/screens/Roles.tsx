import type { ReactNode } from 'react'
import { useModels } from '../lib/models.ts'
import { saveSettings, useParts } from '../lib/store.ts'
import { Page, Row } from '../ui/basics.tsx'
import { useClash } from '../ui/Clash.tsx'

/** Which model starts which work. */
export function Roles(): ReactNode {
  const turns = useClash('smallModelId')
  const { settings } = useParts('settings')
  const all = useModels()
  if (!settings || all.length < 2) return null
  const { roles, mainModelId, smallModelId } = settings
  const groups = [...new Set(all.map((m) => m.group))]
  const pick = (label: string, value: string | null, none: string, save: (id: string | null) => void): ReactNode => (
    <select className="field" aria-label={label} value={value && all.some((m) => m.id === value) ? value : ''} onChange={(e) => save(e.target.value || null)}>
      <option value="">{none}</option>
      {groups.map((g) => <optgroup key={g} label={g}>{all.filter((m) => m.group === g).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</optgroup>)}
    </select>
  )
  return (
    <Page title="Who does what" lead="You can change the model inside any chat. This is only what a new one begins with.">
      <Row title="Main model" text="Begins everything, unless you say otherwise below.">{pick('Main model', mainModelId, 'The first in the list', (id) => void saveSettings({ mainModelId: id }))}</Row>
      <Row title="Chats">{pick('Model for new chats', roles.chat, 'The main model', (id) => void saveSettings({ roles: { ...roles, chat: id } }))}</Row>
      <Row title="Work" text="Files, pages and windows hold a lot of text, so a model that reads fast helps here.">{pick('Model for work', roles.work, 'The main model', (id) => void saveSettings({ roles: { ...roles, work: id } }))}</Row>
      <Row below={turns} title="Simple work" text="When it works in a folder, the main model hands simple look-ups to a helper." more="Hard ones stay with the main model. Two models on this computer would have to take turns, so then the main model does both.">{pick('Model for simple work', smallModelId, 'The model of the chat', (id) => void saveSettings({ smallModelId: id }))}</Row>
    </Page>
  )
}
