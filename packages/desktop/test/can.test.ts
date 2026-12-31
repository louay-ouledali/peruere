import { describe, expect, it } from 'vitest'
import { can } from '../src/preload/can.ts'

describe('what a session lets the app do', () => {
  it('has everything on Windows, whatever is set', () => { expect(can('win32', { WAYLAND_DISPLAY: 'x' })).toEqual({ keys: true, perch: true }) })
  it('has no keys for every program in a Wayland session, and no bot on the screen on Linux', () => {
    expect(can('linux', { XDG_SESSION_TYPE: 'x11' })).toEqual({ keys: true, perch: false })
    expect(can('linux', { XDG_SESSION_TYPE: 'wayland' })).toEqual({ keys: false, perch: false })
    expect(can('linux', { WAYLAND_DISPLAY: 'wayland-0' })).toEqual({ keys: false, perch: false })
  })
})
