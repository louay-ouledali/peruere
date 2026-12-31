import { useEffect, useState } from 'react'
import type { Schedule } from '@app/shared'
import { client } from '../lib/client.ts'
import { useApp } from '../lib/store.ts'

export function useSchedules(): Schedule[] {
  const [all, setAll] = useState<Schedule[]>([]), connected = useApp((s) => s.connected)
  useEffect(() => {
    if (!connected) return
    let on = true
    client.ask('schedules.list').then((x) => { if (on) setAll(x) }, () => {})
    const off = client.on('schedules', setAll)
    return () => { on = false; off() }
  }, [connected])
  return all
}
