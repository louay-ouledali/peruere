/** Puts words on the clipboard. Some web views refuse the new way, so the old one stands behind it. */
export async function copyText(text: string): Promise<void> {
  try { return await navigator.clipboard.writeText(text) } catch { /* The old way below. */ }
  const at = document.activeElement as HTMLElement | null, box = document.createElement('textarea')
  box.value = text; box.readOnly = true; box.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
  document.body.append(box); box.select()
  const ok = document.execCommand('copy')
  box.remove(); at?.focus({ preventScroll: true })
  if (!ok) throw new Error('This could not be copied.')
}
