import type { PaperKind } from '@app/shared'
import { client } from '../lib/client.ts'
import { attempt, notify } from '../lib/store.ts'
import { saveAs } from '../ui/Files.tsx'

export const PAPERS: { as: PaperKind; name: string }[] = [{ as: 'docx', name: 'Word' }, { as: 'pdf', name: 'PDF' }]
/** One answer, or without `messageId` the whole chat, into a file the user chooses a place for. Never fails: what goes wrong is told. */
export async function savePaper(sessionId: string, as: PaperKind, messageId?: string): Promise<void> {
  await attempt(async () => {
    const f = await client.ask('chats.paper', { sessionId, as, ...(messageId ? { messageId } : {}) })
    // At the computer it lies where the user wanted it, so the one of the app can go. A phone may still be fetching it.
    if (await saveAs(f)) { notify('Saved.'); client.ask('files.drop', { id: f.id }).catch(() => {}) }
  })
}
