import { useEffect, useRef } from 'react'

/** Closes something small with Esc or a press beside it. */
export function useAway(box: { current: HTMLElement | null }, open: boolean, close: () => void): void {
  const now = useRef(close)
  now.current = close
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent): void => { if (!box.current?.contains(e.target as Node)) now.current() }
    const key = (e: KeyboardEvent): void => { if (e.key !== 'Escape') return
      e.preventDefault()
      const held = !!box.current?.contains(document.activeElement)
      now.current()
      // What had the focus goes away with it, so it returns to the button that opened it.
      if (held) box.current?.querySelector<HTMLElement>('[aria-haspopup], :scope > button')?.focus()
    }
    addEventListener('pointerdown', away); addEventListener('keydown', key, true)
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', key, true) }
  }, [open])
}
