import { useApp } from './store.ts'

/** Whether the computer the models run on is one with Windows, also for the phone that shows it. Not yet read counts as yes. */
export const useWindows = (): boolean => useApp((s) => !s.hardware || s.hardware.os === 'windows')
