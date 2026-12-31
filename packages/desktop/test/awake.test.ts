import { expect, it } from 'vitest'
import { Awake } from '../src/main/awake.ts'

it('keeps the screen on only for a model here, only as long as it works, and only when the user wants that', () => {
  let battery = false, id = 0
  const open = new Map<number, string>(), a = new Awake({ start: (kind) => { open.set(++id, kind); return id }, stop: (n) => { open.delete(n) } }, () => battery), now = (): string[] => [...open.values()]
  a.set({ busy: true, screen: 'plugged' }); expect(now()).toEqual(['prevent-display-sleep'])
  battery = true; a.look(); expect(now()).toEqual(['prevent-app-suspension'])
  a.set({ busy: true, screen: 'always' }); expect(now()).toEqual(['prevent-display-sleep'])
  // Work in the cloud, or "Never": the computer stays awake, the screen may sleep.
  a.set({ busy: true, screen: 'never' }); expect(now()).toEqual(['prevent-app-suspension'])
  a.set({ busy: true, screen: 'never' }); expect(id).toBe(4)
  a.set({ busy: false, screen: 'always' }); expect(now()).toEqual([]); expect(a.busy).toBe(false)
})
