import type { ContextMenuParams, MenuItemConstructorOptions, WebContents } from 'electron'
import { w } from './words.ts'

/** What the right mouse button offers at this place. Nothing where there is nothing to do. */
export function entries(p: Pick<ContextMenuParams, 'isEditable' | 'editFlags' | 'selectionText' | 'linkURL' | 'mediaType' | 'hasImageContents'>, act: { copy: (text: string) => void; picture: () => void }): MenuItemConstructorOptions[] {
  if (p.isEditable) return [
    { label: w('Undo'), role: 'undo', enabled: p.editFlags.canUndo }, { type: 'separator' },
    { label: w('Cut'), role: 'cut', enabled: p.editFlags.canCut }, { label: w('Copy'), role: 'copy', enabled: p.editFlags.canCopy }, { label: w('Paste'), role: 'paste', enabled: p.editFlags.canPaste }, { label: w('Select all'), role: 'selectAll', enabled: p.editFlags.canSelectAll },
  ]
  return [
    ...(p.selectionText.trim() ? [{ label: w('Copy'), role: 'copy' as const }] : []),
    // The app's own pages are called file: or localhost, and those are of no use to anybody.
    ...(/^(https?|mailto):/i.test(p.linkURL) ? [{ label: w('Copy the address'), click: () => act.copy(p.linkURL.replace(/^mailto:/i, '')) }] : []),
    ...(p.mediaType === 'image' && p.hasImageContents ? [{ label: w('Copy the picture'), click: act.picture }] : []),
  ]
}
/** The usual menu of the right mouse button, which a window of its own doesn't bring. */
export function rightClick(page: WebContents, o: { show: (items: MenuItemConstructorOptions[]) => void; copy: (text: string) => void }): void {
  page.on('context-menu', (_, p) => { const items = entries(p, { copy: o.copy, picture: () => page.copyImageAt(p.x, p.y) }); if (items.length) o.show(items) })
}
