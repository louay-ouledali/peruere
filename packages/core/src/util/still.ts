/** What Windows says about the person and the plug. Only read. null: it can't be known, and then nothing happens that needs it. */
export interface Still { /** Since somebody last touched mouse, keyboard or screen. */ idleMs(): number | null; plugged(): boolean | null; /** Windows saves power. */ saving?(): boolean | null; /** The left button of the mouse is down. */ pressed?(): boolean; /** Battery percent, if Windows knows. */ battery?(): number | 'none' | null; /** The program in front fills its whole screen: a game with a controller or a film needs no mouse and no keyboard. */ full(): boolean | null }

const UNKNOWN: Still = { idleMs: () => null, plugged: () => null, full: () => null }
let open: Promise<Still> | null = null
/** Opened once and kept. On other systems nothing is known yet, so nothing is tried there. */
export function still(): Promise<Still> { return (open ??= process.platform === 'win32' ? windows() : Promise.resolve(UNKNOWN)) }

/** Left, top, right and bottom of a window and of its screen. */
export const covers = (w: number[], screen: number[]): boolean => w[0]! <= screen[0]! && w[1]! <= screen[1]! && w[2]! >= screen[2]! && w[3]! >= screen[3]!

async function windows(): Promise<Still> {
  try {
    const koffi = (await import('koffi')).default, user = koffi.load('user32.dll'), kernel = koffi.load('kernel32.dll')
    const last = user.func('bool __stdcall GetLastInputInfo(_Inout_ uint8* b)'), ticks = kernel.func('uint32 __stdcall GetTickCount()'), power = kernel.func('bool __stdcall GetSystemPowerStatus(_Out_ uint8* b)')
    const key = user.func('int16 __stdcall GetAsyncKeyState(int vk)')
    const front = user.func('void* __stdcall GetForegroundWindow()'), rect = user.func('bool __stdcall GetWindowRect(void* h, _Out_ uint8* b)'), monitor = user.func('void* __stdcall MonitorFromWindow(void* h, uint32 how)'), size = user.func('bool __stdcall GetMonitorInfoW(void* m, _Inout_ uint8* b)'), name = user.func('int __stdcall GetClassNameW(void* h, _Out_ uint8* b, int most)')
    const state = koffi.load('shell32.dll').func('int32 __stdcall SHQueryUserNotificationState(_Out_ int32* s)')
    return {
      full: () => {
        // 2 is a program over the whole screen, 3 the same with Direct3D, 4 a presentation. Windows misses some games without a frame, so the window in front is measured too.
        const s = [0]
        if (state(s) === 0 && s[0]! >= 2 && s[0]! <= 4) return true
        const h: unknown = front()
        if (!h) return false
        const c = Buffer.alloc(128), n = name(h, c, 64) as number
        // The desktop itself fills the screen too.
        if (/^(Progman|WorkerW)$/.test(c.toString('utf16le', 0, n * 2))) return false
        const w = Buffer.alloc(16), m = Buffer.alloc(40)
        m.writeUInt32LE(40, 0)
        if (!rect(h, w) || !size(monitor(h, 2), m)) return null
        return covers([0, 4, 8, 12].map((i) => w.readInt32LE(i)), [4, 8, 12, 16].map((i) => m.readInt32LE(i)))
      },
      idleMs: () => { const b = Buffer.alloc(8); b.writeUInt32LE(8, 0); return last(b) ? ((ticks() as number) - b.readUInt32LE(4)) >>> 0 : null },
      // 1 is plugged in, 0 is not, 255 is unknown.
      pressed: () => (((key(1) as number) & 0x8000) !== 0),
      // The fourth byte is 1 while the battery saver is on.
      saving: () => { const b = Buffer.alloc(12); return power(b) ? b.readUInt8(3) === 1 : null },
      battery: () => {
        const b = Buffer.alloc(12)
        if (!power(b)) return null
        const flag = b.readUInt8(1), percent = b.readUInt8(2)
        return flag !== 255 && (flag & 128) ? 'none' : percent <= 100 ? percent : null
      },
      plugged: () => { const b = Buffer.alloc(12); if (!power(b)) return null; const v = b.readUInt8(0); return v === 1 ? true : v === 0 ? false : null },
    }
  } catch { return UNKNOWN }
}
