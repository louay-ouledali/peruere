/**
 * What this session lets the app do outside its own window. In a Wayland session of Linux a program gets no key that
 * works everywhere, and can't lay a window where it wants. On any Linux the pointer isn't told to a window that lets
 * clicks through, so a bot on the screen could never be pressed.
 */
export function can(platform: string, env: Record<string, string | undefined>): { keys: boolean; perch: boolean } {
  const linux = platform === 'linux'
  return { keys: !linux || !(env['XDG_SESSION_TYPE'] === 'wayland' || env['WAYLAND_DISPLAY']), perch: !linux }
}
