/** A setting that does nothing at the moment says so below itself, and why. The setting stays as it is. */
import type { ReactNode } from 'react'
import { clashes, type Clash } from '@app/shared'
import { go, saveSettings, useParts } from '../lib/store.ts'
import { Button } from './basics.tsx'
import './clash.css'

const PRESS: Record<Clash['id'], () => void> = {
  'tries-learns': () => void saveSettings({ learns: true }),
  'tries-model': () => go('store'),
  'better-model': () => go('store'),
  'checks-model': () => go('store'),
  'small-turns': () => go('connections'),
  'cloud-none': () => go('connections'),
  'unload-soon': () => void saveSettings({ unloadAfterMinutes: 5 }),
}
/** undefined when all is well, so a row stays as it is. */
export function useClash(setting: Clash['setting']): ReactNode {
  const { settings, models, outside } = useParts('settings', 'models', 'outside')
  if (!settings) return undefined
  const away = outside.models.filter((m) => m.where !== 'here').length
  const c = clashes({ settings, own: models.map((m) => m.id), beside: outside.models.length - away, away, cloud: outside.models.filter((m) => m.where === 'cloud').length }).find((x) => x.setting === setting)
  return c && <div className="clash said"><span>{c.says}</span>{c.press && <Button small look="quiet" onClick={PRESS[c.id]}>{c.press}</Button>}</div>
}
